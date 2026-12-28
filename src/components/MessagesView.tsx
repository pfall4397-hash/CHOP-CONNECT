import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Send,
  Mic,
  Square,
  ImagePlus,
  Phone,
  Video,
  PhoneOff,
  ShieldAlert,
  Ban,
  MessageCircle,
  ArrowLeft,
  Package,
  Trash2,
  Search,
  CheckCheck,
  Smile,
  ChevronDown,
  X,
} from 'lucide-react';
import {
  collection,
  doc,
  documentId,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { useApp } from '../context/AppContext';
import { db, logFirestoreError, OperationType } from '../firebase';
import type { ChatMessage, Conversation, Product } from '../types/shopconnect';
import {
  clampStr,
  DEFAULT_PRODUCT_PLACEHOLDER,
  formatRelativeDate,
  formatXOF,
  getFriendlyErrorMessage,
  resolveMediaUrl,
  sanitizeId,
} from '../utils/format';
import {
  getMediaErrorMessage,
  getSupportedAudioMimeType,
  requestMediaStream,
} from '../utils/mediaPermissions';

const QUICK_EMOJIS = ['👍', '❤️', '😊', '😂', '🙌', '🔥', '✅', '📦', '💰', '🙏', '✨', '👌'];

const AVATAR_TONES = [
  'bg-emerald-600',
  'bg-teal-600',
  'bg-sky-600',
  'bg-indigo-600',
  'bg-amber-600',
  'bg-rose-600',
  'bg-slate-600',
];

function getDateObj(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    const d = (value as { toDate: () => Date }).toDate();
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === 'object' && value !== null && 'seconds' in value && typeof (value as { seconds: unknown }).seconds === 'number') {
    const d = new Date((value as { seconds: number }).seconds * 1000);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === 'number' || typeof value === 'string') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function formatBubbleTime(value: unknown): string {
  const d = getDateObj(value);
  if (!d) return '';
  return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

function getDayKey(value: unknown): string {
  const d = getDateObj(value);
  if (!d) return 'unknown';
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function formatDayLabel(value: unknown): string {
  const d = getDateObj(value);
  if (!d) return "Aujourd'hui";
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diffDays = Math.round((today.getTime() - target.getTime()) / 86400000);
  if (diffDays <= 0) return "Aujourd'hui";
  if (diffDays === 1) return 'Hier';
  return d.toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'short',
    year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  });
}

function getInitials(name: string): string {
  const clean = (name || 'C').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

function getAvatarTone(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

export function MessagesView() {
  const {
    firebaseUser,
    userProfile,
    isAdmin,
    canBuy,
    conversations,
    activeConversationId,
    setActiveConversationId,
    products,
    shops,
    setSelectedShopView,
    addToCart,
    setIsCartOpen,
    setIsAuthModalOpen,
    uploadMediaFile,
    updateUserProfile,
    onlineUserIds,
    isSocketConnected,
    sendSignal,
    subscribeSignal,
    setActiveTab,
    notifyToast,
  } = useApp();

  const [latestMessages, setLatestMessages] = useState<ChatMessage[]>([]);
  const [olderMessages, setOlderMessages] = useState<ChatMessage[]>([]);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const oldestDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const messagesFallbackRef = useRef(false);
  const [textDraft, setTextDraft] = useState('');
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [voiceSeconds, setVoiceSeconds] = useState(0);
  const [showProductPicker, setShowProductPicker] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [contactSearch, setContactSearch] = useState('');
  const [sending, setSending] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingMessageId, setDeletingMessageId] = useState<string | null>(null);
  const [confirmDeleteConvId, setConfirmDeleteConvId] = useState<string | null>(null);
  const [deletingConvId, setDeletingConvId] = useState<string | null>(null);
  const [lightboxImageUrl, setLightboxImageUrl] = useState<string | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const prevLatestCountRef = useRef(0);
  const streamRef = useRef<HTMLDivElement | null>(null);

  // WebRTC Audio / Video Call State
  const [callState, setCallState] = useState<'idle' | 'calling' | 'incoming' | 'connected'>('idle');
  const callStateRef = useRef<'idle' | 'calling' | 'incoming' | 'connected'>('idle');
  callStateRef.current = callState;
  const [callMode, setCallMode] = useState<'audio' | 'video'>('audio');
  const [callTargetId, setCallTargetId] = useState<string>('');
  const callTargetIdRef = useRef<string>('');
  callTargetIdRef.current = callTargetId;
  const [incomingOffer, setIncomingOffer] = useState<{ fromUserId: string; sdp: RTCSessionDescriptionInit; mode: 'audio' | 'video' } | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

  const voiceRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const activeConv = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) || conversations[0] || null,
    [conversations, activeConversationId],
  );
  const isMobileThreadOpen = Boolean(activeConv && activeConversationId);

  const pickerProducts = useMemo(() => {
    if (!activeConv?.shopId) return products.slice(0, 8);
    const sameShop = products.filter((p) => p.shopId === activeConv.shopId);
    const others = products.filter((p) => p.shopId !== activeConv.shopId);
    return [...sameShop, ...others].slice(0, 8);
  }, [products, activeConv?.shopId]);

  const otherParticipantId = useMemo(() => {
    if (!activeConv || !firebaseUser) return '';
    return activeConv.participantIds.find((id) => id !== firebaseUser.uid) || activeConv.participantIds[0] || '';
  }, [activeConv, firebaseUser]);

  const otherName = useMemo(() => {
    if (!activeConv) return '';
    return activeConv.participantNames?.[otherParticipantId] || activeConv.shopName || 'Interlocuteur';
  }, [activeConv, otherParticipantId]);

  const isOtherBlocked = useMemo(() => {
    if (!otherParticipantId || !userProfile?.blockedUserIds) return false;
    return userProfile.blockedUserIds.includes(otherParticipantId);
  }, [otherParticipantId, userProfile]);
  const blockedUserIdsRef = useRef<string[]>([]);
  blockedUserIdsRef.current = userProfile?.blockedUserIds || [];

  const filteredConversations = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((conv) => {
      const peerId = conv.participantIds.find((id) => id !== firebaseUser?.uid) || '';
      const peerName = (conv.participantNames?.[peerId] || conv.shopName || '').toLowerCase();
      const preview = (conv.lastMessage || '').toLowerCase();
      const shop = (conv.shopName || '').toLowerCase();
      return peerName.includes(q) || preview.includes(q) || shop.includes(q);
    });
  }, [conversations, contactSearch, firebaseUser?.uid]);

  const activeConvId = activeConv?.id || null;
  const activeUnreadForMe = Boolean(
    firebaseUser?.uid && activeConv?.unreadFor?.includes(firebaseUser.uid),
  );
  const isPeerRead = Boolean(
    otherParticipantId && !activeConv?.unreadFor?.includes(otherParticipantId),
  );

  useEffect(() => {
    if (!activeConv || !firebaseUser?.uid || !firebaseUser.emailVerified || !activeUnreadForMe) return;
    if (typeof window !== 'undefined' && window.innerWidth < 1024 && !isMobileThreadOpen) return;
    const nextUnread = (activeConv.unreadFor || []).filter((id) => id !== firebaseUser.uid);
    updateDoc(doc(db, 'conversations', activeConv.id), { unreadFor: nextUnread }).catch(() => {
      // ignore non-critical read receipt update error
    });
  }, [activeConv, firebaseUser?.uid, firebaseUser?.emailVerified, activeUnreadForMe, isMobileThreadOpen]);

  useEffect(() => {
    setOlderMessages([]);
    setHasMoreMessages(false);
    setConfirmDeleteId(null);
    oldestDocRef.current = null;
    prevLatestCountRef.current = 0;
    if (!activeConvId || !firebaseUser || !firebaseUser.emailVerified) {
      setLatestMessages([]);
      return;
    }
    const PAGE_SIZE = 25;
    const indexedQ = query(
      collection(db, 'conversations', activeConvId, 'messages'),
      orderBy('createdAt', 'desc'),
      orderBy(documentId(), 'desc'),
      limit(PAGE_SIZE),
    );
    const fallbackQ = query(
      collection(db, 'conversations', activeConvId, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(PAGE_SIZE),
    );
    let active = true;
    let unsubCurrent: (() => void) | null = null;
    unsubCurrent = onSnapshot(
      indexedQ,
      (snap) => {
        if (!active) return;
        messagesFallbackRef.current = false;
        const chronological = snap.docs
          .map((d) => ({ ...(d.data() as ChatMessage), id: d.id }))
          .reverse();
        setLatestMessages(chronological);
        oldestDocRef.current = snap.docs[snap.docs.length - 1] ?? null;
        setHasMoreMessages(snap.docs.length === PAGE_SIZE);
        if (chronological.length >= prevLatestCountRef.current) {
          setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
        }
        prevLatestCountRef.current = chronological.length;
      },
      (err) => {
        if (!active) return;
        if ((err as { code?: string }).code === 'failed-precondition') {
          messagesFallbackRef.current = true;
          unsubCurrent = onSnapshot(
            fallbackQ,
            (snap) => {
              if (!active) return;
              const chronological = snap.docs
                .map((d) => ({ ...(d.data() as ChatMessage), id: d.id }))
                .reverse();
              setLatestMessages(chronological);
              setHasMoreMessages(false);
              if (chronological.length >= prevLatestCountRef.current) {
                setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
              }
              prevLatestCountRef.current = chronological.length;
            },
            (fbErr) => {
              notifyToast(getFriendlyErrorMessage(fbErr, 'Impossible de charger les messages.'), 'error');
              logFirestoreError(fbErr, OperationType.LIST, `conversations/${activeConvId}/messages`);
            },
          );
        } else {
          notifyToast(getFriendlyErrorMessage(err, 'Impossible de charger les messages.'), 'error');
          logFirestoreError(err, OperationType.LIST, `conversations/${activeConvId}/messages`);
        }
      },
    );
    return () => {
      active = false;
      unsubCurrent?.();
    };
  }, [activeConvId, firebaseUser?.uid, firebaseUser?.emailVerified, notifyToast]);

  const loadOlderMessages = async () => {
    if (!activeConvId || loadingOlderMessages || !hasMoreMessages || !oldestDocRef.current || messagesFallbackRef.current) {
      return;
    }
    setLoadingOlderMessages(true);
    try {
      const PAGE_SIZE = 25;
      const snap = await getDocs(
        query(
          collection(db, 'conversations', activeConvId, 'messages'),
          orderBy('createdAt', 'desc'),
          orderBy(documentId(), 'desc'),
          startAfter(oldestDocRef.current),
          limit(PAGE_SIZE),
        ),
      );
      const olderBatch = snap.docs
        .map((d) => ({ ...(d.data() as ChatMessage), id: d.id }))
        .reverse();
      setOlderMessages((prev) => {
        const map = new Map<string, ChatMessage>();
        for (const m of olderBatch) map.set(m.id, m);
        for (const m of prev) {
          if (!map.has(m.id)) map.set(m.id, m);
        }
        return Array.from(map.values());
      });
      if (snap.docs.length > 0) {
        oldestDocRef.current = snap.docs[snap.docs.length - 1];
      }
      setHasMoreMessages(snap.docs.length === PAGE_SIZE);
    } catch {
      setHasMoreMessages(false);
    } finally {
      setLoadingOlderMessages(false);
    }
  };

  const messages = useMemo(() => {
    if (olderMessages.length === 0) return latestMessages;
    const latestIds = new Set(latestMessages.map((m) => m.id));
    return [...olderMessages.filter((m) => !latestIds.has(m.id)), ...latestMessages];
  }, [olderMessages, latestMessages]);

  const remoteStreamRef = useRef<MediaStream | null>(null);

  const cleanupCall = () => {
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
    remoteStreamRef.current = null;
    setCallTargetId('');
    setCallState('idle');
    setIncomingOffer(null);
  };

  useEffect(() => {
    if (callState !== 'calling') return;
    const timer = window.setTimeout(() => {
      if (callStateRef.current === 'calling') {
        if (callTargetIdRef.current) {
          sendSignal({ type: 'call:hangup', targetUserId: callTargetIdRef.current });
        }
        cleanupCall();
        notifyToast('Aucune réponse à l’appel.', 'info');
      }
    }, 35000);
    return () => window.clearTimeout(timer);
  }, [callState, sendSignal, notifyToast]);

  useEffect(() => {
    if (callState !== 'idle' && callMode === 'video') {
      if (localVideoRef.current && localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
        localVideoRef.current.play().catch(() => {});
      }
      if (remoteVideoRef.current && remoteStreamRef.current) {
        remoteVideoRef.current.srcObject = remoteStreamRef.current;
        remoteVideoRef.current.play().catch(() => {});
      }
    }
    if (callState !== 'idle' && callMode === 'audio') {
      if (remoteAudioRef.current && remoteStreamRef.current) {
        remoteAudioRef.current.srcObject = remoteStreamRef.current;
        remoteAudioRef.current.play().catch(() => {});
      }
    }
  }, [callState, callMode]);

  useEffect(() => {
    return () => {
      if (callStateRef.current !== 'idle' && callTargetIdRef.current) {
        sendSignal({
          type: callStateRef.current === 'incoming' ? 'call:reject' : 'call:hangup',
          targetUserId: callTargetIdRef.current,
        });
      }
      if (pcRef.current) {
        pcRef.current.close();
        pcRef.current = null;
      }
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      if (voiceTimerRef.current) {
        clearInterval(voiceTimerRef.current);
      }
      if (voiceRecorderRef.current && voiceRecorderRef.current.state !== 'inactive') {
        voiceRecorderRef.current.ondataavailable = null;
        voiceRecorderRef.current.onstop = null;
        voiceRecorderRef.current.stop();
      }
    };
  }, [sendSignal]);

  // Listen to WebRTC signaling via WebSocket
  useEffect(() => {
    const unsub = subscribeSignal(async (ev) => {
      if (ev.type === 'call:offer' && ev.fromUserId && ev.sdp) {
        if (blockedUserIdsRef.current.includes(ev.fromUserId) || callStateRef.current !== 'idle') {
          sendSignal({ type: 'call:reject', targetUserId: ev.fromUserId });
          return;
        }
        setIncomingOffer({
          fromUserId: ev.fromUserId,
          sdp: ev.sdp,
          mode: ev.callMode || 'audio',
        });
        setCallMode(ev.callMode || 'audio');
        setCallTargetId(ev.fromUserId);
        setCallState('incoming');
      } else if (ev.type === 'call:answer' && ev.sdp && pcRef.current) {
        try {
          await pcRef.current.setRemoteDescription(new RTCSessionDescription(ev.sdp));
          setCallState('connected');
        } catch {
          cleanupCall();
        }
      } else if (ev.type === 'call:ice' && ev.candidate && pcRef.current) {
        try {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(ev.candidate));
        } catch {
          // ignore stale candidate
        }
      } else if (ev.type === 'call:hangup' || ev.type === 'call:reject') {
        cleanupCall();
        notifyToast('Appel terminé', 'info');
      }
    });
    return unsub;
  }, [subscribeSignal, sendSignal, notifyToast]);

  const setupPeerConnection = async (targetId: string, mode: 'audio' | 'video') => {
    const stream = await requestMediaStream({
      audio: true,
      video: mode === 'video' ? 'user' : false,
    });
    localStreamRef.current = stream;
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
      localVideoRef.current.play().catch(() => {});
    }

    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    pcRef.current = pc;

    stream.getTracks().forEach((track) => pc.addTrack(track, stream));

    pc.ontrack = (event) => {
      if (event.streams[0]) {
        remoteStreamRef.current = event.streams[0];
        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = event.streams[0];
          remoteVideoRef.current.play().catch(() => {});
        }
        if (remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = event.streams[0];
          remoteAudioRef.current.play().catch(() => {});
        }
      }
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        sendSignal({
          type: 'call:ice',
          targetUserId: targetId,
          candidate: event.candidate.toJSON(),
        });
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        cleanupCall();
      }
    };

    return pc;
  };

  const startCall = async (mode: 'audio' | 'video') => {
    if (!activeConv || !otherParticipantId || !firebaseUser) return;
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de lancer un appel.', 'info');
      return;
    }
    if (isOtherBlocked) {
      notifyToast('Débloquez cet utilisateur pour passer un appel.', 'error');
      return;
    }
    if (!isSocketConnected) {
      notifyToast('Connexion d’appel en direct indisponible.', 'error');
      return;
    }
    if (!onlineUserIds.includes(otherParticipantId)) {
      notifyToast('Cet utilisateur n’est pas connecté au service d’appel en direct.', 'info');
      return;
    }
    if (typeof RTCPeerConnection === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      notifyToast('Les appels audio/vidéo ne sont pas pris en charge sur ce navigateur.', 'error');
      return;
    }
    setCallMode(mode);
    setCallTargetId(otherParticipantId);
    setCallState('calling');
    try {
      const pc = await setupPeerConnection(otherParticipantId, mode);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const sent = sendSignal({
        type: 'call:offer',
        targetUserId: otherParticipantId,
        conversationId: activeConv.id,
        callMode: mode,
        sdp: offer,
      });
      if (!sent) {
        cleanupCall();
        notifyToast('Impossible de joindre votre interlocuteur.', 'error');
        return;
      }
    } catch (err) {
      cleanupCall();
      notifyToast(getMediaErrorMessage(err, mode === 'video' ? 'both' : 'microphone'), 'error');
      return;
    }
    postMessage({
      type: 'call_log',
      text: mode === 'video' ? 'Appel vidéo lancé' : 'Appel audio lancé',
    }).catch(() => {});
  };

  const acceptIncomingCall = async () => {
    if (!incomingOffer) return;
    try {
      const pc = await setupPeerConnection(incomingOffer.fromUserId, incomingOffer.mode);
      await pc.setRemoteDescription(new RTCSessionDescription(incomingOffer.sdp));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      sendSignal({
        type: 'call:answer',
        targetUserId: incomingOffer.fromUserId,
        sdp: answer,
      });
      setCallState('connected');
      setIncomingOffer(null);
    } catch (err) {
      const mode = incomingOffer.mode;
      cleanupCall();
      notifyToast(getMediaErrorMessage(err, mode === 'video' ? 'both' : 'microphone'), 'error');
    }
  };

  const hangupCall = () => {
    if (callTargetId) {
      sendSignal({ type: 'call:hangup', targetUserId: callTargetId });
    }
    cleanupCall();
  };

  const postMessage = async (payload: {
    type: ChatMessage['type'];
    text?: string;
    mediaUrl?: string;
    product?: Product;
    durationSec?: number;
  }) => {
    if (!firebaseUser || !activeConv) return;
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant d’envoyer des messages.', 'info');
      return;
    }
    if (isOtherBlocked) {
      notifyToast('Utilisateur bloqué.', 'error');
      return;
    }
    const msgId = sanitizeId(`msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
    const senderName = clampStr(userProfile?.displayName || firebaseUser.displayName || 'Moi', 80) || 'Moi';

    const docData: Record<string, unknown> = {
      id: msgId,
      senderId: firebaseUser.uid,
      senderName,
      type: payload.type,
      createdAt: serverTimestamp(),
    };
    if (payload.text) docData.text = clampStr(payload.text, 2000);
    if (payload.mediaUrl) docData.mediaUrl = clampStr(payload.mediaUrl, 300);
    if (payload.durationSec !== undefined) {
      docData.durationSec = Math.min(600, Math.max(0, Math.round(payload.durationSec)));
    }
    if (payload.product) {
      docData.productId = payload.product.id;
      docData.productTitle = clampStr(payload.product.title, 120);
      docData.productPrice = Math.max(0, Number(payload.product.price) || 0);
      docData.productImageUrl = clampStr(payload.product.imageUrl, 300);
    }

    try {
      const preview = clampStr(
        payload.type === 'voice'
          ? 'Message vocal'
          : payload.type === 'image'
            ? 'Photo envoyée'
            : payload.type === 'video'
              ? 'Vidéo envoyée'
              : payload.type === 'product_link'
                ? `Produit : ${payload.product?.title || ''}`
                : payload.text || '',
        300,
      );

      const batch = writeBatch(db);
      batch.set(doc(db, 'conversations', activeConv.id, 'messages', msgId), docData);
      batch.update(doc(db, 'conversations', activeConv.id), {
        lastMessage: preview,
        lastSenderId: firebaseUser.uid,
        hiddenFor: [],
        unreadFor: otherParticipantId ? [otherParticipantId] : [],
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible d’envoyer le message.'), 'error');
      logFirestoreError(err, OperationType.WRITE, `conversations/${activeConv.id}/messages`);
    }
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser?.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant d’envoyer un message.', 'info');
      return;
    }
    const clean = clampStr(textDraft, 2000);
    if (!clean) return;
    setSending(true);
    setTextDraft('');
    try {
      await postMessage({ type: 'text', text: clean });
    } finally {
      setSending(false);
    }
  };

  const toggleVoiceRecord = async () => {
    if (recordingVoice) {
      if (voiceRecorderRef.current && voiceRecorderRef.current.state !== 'inactive') {
        voiceRecorderRef.current.stop();
      }
      if (voiceTimerRef.current) clearInterval(voiceTimerRef.current);
      setRecordingVoice(false);
      return;
    }

    if (!firebaseUser?.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant d’envoyer un vocal.', 'info');
      return;
    }
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      notifyToast('L’enregistrement vocal n’est pas pris en charge sur ce navigateur.', 'error');
      return;
    }

    try {
      const stream = await requestMediaStream({ audio: true });
      voiceChunksRef.current = [];
      const supportedMime = getSupportedAudioMimeType();
      const recorder = supportedMime
        ? new MediaRecorder(stream, { mimeType: supportedMime })
        : new MediaRecorder(stream);
      voiceRecorderRef.current = recorder;
      const startedAt = Date.now();
      setVoiceSeconds(0);
      voiceTimerRef.current = setInterval(() => {
        setVoiceSeconds(Math.floor((Date.now() - startedAt) / 1000));
      }, 1000);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) voiceChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (voiceChunksRef.current.length === 0) return;
        const duration = Math.min(600, Math.max(1, Math.floor((Date.now() - startedAt) / 1000)));
        const mime = recorder.mimeType || supportedMime || 'audio/webm';
        const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm';
        const blob = new Blob(voiceChunksRef.current, { type: mime });
        const file = new File([blob], `voice_${Date.now()}.${ext}`, { type: mime });
        setUploadingMedia(true);
        try {
          const uploaded = await uploadMediaFile(file);
          await postMessage({ type: 'voice', mediaUrl: uploaded.url, durationSec: duration });
        } catch (err) {
          notifyToast(getFriendlyErrorMessage(err, 'Erreur message vocal'), 'error');
        } finally {
          setUploadingMedia(false);
        }
      };
      recorder.start();
      setRecordingVoice(true);
    } catch (err) {
      if (voiceTimerRef.current) clearInterval(voiceTimerRef.current);
      setRecordingVoice(false);
      notifyToast(getMediaErrorMessage(err, 'microphone'), 'error');
    }
  };

  const handleMediaAttach = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!firebaseUser?.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant d’envoyer un fichier.', 'info');
      e.target.value = '';
      return;
    }
    setUploadingMedia(true);
    try {
      const uploaded = await uploadMediaFile(file);
      await postMessage({
        type: uploaded.mediaType === 'video' ? 'video' : 'image',
        mediaUrl: uploaded.url,
      });
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Erreur envoi fichier'), 'error');
    } finally {
      setUploadingMedia(false);
      e.target.value = '';
    }
  };

  const handleBlockToggle = async () => {
    if (!otherParticipantId) return;
    if (!firebaseUser?.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de gérer les utilisateurs bloqués.', 'info');
      return;
    }
    const current = userProfile?.blockedUserIds || [];
    const next = isOtherBlocked
      ? current.filter((id) => id !== otherParticipantId)
      : [...current, otherParticipantId];
    await updateUserProfile({ blockedUserIds: next });
  };

  const handleReportUser = async () => {
    if (!firebaseUser || !otherParticipantId) return;
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de signaler un utilisateur.', 'info');
      return;
    }
    const reportId = sanitizeId(`rep_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
    try {
      await setDoc(doc(db, 'reports', reportId), {
        id: reportId,
        reporterId: firebaseUser.uid,
        targetType: 'user',
        targetId: otherParticipantId,
        reason: clampStr(`Signalement depuis la messagerie (${otherName})`, 500),
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      notifyToast('Signalement envoyé aux administrateurs', 'success');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible d’envoyer le signalement.'), 'error');
      logFirestoreError(err, OperationType.CREATE, `reports/${reportId}`);
    }
  };

  const getMessagePreview = (m: ChatMessage): string =>
    clampStr(
      m.type === 'voice'
        ? 'Message vocal'
        : m.type === 'image'
          ? 'Photo envoyée'
          : m.type === 'video'
            ? 'Vidéo envoyée'
            : m.type === 'product_link'
              ? `Produit : ${m.productTitle || ''}`
              : m.text || 'Message',
      300,
    );

  const handleDeleteMessage = async (msg: ChatMessage) => {
    if (!firebaseUser || !activeConv) return;
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de supprimer un message.', 'info');
      setConfirmDeleteId(null);
      return;
    }
    const canDelete = msg.senderId === firebaseUser.uid || isAdmin;
    if (!canDelete) return;

    setDeletingMessageId(msg.id);
    try {
      const remaining = messages.filter((m) => m.id !== msg.id);
      const isLatest = messages[messages.length - 1]?.id === msg.id;

      const batch = writeBatch(db);
      batch.delete(doc(db, 'conversations', activeConv.id, 'messages', msg.id));

      if (isLatest) {
        const prevMsg = remaining[remaining.length - 1];
        batch.update(doc(db, 'conversations', activeConv.id), {
          lastMessage: prevMsg ? getMessagePreview(prevMsg) : 'Message supprimé',
          lastSenderId: prevMsg ? prevMsg.senderId : '',
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      setOlderMessages((prev) => prev.filter((m) => m.id !== msg.id));
      setConfirmDeleteId(null);
      notifyToast('Message supprimé', 'info');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de supprimer le message.'), 'error');
      logFirestoreError(err, OperationType.DELETE, `conversations/${activeConv.id}/messages/${msg.id}`);
    } finally {
      setDeletingMessageId(null);
    }
  };

  const handleDeleteContact = async (conv: Conversation) => {
    if (!firebaseUser) return;
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de supprimer un contact.', 'info');
      setConfirmDeleteConvId(null);
      return;
    }
    setDeletingConvId(conv.id);
    try {
      const nextHidden = Array.from(new Set([...(conv.hiddenFor || []), firebaseUser.uid])).slice(0, 2);
      const nextUnread = (conv.unreadFor || []).filter((id) => id !== firebaseUser.uid);
      await updateDoc(doc(db, 'conversations', conv.id), {
        hiddenFor: nextHidden,
        unreadFor: nextUnread,
      });
      setConfirmDeleteConvId(null);
      if (activeConversationId === conv.id || activeConv?.id === conv.id) {
        setActiveConversationId(null);
      }
      notifyToast('Contact supprimé de vos discussions', 'info');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de supprimer ce contact.'), 'error');
      logFirestoreError(err, OperationType.UPDATE, `conversations/${conv.id}`);
    } finally {
      setDeletingConvId(null);
    }
  };

  const handleStreamScroll = () => {
    const el = streamRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(distance > 160);
  };

  if (!firebaseUser) {
    return (
      <div className="max-w-xl mx-3 my-6 md:mx-auto md:my-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-4">
        <MessageCircle className="w-10 h-10 text-emerald-600 mx-auto" />
        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          Messagerie privée & Appels vidéo
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Connectez-vous pour discuter en temps réel avec les commerçants, envoyer des notes vocales et recevoir vos fiches produits.
        </p>
        <button
          type="button"
          onClick={() => setIsAuthModalOpen(true)}
          className="px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
        >
          Se connecter
        </button>
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-slate-900 border-0 md:border border-slate-200 dark:border-slate-800 rounded-none md:rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 h-[calc(100dvh-3.5rem)] md:h-[calc(100dvh-9.5rem)] md:min-h-[500px] md:max-h-[820px] lg:h-[680px] shadow-none md:shadow-sm">
      {/* Conversations / Contacts Sidebar */}
      <aside
        className={`lg:col-span-4 border-r border-slate-200 dark:border-slate-800 flex flex-col min-h-0 bg-white dark:bg-slate-900 ${
          isMobileThreadOpen ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 space-y-3 bg-slate-50/70 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('accueil')}
                aria-label="Retour à l'accueil"
                className="md:hidden glass-icon-btn h-8 w-8 -ml-1"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Discussions
              </h2>
            </div>
            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-100/80 dark:bg-emerald-950/70 px-2 py-0.5 rounded-full">
              {conversations.length}
            </span>
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-600/80 dark:text-white/75 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
            <input
              type="text"
              value={contactSearch}
              onChange={(e) => setContactSearch(e.target.value)}
              placeholder="Rechercher"
              className="glass-input w-full h-10 pl-10 pr-9 text-xs font-medium"
            />
            {contactSearch && (
              <button
                type="button"
                onClick={() => setContactSearch('')}
                aria-label="Effacer la recherche"
                className="p-1 absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2.5 sm:p-3 space-y-2.5 bg-slate-50/60 dark:bg-slate-950/40" role="list">
          {filteredConversations.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <MessageCircle className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                {contactSearch.trim() ? 'Aucun contact trouvé' : 'Aucune discussion active'}
              </p>
              <p className="text-xs text-slate-400">
                {contactSearch.trim()
                  ? 'Essayez un autre nom ou boutique.'
                  : 'Cliquez sur « Discuter » sous un produit pour démarrer un échange.'}
              </p>
            </div>
          ) : (
            filteredConversations.map((conv) => {
              const peerId = conv.participantIds.find((id) => id !== firebaseUser.uid) || '';
              const peerName = conv.participantNames?.[peerId] || conv.shopName || 'Boutique';
              const matchedShop =
                (conv.shopId ? shops.find((s) => s.id === conv.shopId) : undefined) ||
                shops.find((s) => s.ownerId === peerId);
              const peerAvatarUrl = matchedShop?.logoUrl ? resolveMediaUrl(matchedShop.logoUrl, '') : '';
              const isOnline = onlineUserIds.includes(peerId);
              const selected = activeConv?.id === conv.id;
              const unread = Boolean(conv.unreadFor?.includes(firebaseUser.uid));
              const isConfirmingConv = confirmDeleteConvId === conv.id;
              const isDeletingConv = deletingConvId === conv.id;
              const sentByMe = conv.lastSenderId === firebaseUser.uid;
              return (
                <div
                  key={conv.id}
                  role="listitem"
                  className={`group rounded-2xl border p-3 transition-all shadow-xs ${
                    selected
                      ? 'bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 shadow-sm'
                      : unread
                        ? 'bg-white dark:bg-slate-900 border-emerald-200 dark:border-emerald-900/70 hover:border-emerald-300'
                        : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteConvId(null);
                        setActiveConversationId(conv.id);
                      }}
                      className="flex-1 min-w-0 text-left flex items-center gap-3"
                    >
                      <div className="relative shrink-0">
                        {peerAvatarUrl ? (
                          <img
                            src={peerAvatarUrl}
                            alt={peerName}
                            referrerPolicy="no-referrer"
                            className="w-12 h-12 rounded-full object-cover border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800"
                          />
                        ) : (
                          <div
                            className={`w-12 h-12 rounded-full ${getAvatarTone(peerId || peerName)} text-white text-xs font-bold flex items-center justify-center`}
                          >
                            {getInitials(peerName)}
                          </div>
                        )}
                        {isOnline && (
                          <span
                            title="En ligne"
                            className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-sm truncate ${unread ? 'font-extrabold text-slate-950 dark:text-white' : 'font-semibold text-slate-900 dark:text-slate-100'}`}>
                            {peerName}
                          </span>
                          <span className={`text-[11px] shrink-0 ${unread ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-slate-400'}`}>
                            {formatBubbleTime(conv.updatedAt) || formatRelativeDate(conv.updatedAt)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-1">
                          <p className={`text-xs truncate flex items-center gap-1 ${unread ? 'text-slate-900 dark:text-slate-100 font-semibold' : 'text-slate-500 dark:text-slate-400'}`}>
                            {sentByMe && (
                              <CheckCheck
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  peerId && !conv.unreadFor?.includes(peerId) ? 'text-sky-500' : 'text-slate-400'
                                }`}
                              />
                            )}
                            <span className="truncate">{conv.lastMessage || 'Ouvrir la discussion'}</span>
                          </p>
                          {unread && (
                            <span
                              className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold shrink-0"
                              aria-label="Message non lu"
                            >
                              Nouveau
                            </span>
                          )}
                        </div>
                      </div>
                    </button>

                    {!isConfirmingConv && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteConvId(conv.id)}
                        aria-label={`Supprimer le contact ${peerName}`}
                        title="Supprimer ce contact"
                        className="glass-icon-btn h-8 w-8 text-slate-500 hover:text-rose-600 sm:opacity-75 sm:group-hover:opacity-100"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {isConfirmingConv && (
                    <div className="mt-2.5 flex items-center justify-between gap-2 px-2 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60">
                      <span className="text-[11px] font-medium text-rose-700 dark:text-rose-300 truncate">
                        Supprimer {peerName} ?
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={isDeletingConv}
                          onClick={() => void handleDeleteContact(conv)}
                          className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold disabled:opacity-60"
                        >
                          {isDeletingConv ? '...' : 'Supprimer'}
                        </button>
                        <button
                          type="button"
                          disabled={isDeletingConv}
                          onClick={() => setConfirmDeleteConvId(null)}
                          className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-[11px] font-semibold"
                        >
                          Annuler
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Active Chat Thread */}
      <section
        className={`lg:col-span-8 flex-col min-h-0 relative ${
          isMobileThreadOpen ? 'flex' : 'hidden lg:flex'
        } ${!activeConv ? 'items-center justify-center bg-[#f0f2f5] dark:bg-slate-950' : ''}`}
      >
        {!activeConv ? (
          <div className="p-8 text-center space-y-2 max-w-sm">
            <div className="w-14 h-14 rounded-full bg-emerald-100 dark:bg-emerald-950/60 flex items-center justify-center mx-auto">
              <MessageCircle className="w-7 h-7 text-emerald-600" />
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Messagerie SHOP CONNECT
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Sélectionnez un contact dans la liste pour afficher la conversation, appeler ou partager un produit.
            </p>
          </div>
        ) : (
          <>
            {/* WhatsApp-style Chat Header */}
            <div className="px-3 sm:px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-[#f0f2f5] dark:bg-slate-900 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveConversationId(null)}
                  className="lg:hidden glass-icon-btn h-9 w-9 -ml-1"
                  aria-label="Retour aux discussions"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const matched =
                      (activeConv.shopId ? shops.find((s) => s.id === activeConv.shopId) : undefined) ||
                      shops.find((s) => s.ownerId === otherParticipantId);
                    if (matched) setSelectedShopView(matched);
                  }}
                  title="Ouvrir la page publique de la boutique"
                  className="relative shrink-0 rounded-full hover:opacity-90 transition-opacity"
                >
                  <div
                    className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full ${getAvatarTone(otherParticipantId || otherName)} text-white text-xs font-bold flex items-center justify-center`}
                  >
                    {getInitials(otherName)}
                  </div>
                  {onlineUserIds.includes(otherParticipantId) && (
                    <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-[#f0f2f5] dark:ring-slate-900" />
                  )}
                </button>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                    {otherName}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {isOtherBlocked
                      ? 'Contact bloqué'
                      : onlineUserIds.includes(otherParticipantId)
                        ? 'En ligne'
                        : 'Hors ligne'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => startCall('audio')}
                  title="Appel audio"
                  className="glass-icon-btn h-9 w-9"
                >
                  <Phone className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => startCall('video')}
                  title="Appel vidéo"
                  className="glass-icon-btn h-9 w-9"
                >
                  <Video className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteConvId(activeConv.id)}
                  title="Supprimer ce contact"
                  aria-label="Supprimer ce contact"
                  className="glass-icon-btn h-9 w-9 hover:text-rose-600"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleBlockToggle}
                  title={isOtherBlocked ? 'Débloquer' : 'Bloquer'}
                  className={`glass-icon-btn h-9 w-9 ${
                    isOtherBlocked ? 'glass-icon-btn-active text-rose-600' : ''
                  }`}
                >
                  <Ban className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleReportUser}
                  title="Signaler l'utilisateur"
                  className="glass-icon-btn h-9 w-9 hover:text-rose-600"
                >
                  <ShieldAlert className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Inline Delete Contact Confirmation Banner */}
            {confirmDeleteConvId === activeConv.id && (
              <div className="px-4 py-2.5 bg-rose-50 dark:bg-rose-950/50 border-b border-rose-200 dark:border-rose-900/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <span className="text-xs font-medium text-rose-800 dark:text-rose-200">
                  Supprimer <strong>{otherName}</strong> de votre liste de contacts ?
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={deletingConvId === activeConv.id}
                    onClick={() => void handleDeleteContact(activeConv)}
                    className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-60"
                  >
                    {deletingConvId === activeConv.id ? 'Suppression...' : 'Supprimer'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteConvId(null)}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold"
                  >
                    Annuler
                  </button>
                </div>
              </div>
            )}

            {/* WebRTC Call Overlay */}
            {callState !== 'idle' && (
              <div className="p-4 bg-slate-950 text-white border-b border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-4 shrink-0">
                <div className="flex flex-wrap items-center gap-3">
                  {callMode === 'video' ? (
                    <div className="flex gap-2">
                      <video ref={localVideoRef} autoPlay muted playsInline className="w-16 h-12 sm:w-20 sm:h-14 rounded-lg bg-slate-800 object-cover" />
                      <video ref={remoteVideoRef} autoPlay playsInline className="w-20 h-12 sm:w-24 sm:h-14 rounded-lg bg-slate-800 object-cover" />
                    </div>
                  ) : (
                    <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />
                  )}
                  <div>
                    <p className="text-sm font-bold">
                      {callState === 'incoming'
                        ? `Appel ${callMode === 'video' ? 'vidéo' : 'audio'} entrant...`
                        : callState === 'calling'
                          ? `Appel de ${otherName}...`
                          : `En ligne avec ${otherName}`}
                    </p>
                    <p className="text-xs text-slate-400">Connexion WebRTC directe</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {callState === 'incoming' && (
                    <button
                      type="button"
                      onClick={acceptIncomingCall}
                      className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
                    >
                      Décrocher
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={hangupCall}
                    className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <PhoneOff className="w-3.5 h-3.5" />
                    Raccrocher
                  </button>
                </div>
              </div>
            )}

            {/* WhatsApp-style Messages Stream */}
            <div
              ref={streamRef}
              onScroll={handleStreamScroll}
              className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-4 space-y-2 bg-[#efeae2] dark:bg-slate-950 bg-[radial-gradient(rgba(15,23,42,0.055)_1px,transparent_1px)] dark:bg-[radial-gradient(rgba(255,255,255,0.035)_1px,transparent_1px)] [background-size:18px_18px] relative"
            >
              {hasMoreMessages && (
                <div className="flex justify-center mb-2">
                  <button
                    type="button"
                    disabled={loadingOlderMessages}
                    onClick={() => void loadOlderMessages()}
                    className="px-3.5 py-1.5 rounded-full bg-white/90 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 shadow-sm hover:bg-white disabled:opacity-50"
                  >
                    {loadingOlderMessages ? 'Chargement...' : 'Charger les messages précédents'}
                  </button>
                </div>
              )}
              {messages.length === 0 && (
                <div className="py-12 flex justify-center">
                  <div className="px-5 py-3 rounded-2xl bg-white/90 dark:bg-slate-900/90 border border-slate-200/70 dark:border-slate-800 text-center space-y-1 shadow-xs max-w-xs">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Discussion avec {otherName}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Envoyez un message, une photo, une note vocale ou une fiche produit.
                    </p>
                  </div>
                </div>
              )}
              {messages.map((msg, idx) => {
                const mine = msg.senderId === firebaseUser.uid;
                const canDelete = mine || isAdmin;
                const isConfirmingDelete = confirmDeleteId === msg.id;
                const isDeletingThis = deletingMessageId === msg.id;
                const prevMsg = idx > 0 ? messages[idx - 1] : null;
                const dayKey = getDayKey(msg.createdAt);
                const showDateSep = !prevMsg || getDayKey(prevMsg.createdAt) !== dayKey;
                return (
                  <React.Fragment key={msg.id}>
                    {showDateSep && (
                      <div className="flex justify-center my-3">
                        <span className="px-3 py-1 rounded-lg bg-white/90 dark:bg-slate-900 text-[11px] font-medium text-slate-600 dark:text-slate-300 shadow-xs border border-slate-200/50 dark:border-slate-800">
                          {formatDayLabel(msg.createdAt)}
                        </span>
                      </div>
                    )}
                    <div className={`flex ${mine ? 'justify-end' : 'justify-start'} group`}>
                      <div
                        className={`max-w-[85%] sm:max-w-[68%] rounded-2xl px-3 py-2 text-sm space-y-1.5 shadow-xs ${
                          mine
                            ? 'bg-[#d9fdd3] dark:bg-emerald-900/90 text-slate-900 dark:text-slate-100 rounded-tr-sm'
                            : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-tl-sm border border-slate-200/60 dark:border-slate-800'
                        }`}
                      >
                        {msg.type === 'image' && msg.mediaUrl && (
                          <button
                            type="button"
                            onClick={() => setLightboxImageUrl(resolveMediaUrl(msg.mediaUrl, DEFAULT_PRODUCT_PLACEHOLDER))}
                            className="block rounded-xl overflow-hidden focus:outline-none focus:ring-2 focus:ring-emerald-500"
                          >
                            <img
                              src={resolveMediaUrl(msg.mediaUrl, DEFAULT_PRODUCT_PLACEHOLDER)}
                              alt="Photo partagée"
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                const target = e.currentTarget;
                                if (target.src !== DEFAULT_PRODUCT_PLACEHOLDER) {
                                  target.src = DEFAULT_PRODUCT_PLACEHOLDER;
                                }
                              }}
                              className="rounded-xl max-h-64 w-auto object-cover"
                            />
                          </button>
                        )}
                        {msg.type === 'video' && msg.mediaUrl && (
                          <video src={resolveMediaUrl(msg.mediaUrl, '')} controls className="rounded-xl max-h-64 w-full" />
                        )}
                        {msg.type === 'voice' && msg.mediaUrl && (
                          <div className="space-y-1 min-w-[200px]">
                            <audio src={resolveMediaUrl(msg.mediaUrl, '')} controls className="h-9 max-w-full w-full" />
                            <span className="block text-[11px] text-slate-600 dark:text-slate-300">
                              Note vocale · {msg.durationSec || 1}s
                            </span>
                          </div>
                        )}
                        {msg.type === 'product_link' && msg.productTitle && (
                          <div className="p-2 rounded-xl bg-black/5 dark:bg-white/10 flex items-center gap-2.5">
                            {msg.productImageUrl && (
                              <img
                                src={resolveMediaUrl(msg.productImageUrl, DEFAULT_PRODUCT_PLACEHOLDER)}
                                alt={msg.productTitle}
                                referrerPolicy="no-referrer"
                                onError={(e) => {
                                  const target = e.currentTarget;
                                  if (target.src !== DEFAULT_PRODUCT_PLACEHOLDER) {
                                    target.src = DEFAULT_PRODUCT_PLACEHOLDER;
                                  }
                                }}
                                className="w-12 h-12 rounded-lg object-cover shrink-0"
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold truncate">{msg.productTitle}</p>
                              <p className="text-xs font-mono-num text-emerald-700 dark:text-emerald-300 font-semibold">
                                {formatXOF(msg.productPrice || 0)}
                              </p>
                            </div>
                            {msg.productId && canBuy && (
                              <button
                                type="button"
                                onClick={() => {
                                  const found = products.find((p) => p.id === msg.productId);
                                  if (found) {
                                    addToCart(found, 1);
                                    setIsCartOpen(true);
                                  } else {
                                    notifyToast('Produit introuvable dans le catalogue actuel.', 'info');
                                  }
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shrink-0"
                              >
                                Acheter
                              </button>
                            )}
                          </div>
                        )}
                        {msg.text && <p className="leading-relaxed break-words whitespace-pre-wrap">{msg.text}</p>}
                        <div className="flex items-center justify-end gap-2 pt-0.5">
                          {canDelete && (
                            isConfirmingDelete ? (
                              <div className="flex items-center gap-1.5 text-[10px] font-semibold mr-auto">
                                <button
                                  type="button"
                                  disabled={isDeletingThis}
                                  onClick={() => void handleDeleteMessage(msg)}
                                  className="px-2 py-0.5 rounded-md transition-colors disabled:opacity-60 bg-rose-600 hover:bg-rose-700 text-white"
                                >
                                  {isDeletingThis ? '...' : 'Supprimer'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isDeletingThis}
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-1.5 py-0.5 rounded-md bg-black/10 hover:bg-black/15 dark:bg-white/10 dark:hover:bg-white/20 text-slate-700 dark:text-slate-200 transition-colors"
                                >
                                  Annuler
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(msg.id)}
                                aria-label="Supprimer le message"
                                title="Supprimer ce message"
                                className="p-0.5 mr-auto rounded text-slate-400 hover:text-rose-600 transition-colors sm:opacity-0 sm:group-hover:opacity-100"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )
                          )}
                          <span className="text-[10px] text-slate-500 dark:text-slate-300/80 whitespace-nowrap">
                            {formatBubbleTime(msg.createdAt) || formatRelativeDate(msg.createdAt)}
                          </span>
                          {mine && (
                            <CheckCheck
                              className={`w-3.5 h-3.5 shrink-0 ${
                                isPeerRead ? 'text-sky-500' : 'text-slate-400 dark:text-slate-400'
                              }`}
                            />
                          )}
                        </div>
                      </div>
                    </div>
                  </React.Fragment>
                );
              })}
              <div ref={bottomRef} />
            </div>

            {/* Scroll-to-bottom Floating Button */}
            {showScrollBottom && (
              <button
                type="button"
                onClick={() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' })}
                aria-label="Aller en bas"
                className="absolute right-4 bottom-20 w-9 h-9 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-md flex items-center justify-center text-slate-600 dark:text-slate-200 hover:bg-slate-50 z-10"
              >
                <ChevronDown className="w-5 h-5" />
              </button>
            )}

            {/* Quick Emoji Bar */}
            {showEmojiPicker && (
              <div className="px-3 py-2 border-t border-slate-200 dark:border-slate-800 bg-[#f0f2f5] dark:bg-slate-900 flex items-center gap-1.5 overflow-x-auto shrink-0">
                {QUICK_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => setTextDraft((prev) => `${prev}${emoji}`)}
                    className="w-9 h-9 rounded-full hover:bg-white dark:hover:bg-slate-800 text-lg flex items-center justify-center shrink-0 transition-transform active:scale-90"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}

            {/* Product Link Quick Picker */}
            {showProductPicker && (
              <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-[#f0f2f5] dark:bg-slate-900 flex gap-2 overflow-x-auto shrink-0">
                {pickerProducts.map((prod) => (
                  <button
                    key={prod.id}
                    type="button"
                    onClick={() => {
                      postMessage({ type: 'product_link', product: prod, text: `Voici le lien du produit : ${prod.title}` });
                      setShowProductPicker(false);
                    }}
                    className="flex items-center gap-2 p-2 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 shrink-0 hover:border-emerald-500"
                  >
                    <img
                      src={resolveMediaUrl(prod.imageUrl, DEFAULT_PRODUCT_PLACEHOLDER)}
                      alt={prod.title}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        const target = e.currentTarget;
                        if (target.src !== DEFAULT_PRODUCT_PLACEHOLDER) {
                          target.src = DEFAULT_PRODUCT_PLACEHOLDER;
                        }
                      }}
                      className="w-8 h-8 rounded object-cover"
                    />
                    <div className="text-left">
                      <p className="text-xs font-semibold truncate max-w-[130px]">{prod.title}</p>
                      <p className="text-[11px] font-mono-num text-emerald-600">{formatXOF(prod.price)}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {/* WhatsApp-style Message Composer */}
            <form
              onSubmit={handleSendText}
              className="px-2 sm:px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))] md:py-2 bg-[#f0f2f5] dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center gap-1 sm:gap-2 shrink-0"
            >
              <button
                type="button"
                onClick={() => {
                  setShowEmojiPicker((v) => !v);
                  setShowProductPicker(false);
                }}
                disabled={isOtherBlocked}
                title="Emojis"
                className={`glass-icon-btn h-8 w-8 disabled:opacity-50 ${
                  showEmojiPicker ? 'glass-icon-btn-active' : ''
                }`}
              >
                <Smile className="w-4 h-4" />
              </button>

              <label
                title="Envoyer photo ou vidéo"
                className={`glass-icon-btn h-8 w-8 ${
                  uploadingMedia || isOtherBlocked ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
                }`}
              >
                <ImagePlus className="w-4 h-4" />
                <input
                  type="file"
                  accept="image/*,video/*"
                  disabled={uploadingMedia || isOtherBlocked}
                  className="hidden"
                  onChange={handleMediaAttach}
                />
              </label>

              <button
                type="button"
                onClick={() => {
                  setShowProductPicker((v) => !v);
                  setShowEmojiPicker(false);
                }}
                disabled={isOtherBlocked}
                title="Envoyer un lien produit"
                className={`glass-icon-btn h-8 w-8 disabled:opacity-50 ${
                  showProductPicker ? 'glass-icon-btn-active' : ''
                }`}
              >
                <Package className="w-4 h-4" />
              </button>

              <input
                type="text"
                value={textDraft}
                onChange={(e) => setTextDraft(e.target.value)}
                disabled={isOtherBlocked || recordingVoice}
                placeholder={
                  isOtherBlocked
                    ? 'Contact bloqué'
                    : recordingVoice
                      ? `Enregistrement vocal (${voiceSeconds}s)...`
                      : 'Écrire un message...'
                }
                className="flex-1 min-w-0 h-10 sm:h-11 px-4 text-sm rounded-full border border-slate-200/80 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />

              <button
                type="button"
                onClick={toggleVoiceRecord}
                disabled={uploadingMedia || isOtherBlocked}
                aria-label={recordingVoice ? 'Arrêter et envoyer vocal' : 'Message vocal'}
                title={recordingVoice ? 'Arrêter et envoyer vocal' : 'Message vocal'}
                className={`h-10 sm:h-11 px-2.5 gap-1 disabled:opacity-50 ${
                  recordingVoice
                    ? 'rounded-full bg-rose-600 text-white border border-white/25 inline-flex items-center justify-center animate-pulse'
                    : 'glass-icon-btn w-10 sm:w-11'
                }`}
              >
                {recordingVoice ? <Square className="w-4 h-4" /> : <Mic className="w-5 h-5" />}
                {recordingVoice && <span className="text-[11px] font-mono-num pr-1">{voiceSeconds}s</span>}
              </button>

              <button
                type="submit"
                disabled={sending || !textDraft.trim() || isOtherBlocked || recordingVoice}
                aria-label="Envoyer"
                className="h-10 w-10 sm:h-11 sm:w-11 flex items-center justify-center rounded-full bg-emerald-600 hover:bg-emerald-700 text-white border border-white/25 disabled:opacity-45 shrink-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_4px_14px_rgba(16,185,129,0.28)]"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </>
        )}
      </section>

      {/* Photo Lightbox Preview */}
      {lightboxImageUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
          onClick={() => setLightboxImageUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxImageUrl(null)}
            aria-label="Fermer l'image"
            className="glass-icon-btn-dark absolute top-4 right-4 h-11 w-11"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImageUrl}
            alt="Aperçu photo"
            referrerPolicy="no-referrer"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] max-w-[92vw] rounded-xl object-contain"
          />
        </div>
      )}
    </div>
  );
}
