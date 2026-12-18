import { useEffect, useRef, useState, useCallback } from 'react';
import { auth } from '../firebase';
import { hasApiBackend } from '../utils/format';

export interface IncomingCallSignal {
  fromUserId: string;
  displayName?: string;
  conversationId?: string;
  callMode: 'audio' | 'video';
  sdp?: RTCSessionDescriptionInit;
}

export interface SocketSignalEvent {
  type: string;
  fromUserId?: string;
  targetUserId?: string;
  displayName?: string;
  conversationId?: string;
  callMode?: 'audio' | 'video';
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  onlineUserIds?: string[];
  text?: string;
}

export function useRealtimeSocket(userId?: string | null, displayName?: string | null) {
  const wsRef = useRef<WebSocket | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([]);
  const [lastSignal, setLastSignal] = useState<SocketSignalEvent | null>(null);
  const listenersRef = useRef<Set<(ev: SocketSignalEvent) => void>>(new Set());

  const subscribeSignal = useCallback((cb: (ev: SocketSignalEvent) => void) => {
    listenersRef.current.add(cb);
    return () => {
      listenersRef.current.delete(cb);
    };
  }, []);

  const sendSignal = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  const displayNameRef = useRef(displayName);
  useEffect(() => {
    displayNameRef.current = displayName;
  }, [displayName]);

  useEffect(() => {
    if (!userId || !hasApiBackend()) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      setIsConnected(false);
      setOnlineUserIds([]);
      return;
    }

    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let failedWithoutOpen = 0;

    const getWsUrl = () => {
      const apiBase = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/$/, '');
      if (apiBase) {
        try {
          const parsed = new URL(apiBase);
          const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
          return `${wsProto}//${parsed.host}/ws`;
        } catch {
          // fallback to same origin
        }
      }
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${protocol}//${window.location.host}/ws`;
    };

    const connect = () => {
      if (cancelled) return;
      let didOpen = false;
      let ws: WebSocket;
      try {
        ws = new WebSocket(getWsUrl());
      } catch {
        return;
      }
      wsRef.current = ws;

      ws.onerror = () => {
        // Handled cleanly by onclose retry/stop logic
      };

      ws.onopen = async () => {
        didOpen = true;
        failedWithoutOpen = 0;
        setIsConnected(true);
        try {
          const token = await auth.currentUser?.getIdToken();
          if (cancelled || ws.readyState !== WebSocket.OPEN || !token) return;
          ws.send(
            JSON.stringify({
              type: 'auth',
              token,
              displayName: displayNameRef.current || 'Utilisateur',
            }),
          );
        } catch {
          // Ignore token retrieval failures on transient sign-out
        }
      };

      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(String(event.data)) as SocketSignalEvent;
          if (parsed.type === 'presence:list' && Array.isArray(parsed.onlineUserIds)) {
            setOnlineUserIds(parsed.onlineUserIds);
            return;
          }
          setLastSignal(parsed);
          listenersRef.current.forEach((cb) => cb(parsed));
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        setIsConnected(false);
        if (cancelled) return;
        if (!didOpen) {
          failedWithoutOpen += 1;
          // Stop reconnecting on static hosting (e.g. GitHub Pages) where /ws is not served
          if (failedWithoutOpen >= 2) return;
        }
        reconnectTimer = setTimeout(connect, 2500);
      };
    };

    connect();

    return () => {
      cancelled = true;
      setIsConnected(false);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [userId]);

  return { isConnected, onlineUserIds, lastSignal, sendSignal, subscribeSignal };
}
