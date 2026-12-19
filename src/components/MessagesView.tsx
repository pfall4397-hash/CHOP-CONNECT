import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Send,
  Mic,
  Square,
  ImagePlus,
  Phone,
  Video,
  PhoneOff,
  ShoppingBag,
  ShieldAlert,
  Ban,
  MessageCircle,
  ArrowLeft,
  Package,
  Trash2,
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
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { useApp } from '../context/AppContext';
import { db, logFirestoreError, OperationType } from '../firebase';
import type { ChatMessage, Product } from '../types/shopconnect';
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
    addToCart,
    setIsCartOpen,
    setIsAuthModalOpen,
    uploadMediaFile,
    updateUserProfile,
    onlineUserIds,
    isSocketConnected,
    sendSignal,
    subscribeSignal,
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
  const [sending, setSending] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingMessageId, setDeletingMessageId] = useState<string | null>(null);
  const prevLatestCountRef = useRef(0);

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

  const activeConvId = activeConv?.id || null;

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

  if (!firebaseUser) {
    return (
      <div className="max-w-xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-4">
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
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 h-[calc(100dvh-10.5rem)] min-h-[420px] max-h-[760px] lg:h-[640px]">
      {/* Conversations List */}
      <aside
        className={`lg:col-span-4 border-r border-slate-200 dark:border-slate-800 flex flex-col min-h-0 ${
          isMobileThreadOpen ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Discussions ({conversations.length})
          </h2>
        </div>
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {conversations.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Aucune conversation active.
              </p>
              <p className="text-xs text-slate-400">
                Cliquez sur « Discuter » sous un produit pour démarrer une conversation directe avec un commerçant.
              </p>
            </div>
          ) : (
            conversations.map((conv) => {
              const peerId = conv.participantIds.find((id) => id !== firebaseUser.uid) || '';
              const peerName = conv.participantNames?.[peerId] || conv.shopName || 'Boutique';
              const isOnline = onlineUserIds.includes(peerId);
              const selected = activeConv?.id === conv.id;
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => setActiveConversationId(conv.id)}
                  className={`w-full text-left px-4 py-3.5 flex items-center justify-between gap-3 transition-colors ${
                    selected
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/40'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {peerName}
                      </span>
                      {isOnline && (
                        <span className="text-[11px] text-emerald-600 font-medium">· En ligne</span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {conv.lastMessage || 'Ouvrir la discussion'}
                    </p>
                  </div>
                  <span className="text-[11px] text-slate-400 shrink-0">
                    {formatRelativeDate(conv.updatedAt)}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Active Chat Thread */}
      <section
        className={`lg:col-span-8 flex-col min-h-0 ${
          isMobileThreadOpen ? 'flex' : 'hidden lg:flex'
        } ${!activeConv ? 'items-center justify-center' : ''}`}
      >
        {!activeConv ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Sélectionnez une conversation pour afficher les messages.
          </div>
        ) : (
          <>
            {/* Chat Header */}
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveConversationId(null)}
                  className="lg:hidden p-2 -ml-2 rounded-lg text-slate-500"
                  aria-label="Retour aux discussions"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                    {otherName}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {onlineUserIds.includes(otherParticipantId) ? 'Connecté en direct' : 'Messagerie sécurisée'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => startCall('audio')}
                  title="Appel audio"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Phone className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => startCall('video')}
                  title="Appel vidéo"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Video className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleBlockToggle}
                  title={isOtherBlocked ? 'Débloquer' : 'Bloquer'}
                  className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl ${
                    isOtherBlocked ? 'text-rose-600 bg-rose-50 dark:bg-rose-950/40' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Ban className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleReportUser}
                  title="Signaler l'utilisateur"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:text-rose-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ShieldAlert className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* WebRTC Call Overlay */}
            {callState !== 'idle' && (
              <div className="p-4 bg-slate-950 text-white border-b border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-4">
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

            {/* Messages Stream */}
            <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5 space-y-3 bg-slate-50/70 dark:bg-slate-950/60">
              {hasMoreMessages && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    disabled={loadingOlderMessages}
                    onClick={() => void loadOlderMessages()}
                    className="px-3.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    {loadingOlderMessages ? 'Chargement...' : 'Charger les messages précédents'}
                  </button>
                </div>
              )}
              {messages.length === 0 && (
                <div className="py-10 text-center space-y-1.5">
                  <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                    Démarrez la discussion avec {otherName}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Envoyez un message, une note vocale ou partagez directement une fiche produit.
                  </p>
                </div>
              )}
              {messages.map((msg) => {
                const mine = msg.senderId === firebaseUser.uid;
                const canDelete = mine || isAdmin;
                const isConfirmingDelete = confirmDeleteId === msg.id;
                const isDeletingThis = deletingMessageId === msg.id;
                return (
                  <div key={msg.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`max-w-[82%] sm:max-w-[70%] rounded-2xl px-4 py-2.5 text-sm space-y-2 ${
                        mine
                          ? 'bg-emerald-600 text-white rounded-br-sm'
                          : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 rounded-bl-sm'
                      }`}
                    >
                      {msg.type === 'image' && msg.mediaUrl && (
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
                          className="rounded-xl max-h-56 object-cover"
                        />
                      )}
                      {msg.type === 'video' && msg.mediaUrl && (
                        <video src={resolveMediaUrl(msg.mediaUrl, '')} controls className="rounded-xl max-h-56 w-full" />
                      )}
                      {msg.type === 'voice' && msg.mediaUrl && (
                        <div className="space-y-1">
                          <audio src={resolveMediaUrl(msg.mediaUrl, '')} controls className="h-9 max-w-full" />
                          <span className="block text-[11px] opacity-80">
                            Note vocale · {msg.durationSec || 1}s
                          </span>
                        </div>
                      )}
                      {msg.type === 'product_link' && msg.productTitle && (
                        <div className="p-2.5 rounded-xl bg-black/10 dark:bg-white/5 flex items-center gap-3">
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
                            <p className="text-xs font-mono-num opacity-90">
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
                              className="px-2.5 py-1.5 rounded-lg bg-white text-slate-900 text-xs font-semibold shrink-0"
                            >
                              Acheter
                            </button>
                          )}
                        </div>
                      )}
                      {msg.text && <p className="leading-relaxed break-words">{msg.text}</p>}
                      <div className="flex items-center justify-between gap-3 pt-0.5">
                        <p className={`text-[10px] ${mine ? 'text-white/75' : 'text-slate-400'}`}>
                          {formatRelativeDate(msg.createdAt)}
                        </p>
                        {canDelete && (
                          isConfirmingDelete ? (
                            <div className="flex items-center gap-1.5 text-[10px] font-semibold">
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
                                className={`px-1.5 py-0.5 rounded-md transition-colors disabled:opacity-60 ${
                                  mine
                                    ? 'bg-white/15 hover:bg-white/25 text-white'
                                    : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300'
                                }`}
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
                              className={`p-1 -m-1 rounded-md transition-colors ${
                                mine
                                  ? 'text-white/70 hover:text-white hover:bg-white/15'
                                  : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50'
                              }`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={bottomRef} />
            </div>

            {/* Product Link Quick Picker */}
            {showProductPicker && (
              <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex gap-2 overflow-x-auto">
                {pickerProducts.map((prod) => (
                  <button
                    key={prod.id}
                    type="button"
                    onClick={() => {
                      postMessage({ type: 'product_link', product: prod, text: `Voici le lien du produit : ${prod.title}` });
                      setShowProductPicker(false);
                    }}
                    className="flex items-center gap-2 p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shrink-0 hover:border-emerald-500"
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

            {/* Message Input Bar */}
            <form
              onSubmit={handleSendText}
              className="p-2 sm:p-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-1 sm:gap-2 shrink-0"
            >
              <label
                title="Envoyer photo ou vidéo"
                className={`min-h-[40px] min-w-[36px] sm:min-h-[44px] sm:min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 ${
                  uploadingMedia || isOtherBlocked ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
                }`}
              >
                <ImagePlus className="w-5 h-5" />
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
                onClick={() => setShowProductPicker((v) => !v)}
                disabled={isOtherBlocked}
                title="Envoyer un lien produit"
                className="min-h-[40px] min-w-[36px] sm:min-h-[44px] sm:min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 disabled:opacity-50"
              >
                <Package className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={toggleVoiceRecord}
                disabled={uploadingMedia || isOtherBlocked}
                title={recordingVoice ? 'Arrêter et envoyer vocal' : 'Message vocal'}
                className={`min-h-[40px] px-2 sm:min-h-[44px] sm:px-3 flex items-center justify-center gap-1.5 rounded-xl shrink-0 disabled:opacity-50 ${
                  recordingVoice
                    ? 'bg-rose-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {recordingVoice ? <Square className="w-4 h-4" /> : <Mic className="w-5 h-5" />}
                {recordingVoice && <span className="text-xs font-mono-num">{voiceSeconds}s</span>}
              </button>

              <input
                type="text"
                value={textDraft}
                onChange={(e) => setTextDraft(e.target.value)}
                disabled={isOtherBlocked}
                placeholder={isOtherBlocked ? 'Utilisateur bloqué' : 'Écrire un message...'}
                className="flex-1 min-w-0 px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />

              <button
                type="submit"
                disabled={sending || !textDraft.trim() || isOtherBlocked}
                aria-label="Envoyer"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50 shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}
