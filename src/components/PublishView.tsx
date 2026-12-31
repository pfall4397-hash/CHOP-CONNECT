import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  ImagePlus,
  Video,
  Play,
  Store,
  Trash2,
  Pencil,
  Check,
  X,
  PackagePlus,
  StopCircle,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Link2,
  CreditCard,
  AlertCircle,
  RefreshCw,
  Loader2,
  ZoomIn,
  ZoomOut,
  Lock,
  Unlock,
  MapPin,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { useApp } from '../context/AppContext';
import { db, logFirestoreError, OperationType } from '../firebase';
import { PRODUCT_CATEGORIES } from '../types/shopconnect';
import type { Product, ProductCategory } from '../types/shopconnect';
import {
  clampStr,
  DEFAULT_PRODUCT_PLACEHOLDER,
  DEFAULT_SHOP_PLACEHOLDER,
  formatXOF,
  getApiUrl,
  getFriendlyErrorMessage,
  hasApiBackend,
  isDefaultProductPlaceholder,
  resolveMediaUrl,
  sanitizeId,
} from '../utils/format';
import {
  REGION_NAMES,
  getDepartments,
  getCommunes,
  getQuartiers,
  getCoordsForLocation,
  inferRegionFromCity,
} from '../data/senegalLocations';
import { hashPhoneSha256 } from '../utils/contactMatch';
import { getMediaErrorMessage, getSupportedVideoMimeType, requestMediaStream } from '../utils/mediaPermissions';
import { computeVideoUnlockStatus } from '../utils/videoUnlock';
import {
  computeVideoCooldownStatus,
  formatNextVideoAllowedTime,
  formatRemainingDuration,
} from '../utils/videoCooldown';
import { WaveProgressRing } from './WaveProgressRing';
import { ProductMediaCarousel } from './ProductMediaCarousel';

export function PublishView() {
  const {
    firebaseUser,
    userProfile,
    isAdmin,
    canPublish,
    myShop,
    products,
    orders,
    setActiveTab,
    setIsAuthModalOpen,
    uploadMediaFile,
    merchantSubscription,
    merchantSubscriptionLoading,
    merchantSubscriptionError,
    refreshMerchantSubscription,
    freeLaunchMode,
    openSubscriptionTab,
    notifyToast,
  } = useApp();

  const [serverLastVideoMs, setServerLastVideoMs] = useState<number | null>(null);
  const [cooldownNowMs, setCooldownNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!firebaseUser || isAdmin || !hasApiBackend()) {
      setServerLastVideoMs(null);
      return;
    }
    let cancelled = false;
    firebaseUser
      .getIdToken()
      .then((token) =>
        fetch(getApiUrl('/api/publish/video-status'), {
          headers: { Authorization: `Bearer ${token}` },
        }),
      )
      .then((resp) => (resp.ok ? resp.json() : null))
      .then((data: { lastPublishedAtMs?: number | null } | null) => {
        if (!cancelled && data && typeof data.lastPublishedAtMs === 'number' && Number.isFinite(data.lastPublishedAtMs)) {
          setServerLastVideoMs(data.lastPublishedAtMs);
        }
      })
      .catch(() => {
        // Firestore rules + client cooldown remain active even if API probe fails
      });
    return () => {
      cancelled = true;
    };
  }, [firebaseUser, isAdmin, products.length]);

  const videoCooldown = useMemo(
    () =>
      computeVideoCooldownStatus({
        products,
        ownerId: firebaseUser?.uid,
        lastVideoPublishedAt: userProfile?.lastVideoPublishedAt,
        serverLastVideoMs,
        isAdmin,
        nowMs: cooldownNowMs,
      }),
    [products, firebaseUser?.uid, userProfile?.lastVideoPublishedAt, serverLastVideoMs, isAdmin, cooldownNowMs],
  );

  useEffect(() => {
    if (videoCooldown.canPublish) return;
    const id = window.setInterval(() => setCooldownNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, [videoCooldown.canPublish]);

  const isServicesAccount = !isAdmin && userProfile?.accountCategory === 'services';

  const videoUnlock = useMemo(
    () =>
      computeVideoUnlockStatus({
        orders,
        products,
        shopId: myShop?.id,
        ownerId: firebaseUser?.uid,
        isAdmin,
      }),
    [orders, products, myShop?.id, firebaseUser?.uid, isAdmin],
  );

  const isSubscriptionBlocked =
    !freeLaunchMode &&
    userProfile?.role === 'merchant' &&
    !isAdmin &&
    Boolean(merchantSubscription?.access) &&
    merchantSubscription?.access?.allowed === false;

  const isSubscriptionUnavailable =
    !freeLaunchMode &&
    userProfile?.role === 'merchant' &&
    !isAdmin &&
    !merchantSubscription?.access;

  // Shop Creation State
  const accountPhotoUrl = userProfile?.photoUrl || firebaseUser?.photoURL || '';
  const [shopName, setShopName] = useState('');
  const [shopCategory, setShopCategory] = useState<ProductCategory>('Mode & Wax');
  const [shopCity, setShopCity] = useState(userProfile?.city || 'Dakar');
  const [shopRegion, setShopRegion] = useState(userProfile?.region || inferRegionFromCity(userProfile?.city || 'Dakar') || 'Dakar');
  const [shopDepartment, setShopDepartment] = useState(userProfile?.department || '');
  const [shopCommune, setShopCommune] = useState(userProfile?.commune || '');
  const [shopQuartier, setShopQuartier] = useState(userProfile?.quartier || '');
  const [shopPhone, setShopPhone] = useState(userProfile?.phone || '+221 ');
  const [shopEmail, setShopEmail] = useState(userProfile?.email || firebaseUser?.email || '');
  const [shopDesc, setShopDesc] = useState('');
  const [shopLogoUrl, setShopLogoUrl] = useState(accountPhotoUrl || DEFAULT_SHOP_PLACEHOLDER);
  const [logoFailed, setLogoFailed] = useState(false);
  const [creatingShop, setCreatingShop] = useState(false);
  const cityPrefilledRef = useRef(false);
  const phonePrefilledRef = useRef(Boolean(userProfile?.phone));
  const emailPrefilledRef = useRef(Boolean(userProfile?.email || firebaseUser?.email));
  const logoPrefilledRef = useRef(Boolean(accountPhotoUrl));

  useEffect(() => {
    if (accountPhotoUrl && !logoPrefilledRef.current) {
      logoPrefilledRef.current = true;
      setLogoFailed(false);
      setShopLogoUrl(accountPhotoUrl);
    }
    if (userProfile?.phone && !phonePrefilledRef.current) {
      phonePrefilledRef.current = true;
      setShopPhone(userProfile.phone);
    }
    const nextEmail = userProfile?.email || firebaseUser?.email || '';
    if (nextEmail && !emailPrefilledRef.current) {
      emailPrefilledRef.current = true;
      setShopEmail(nextEmail);
    }
    if (userProfile?.city && !cityPrefilledRef.current) {
      cityPrefilledRef.current = true;
      setShopCity(userProfile.city);
      setShopRegion(userProfile.region || inferRegionFromCity(userProfile.city) || 'Dakar');
      setShopDepartment(userProfile.department || '');
      setShopCommune(userProfile.commune || '');
      setShopQuartier(userProfile.quartier || '');
    }
  }, [accountPhotoUrl, userProfile, firebaseUser]);

  // Product Form State
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [stock, setStock] = useState('10');
  const [category, setCategory] = useState<ProductCategory>('Mode & Wax');
  const [mediaType, setMediaType] = useState<'image' | 'video'>('image');
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [videoUrl, setVideoUrl] = useState('');
  const [audioUrl, setAudioUrl] = useState('');
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [uploadStepLabel, setUploadStepLabel] = useState('');
  const [uploadOverlayOpen, setUploadOverlayOpen] = useState(false);
  const [uploadOverlayStatus, setUploadOverlayStatus] = useState<'active' | 'done' | 'error'>('active');
  const [uploadOverlayError, setUploadOverlayError] = useState('');
  const lastFailedUploadRef = useRef<{ files: File[]; expected: 'image' | 'video' | 'audio' | 'logo' } | null>(null);
  const [mediaLinkDraft, setMediaLinkDraft] = useState('');
  const [submittingProduct, setSubmittingProduct] = useState(false);
  const [catalogExpanded, setCatalogExpanded] = useState(false);
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [previewZoomed, setPreviewZoomed] = useState(false);

  // Camera & Video Recorder State
  const [cameraOpen, setCameraOpen] = useState(false);
  const [recordingVideo, setRecordingVideo] = useState(false);
  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const myProducts = useMemo(() => {
    if (!firebaseUser || !myShop) return [];
    return products.filter((p) => p.shopId === myShop.id && p.ownerId === firebaseUser.uid);
  }, [products, firebaseUser, myShop]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
    setRecordingVideo(false);
  };

  useEffect(() => {
    return () => {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.onstop = null;
        recorderRef.current.stop();
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (cameraOpen && videoPreviewRef.current && streamRef.current) {
      videoPreviewRef.current.srcObject = streamRef.current;
      videoPreviewRef.current.play().catch(() => {});
    }
  }, [cameraOpen]);

  useEffect(() => {
    if (previewIndex === null) {
      setPreviewZoomed(false);
      return;
    }
    if (previewIndex >= imageUrls.length) {
      setPreviewIndex(imageUrls.length > 0 ? imageUrls.length - 1 : null);
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPreviewIndex(null);
      } else if (e.key === 'ArrowLeft' && imageUrls.length > 1) {
        setPreviewZoomed(false);
        setPreviewIndex((prev) => (prev === null ? null : (prev - 1 + imageUrls.length) % imageUrls.length));
      } else if (e.key === 'ArrowRight' && imageUrls.length > 1) {
        setPreviewZoomed(false);
        setPreviewIndex((prev) => (prev === null ? null : (prev + 1) % imageUrls.length));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [previewIndex, imageUrls.length]);

  const openCamera = async (withAudio = false): Promise<MediaStream | null> => {
    if (!navigator.mediaDevices?.getUserMedia) {
      notifyToast('La caméra n’est pas disponible dans ce navigateur.', 'error');
      return null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    try {
      const stream = await requestMediaStream({
        video: 'environment',
        audio: withAudio,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      if (videoPreviewRef.current) {
        videoPreviewRef.current.srcObject = stream;
        videoPreviewRef.current.play().catch(() => {});
      }
      return stream;
    } catch (err) {
      notifyToast(getMediaErrorMessage(err, withAudio ? 'both' : 'camera'), 'error');
      return null;
    }
  };

  const appendProductImages = (newUrls: string[]) => {
    setImageUrls((prev) => {
      const merged = [...prev, ...newUrls].slice(0, 3);
      return merged;
    });
  };

  const removePhotoAt = (idx: number) => {
    setImageUrls((prev) => prev.filter((_, i) => i !== idx));
  };

  const capturePhoto = async () => {
    if (imageUrls.length >= 3) {
      notifyToast('Maximum 3 photos par publication.', 'info');
      stopCamera();
      return;
    }
    const videoEl = videoPreviewRef.current;
    if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0 || videoEl.videoHeight === 0) {
      notifyToast('La caméra s’initialise, réessayez dans un instant.', 'info');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = videoEl.videoWidth;
    canvas.height = videoEl.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);

    setUploadingMedia(true);
    setUploadOverlayOpen(true);
    setUploadOverlayStatus('active');
    setUploadOverlayError('');
    setUploadPercent(5);
    setUploadStepLabel('Téléversement de la photo...');
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9),
      );
      if (!blob) throw new Error('Capture échouée');
      const file = new File([blob], `camera_${Date.now()}.jpg`, { type: 'image/jpeg' });
      lastFailedUploadRef.current = { files: [file], expected: 'image' };
      const uploaded = await uploadMediaFile(file, (pct) => {
        setUploadPercent(Math.max(5, Math.min(99, pct)));
      });
      if (!videoUrl) setMediaType('image');
      appendProductImages([uploaded.url]);
      lastFailedUploadRef.current = null;
      setUploadPercent(100);
      setUploadStepLabel('Photo ajoutée avec succès !');
      setUploadOverlayStatus('done');
      stopCamera();
      notifyToast(`Photo ajoutée (${Math.min(3, imageUrls.length + 1)}/3)`, 'success');
      window.setTimeout(() => setUploadOverlayOpen(false), 900);
    } catch (err) {
      const msg = getFriendlyErrorMessage(err, 'Erreur capture photo');
      setUploadOverlayStatus('error');
      setUploadOverlayError(msg);
      notifyToast(msg, 'error');
    } finally {
      setUploadingMedia(false);
    }
  };

  const startVideoRecording = async () => {
    if (!videoUnlock.unlocked) {
      notifyToast(
        `Publication vidéo verrouillée : atteignez ${videoUnlock.minLikes} « J’aime » et ${videoUnlock.minClients} clients.`,
        'info',
      );
      return;
    }
    if (!editingId && !videoCooldown.canPublish) {
      notifyToast(
        `Limite atteinte : 1 vidéo toutes les 24 h. Prochaine vidéo autorisée le ${videoCooldown.nextAllowedLabel}.`,
        'info',
      );
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      notifyToast('L’enregistrement vidéo n’est pas pris en charge sur ce navigateur.', 'error');
      return;
    }
    const hasVideoAndAudio =
      Boolean(streamRef.current?.getVideoTracks().length) &&
      Boolean(streamRef.current?.getAudioTracks().length);
    if (!hasVideoAndAudio) {
      const streamWithAudio = await openCamera(true);
      if (!streamWithAudio) {
        // Fallback to video-only if microphone permission was blocked but camera is available
        await openCamera(false);
      }
    }
    const stream = streamRef.current;
    if (!stream) return;
    chunksRef.current = [];
    const supportedMime = getSupportedVideoMimeType();
    const recorder = supportedMime
      ? new MediaRecorder(stream, { mimeType: supportedMime })
      : new MediaRecorder(stream);
    recorderRef.current = recorder;
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunksRef.current.push(ev.data);
    };
    recorder.onstop = async () => {
      if (chunksRef.current.length === 0) {
        stopCamera();
        return;
      }
      const mime = recorder.mimeType || supportedMime || 'video/webm';
      const ext = mime.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(chunksRef.current, { type: mime });
      const file = new File([blob], `video_${Date.now()}.${ext}`, { type: mime });
      setUploadingMedia(true);
      setUploadOverlayOpen(true);
      setUploadOverlayStatus('active');
      setUploadOverlayError('');
      setUploadPercent(5);
      setUploadStepLabel('Téléversement de la vidéo...');
      lastFailedUploadRef.current = { files: [file], expected: 'video' };
      try {
        const uploaded = await uploadMediaFile(file, (pct) => {
          setUploadPercent(Math.max(5, Math.min(99, pct)));
        });
        setMediaType('video');
        setVideoUrl(uploaded.url);
        lastFailedUploadRef.current = null;
        setUploadPercent(100);
        setUploadStepLabel('Vidéo importée et prête à publier !');
        setUploadOverlayStatus('done');
        notifyToast('Vidéo enregistrée et prête à publier', 'success');
        window.setTimeout(() => setUploadOverlayOpen(false), 900);
      } catch (err) {
        const msg = getFriendlyErrorMessage(err, 'Erreur vidéo');
        setUploadOverlayStatus('error');
        setUploadOverlayError(msg);
        notifyToast(msg, 'error');
      } finally {
        setUploadingMedia(false);
        stopCamera();
      }
    };
    try {
      recorder.start();
      setRecordingVideo(true);
    } catch {
      notifyToast('Impossible de démarrer l’enregistrement vidéo.', 'error');
      stopCamera();
    }
  };

  const stopVideoRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const runMediaUpload = async (files: File[], expected: 'image' | 'video' | 'audio' | 'logo') => {
    setUploadingMedia(true);
    setUploadOverlayOpen(true);
    setUploadOverlayStatus('active');
    setUploadOverlayError('');
    setUploadPercent(2);
    setUploadStepLabel(
      expected === 'video'
        ? 'Téléversement de la vidéo...'
        : expected === 'audio'
          ? 'Téléversement de l’audio...'
          : expected === 'logo'
            ? 'Téléversement du logo...'
            : `Téléversement de ${files.length > 1 ? `${files.length} photos` : 'la photo'}...`,
    );
    lastFailedUploadRef.current = { files, expected };
    try {
      if (expected === 'logo') {
        const uploaded = await uploadMediaFile(files[0], (pct) => {
          setUploadPercent(Math.max(2, Math.min(99, pct)));
        });
        setLogoFailed(false);
        setShopLogoUrl(uploaded.url);
        setUploadPercent(100);
        setUploadStepLabel('Logo importé avec succès !');
        setUploadOverlayStatus('done');
        notifyToast('Logo importé avec succès', 'success');
      } else if (expected === 'video') {
        const uploaded = await uploadMediaFile(files[0], (pct) => {
          setUploadPercent(Math.max(2, Math.min(99, pct)));
        });
        setMediaType('video');
        setVideoUrl(uploaded.url);
        setUploadPercent(100);
        setUploadStepLabel('Vidéo importée et prête à publier !');
        setUploadOverlayStatus('done');
        notifyToast('Vidéo importée avec succès', 'success');
      } else if (expected === 'audio') {
        const uploaded = await uploadMediaFile(files[0], (pct) => {
          setUploadPercent(Math.max(2, Math.min(99, pct)));
        });
        setAudioUrl(uploaded.url);
        setUploadPercent(100);
        setUploadStepLabel('Fichier audio prêt !');
        setUploadOverlayStatus('done');
        notifyToast('Fichier audio ajouté à la publication', 'success');
      } else {
        const remaining = 3 - imageUrls.length;
        const filesToUpload = files.slice(0, remaining);
        const uploadedUrls: string[] = [];
        const total = Math.max(1, filesToUpload.length);
        for (let idx = 0; idx < filesToUpload.length; idx++) {
          const f = filesToUpload[idx];
          setUploadStepLabel(`Téléversement photo ${idx + 1}/${total}...`);
          const uploaded = await uploadMediaFile(f, (pct) => {
            const overall = ((idx + pct / 100) / total) * 100;
            setUploadPercent(Math.max(2, Math.min(99, Math.round(overall))));
          });
          if (uploaded.mediaType === 'image') {
            uploadedUrls.push(uploaded.url);
          }
        }
        if (uploadedUrls.length > 0) {
          if (!videoUrl) setMediaType('image');
          appendProductImages(uploadedUrls);
          setUploadPercent(100);
          setUploadStepLabel(`${uploadedUrls.length} photo(s) importée(s) !`);
          setUploadOverlayStatus('done');
          notifyToast(`${uploadedUrls.length} photo(s) ajoutée(s) (${Math.min(3, imageUrls.length + uploadedUrls.length)}/3)`, 'success');
        }
        if (files.length > remaining) {
          notifyToast('Limite atteinte : maximum 3 photos par publication.', 'info');
        }
      }
      lastFailedUploadRef.current = null;
      window.setTimeout(() => setUploadOverlayOpen(false), 900);
    } catch (err) {
      const msg = getFriendlyErrorMessage(err, 'Erreur import média');
      setUploadOverlayStatus('error');
      setUploadOverlayError(msg);
      notifyToast(msg, 'error');
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleGalleryUpload = async (e: React.ChangeEvent<HTMLInputElement>, expected: 'image' | 'video' | 'audio' | 'logo') => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    if (expected === 'video' && !videoUnlock.unlocked) {
      notifyToast(
        `Publication vidéo verrouillée : atteignez ${videoUnlock.minLikes} « J’aime » et ${videoUnlock.minClients} clients.`,
        'info',
      );
      return;
    }
    if (expected === 'video' && !editingId && !videoCooldown.canPublish) {
      notifyToast(
        `Limite atteinte : 1 vidéo toutes les 24 h. Prochaine vidéo autorisée le ${videoCooldown.nextAllowedLabel}.`,
        'info',
      );
      return;
    }

    if (expected === 'image' && imageUrls.length >= 3) {
      notifyToast('Maximum 3 photos par publication.', 'info');
      return;
    }

    await runMediaUpload(files, expected);
  };

  const handleAddDirectMediaLink = () => {
    const trimmed = mediaLinkDraft.trim();
    if (!trimmed) return;
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      notifyToast('Veuillez coller une URL valide commençant par https://', 'error');
      return;
    }
    if (parsed.protocol !== 'https:') {
      notifyToast('Le lien média doit commencer par https://', 'error');
      return;
    }
    if (trimmed.length > 300) {
      notifyToast('Le lien ne doit pas dépasser 300 caractères.', 'error');
      return;
    }
    const lowerPath = parsed.pathname.toLowerCase();
    const isVideoLink = /\.(mp4|webm|mov|m4v|ogv|3gp)$/.test(lowerPath);
    const isAudioLink = /\.(mp3|m4a|ogg|oga|wav|aac|opus)$/.test(lowerPath);
    if (isAudioLink) {
      setAudioUrl(trimmed);
      setMediaLinkDraft('');
      setShowLinkInput(false);
      notifyToast('Lien audio ajouté à la publication', 'success');
      return;
    }
    if (isVideoLink) {
      if (!videoUnlock.unlocked) {
        notifyToast(
          `Publication vidéo verrouillée : atteignez ${videoUnlock.minLikes} « J’aime » et ${videoUnlock.minClients} clients.`,
          'info',
        );
        return;
      }
      if (!editingId && !videoCooldown.canPublish) {
        notifyToast(
          `Limite atteinte : 1 vidéo toutes les 24 h. Prochaine vidéo autorisée le ${videoCooldown.nextAllowedLabel}.`,
          'info',
        );
        return;
      }
      setMediaType('video');
      setVideoUrl(trimmed);
      setMediaLinkDraft('');
      setShowLinkInput(false);
      notifyToast('Lien vidéo ajouté à la publication', 'success');
      return;
    }
    if (imageUrls.length >= 3) {
      notifyToast('Maximum 3 photos par publication.', 'info');
      return;
    }
    if (!videoUrl) setMediaType('image');
    appendProductImages([trimmed]);
    setMediaLinkDraft('');
    setShowLinkInput(false);
    notifyToast(`Photo ajoutée (${Math.min(3, imageUrls.length + 1)}/3)`, 'success');
  };

  const handleCreateShop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      setIsAuthModalOpen(true);
      return;
    }
    if (!canPublish) {
      notifyToast('La création de boutique est réservée aux comptes Commerçant.', 'error');
      return;
    }
    if (isSubscriptionBlocked) {
      notifyToast('Votre essai ou abonnement est expiré. Activez votre abonnement pour créer votre boutique.', 'error');
      openSubscriptionTab();
      return;
    }
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de créer votre boutique.', 'info');
      return;
    }
    if (isSubscriptionUnavailable) {
      notifyToast(
        merchantSubscriptionError ||
          'Votre essai gratuit de 7 jours n’a pas encore pu être initialisé par le serveur. Vérifiez les autorisations serveur Firestore ou réessayez.',
        'error',
      );
      return;
    }
    const cleanName = clampStr(shopName, 80);
    if (cleanName.length < 2) {
      notifyToast('Le nom de la boutique doit comporter au moins 2 caractères.', 'error');
      return;
    }
    const cleanCity = clampStr(shopCommune || shopDepartment || shopCity || shopRegion, 80) || 'Dakar';
    const coords = getCoordsForLocation({ region: shopRegion, commune: shopCommune, city: cleanCity });
    const phoneHash = await hashPhoneSha256(shopPhone).catch(() => '');
    setCreatingShop(true);
    const shopId = sanitizeId(`shop_${firebaseUser.uid.slice(0, 12)}_${Date.now().toString(36)}`);
    try {
      await setDoc(doc(db, 'shops', shopId), {
        id: shopId,
        ownerId: firebaseUser.uid,
        name: cleanName,
        description: clampStr(shopDesc, 600),
        logoUrl: clampStr(resolveMediaUrl(shopLogoUrl, DEFAULT_SHOP_PLACEHOLDER), 300),
        category: shopCategory,
        phone: clampStr(shopPhone, 30),
        ...(phoneHash ? { phoneHash } : {}),
        email: clampStr(shopEmail || firebaseUser.email || '', 120),
        city: cleanCity,
        region: clampStr(shopRegion, 80),
        department: clampStr(shopDepartment, 80),
        commune: clampStr(shopCommune, 80),
        quartier: clampStr(shopQuartier, 100),
        ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
        isVerified: false,
        isActive: true,
        isOpen: true,
        followersCount: 0,
        rating: 5,
        totalSalesCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      notifyToast('Votre boutique indépendante est créée !', 'success');
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err || '');
      const isPermDenied = rawMsg.includes('permission-denied') || rawMsg.includes('Missing or insufficient permissions');
      if (isPermDenied && userProfile?.role === 'merchant' && !isAdmin && !freeLaunchMode) {
        notifyToast(
          'Création refusée par Firestore : votre abonnement ou essai gratuit de 7 jours n’est pas actif sur le serveur (merchantSubscriptions).',
          'error',
        );
      } else {
        notifyToast(getFriendlyErrorMessage(err, 'Impossible de créer la boutique.'), 'error');
      }
      logFirestoreError(err, OperationType.CREATE, `shops/${shopId}`);
    } finally {
      setCreatingShop(false);
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setDescription('');
    setPrice('');
    setStock('10');
    setMediaType('image');
    setImageUrls([]);
    setVideoUrl('');
    setAudioUrl('');
    setMediaLinkDraft('');
    setShowLinkInput(false);
  };

  const handlePublishProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !myShop || !canPublish) {
      notifyToast('La publication de produits est réservée aux comptes Commerçant.', 'error');
      return;
    }
    if (isSubscriptionBlocked) {
      notifyToast('Votre essai ou abonnement est expiré. Renouvelez pour publier ou modifier vos produits.', 'error');
      openSubscriptionTab();
      return;
    }
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de publier un produit.', 'info');
      return;
    }

    const cleanTitle = clampStr(title, 120);
    const numPrice = Number(price);
    const parsedStock = Number(stock);
    if (!Number.isFinite(parsedStock) || parsedStock < 0) {
      notifyToast('Veuillez indiquer une quantité en stock valide (0 ou plus).', 'error');
      return;
    }
    const numStock = Math.max(0, Math.min(100000, Math.floor(parsedStock)));
    if (cleanTitle.length < 2 || !Number.isFinite(numPrice) || numPrice <= 0 || numPrice > 50000000) {
      notifyToast('Renseignez un titre (2+ caractères) et un prix valide (max 50 000 000 FCFA).', 'error');
      return;
    }

    const cleanVideoUrl = mediaType === 'video' ? clampStr(videoUrl, 300) : '';
    const cleanAudioUrl = clampStr(audioUrl, 300);
    const finalMediaType: 'image' | 'video' = cleanVideoUrl ? 'video' : 'image';
    const rawRealImages = imageUrls.filter((u) => u && !isDefaultProductPlaceholder(u));
    const cleanImages = (
      finalMediaType === 'video'
        ? rawRealImages
        : rawRealImages.length > 0
          ? rawRealImages
          : [DEFAULT_PRODUCT_PLACEHOLDER]
    )
      .slice(0, 3)
      .map((u) => clampStr(resolveMediaUrl(u, finalMediaType === 'video' ? '' : DEFAULT_PRODUCT_PLACEHOLDER), 300))
      .filter(Boolean);
    const finalImage = cleanImages[0] || '';
    const safeShopName = clampStr(myShop.name || 'Boutique', 80) || 'Boutique';

    const existingProd = editingId ? products.find((p) => p.id === editingId) : null;
    const isUnchangedExistingVideo = Boolean(existingProd && existingProd.videoUrl === cleanVideoUrl);

    if (finalMediaType === 'video' && !isUnchangedExistingVideo) {
      if (!videoUnlock.unlocked) {
        notifyToast(
          `Publication vidéo verrouillée : atteignez ${videoUnlock.minLikes} « J’aime » et ${videoUnlock.minClients} clients.`,
          'error',
        );
        return;
      }
      if (!videoCooldown.canPublish) {
        notifyToast(
          `Limite atteinte : 1 vidéo par compte toutes les 24 h. Prochaine publication autorisée le ${videoCooldown.nextAllowedLabel}.`,
          'error',
        );
        return;
      }
    }

    const shopLocCity = clampStr(myShop.commune || myShop.city || userProfile?.city || 'Dakar', 80);
    const shopLocRegion = clampStr(myShop.region || inferRegionFromCity(shopLocCity) || userProfile?.region || 'Dakar', 80);
    const shopLocCoords =
      typeof myShop.lat === 'number' && typeof myShop.lng === 'number'
        ? { lat: myShop.lat, lng: myShop.lng }
        : getCoordsForLocation({ region: shopLocRegion, commune: myShop.commune, city: shopLocCity });

    setSubmittingProduct(true);
    setUploadOverlayOpen(true);
    setUploadOverlayStatus('active');
    setUploadOverlayError('');
    setUploadPercent(35);
    setUploadStepLabel(editingId ? 'Mise à jour de la publication...' : 'Préparation et vérification des médias...');
    try {
      // Server-side 24h video publish gate check before writing
      if (finalMediaType === 'video' && !isUnchangedExistingVideo && !isAdmin && hasApiBackend()) {
        try {
          const token = await firebaseUser.getIdToken();
          const gateResp = await fetch(getApiUrl('/api/publish/video-gate'), {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
          });
          if (gateResp.status === 429) {
            const gateData = (await gateResp.json().catch(() => ({}))) as {
              error?: string;
              nextAllowedAtMs?: number;
            };
            if (typeof gateData.nextAllowedAtMs === 'number' && Number.isFinite(gateData.nextAllowedAtMs)) {
              setServerLastVideoMs(gateData.nextAllowedAtMs - 24 * 60 * 60 * 1000);
            }
            const nextLabel = gateData.nextAllowedAtMs
              ? formatNextVideoAllowedTime(gateData.nextAllowedAtMs)
              : videoCooldown.nextAllowedLabel;
            const msg =
              gateData.error ||
              `Limite atteinte : 1 vidéo toutes les 24 h${nextLabel ? ` (prochaine autorisée le ${nextLabel})` : ''}.`;
            setUploadOverlayStatus('error');
            setUploadOverlayError(msg);
            notifyToast(msg, 'error');
            return;
          }
        } catch {
          // Graceful fallback: Firestore rules still enforce 24h limit atomically below
        }
      }

      setUploadPercent(70);
      setUploadStepLabel('Enregistrement dans la base CHOP-CONNECT...');
      if (editingId) {
        const updatePayload = {
          title: cleanTitle,
          description: clampStr(description, 1200),
          price: numPrice,
          stock: numStock,
          category,
          mediaType: finalMediaType,
          imageUrl: finalImage,
          imageUrls: cleanImages,
          videoUrl: cleanVideoUrl,
          audioUrl: cleanAudioUrl,
          city: shopLocCity,
          region: shopLocRegion,
          department: clampStr(myShop.department || '', 80),
          commune: clampStr(myShop.commune || '', 80),
          quartier: clampStr(myShop.quartier || '', 100),
          ...(shopLocCoords ? { lat: shopLocCoords.lat, lng: shopLocCoords.lng } : {}),
          status: numStock > 0 ? 'active' : 'out_of_stock',
          shopName: safeShopName,
          updatedAt: serverTimestamp(),
        };
        if (finalMediaType === 'video' && !isUnchangedExistingVideo && !isAdmin) {
          const batch = writeBatch(db);
          batch.update(doc(db, 'products', editingId), updatePayload);
          batch.update(doc(db, 'users', firebaseUser.uid), {
            lastVideoPublishedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await batch.commit();
          setServerLastVideoMs(Date.now());
        } else {
          await updateDoc(doc(db, 'products', editingId), updatePayload);
        }
        setUploadPercent(100);
        setUploadStepLabel('Produit mis à jour avec succès !');
        setUploadOverlayStatus('done');
        notifyToast('Produit mis à jour', 'success');
      } else {
        const prodId = sanitizeId(`prod_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
        const createPayload = {
          id: prodId,
          shopId: myShop.id,
          ownerId: firebaseUser.uid,
          shopName: safeShopName,
          shopVerified: myShop.isVerified,
          title: cleanTitle,
          description: clampStr(description, 1200),
          price: numPrice,
          stock: numStock,
          soldCount: 0,
          category,
          mediaType: finalMediaType,
          imageUrl: finalImage,
          imageUrls: cleanImages,
          videoUrl: cleanVideoUrl,
          audioUrl: cleanAudioUrl,
          city: shopLocCity,
          region: shopLocRegion,
          department: clampStr(myShop.department || '', 80),
          commune: clampStr(myShop.commune || '', 80),
          quartier: clampStr(myShop.quartier || '', 100),
          ...(shopLocCoords ? { lat: shopLocCoords.lat, lng: shopLocCoords.lng } : {}),
          likesCount: 0,
          commentsCount: 0,
          sharesCount: 0,
          status: numStock > 0 ? 'active' : 'out_of_stock',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (finalMediaType === 'video' && !isAdmin) {
          // Atomic batch guarantees users/{uid}.lastVideoPublishedAt is checked by Firestore rules
          const batch = writeBatch(db);
          batch.set(doc(db, 'products', prodId), createPayload);
          batch.update(doc(db, 'users', firebaseUser.uid), {
            lastVideoPublishedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await batch.commit();
          setServerLastVideoMs(Date.now());
        } else {
          await setDoc(doc(db, 'products', prodId), createPayload);
        }
        setUploadPercent(100);
        setUploadStepLabel('Publication terminée et visible sur CHOP-CONNECT !');
        setUploadOverlayStatus('done');
        notifyToast('Produit publié dans le fil CHOP-CONNECT !', 'success');
      }
      resetForm();
      window.setTimeout(() => setUploadOverlayOpen(false), 1200);
    } catch (err) {
      const msg = getFriendlyErrorMessage(err, 'Impossible d’enregistrer le produit.');
      setUploadOverlayStatus('error');
      setUploadOverlayError(msg);
      notifyToast(msg, 'error');
      logFirestoreError(err, OperationType.WRITE, 'products');
    } finally {
      setSubmittingProduct(false);
    }
  };

  const handleEdit = (p: Product) => {
    setEditingId(p.id);
    setTitle(p.title);
    setDescription(p.description);
    setPrice(String(p.price));
    setStock(String(p.stock));
    setCategory(p.category);
    setMediaType(p.mediaType);
    const editImages =
      p.imageUrls && p.imageUrls.length > 0
        ? p.imageUrls.slice(0, 3)
        : p.imageUrl
          ? [p.imageUrl]
          : [];
    setImageUrls(
      p.mediaType === 'video'
        ? editImages.filter((u) => u && !isDefaultProductPlaceholder(u))
        : editImages,
    );
    setVideoUrl(p.videoUrl || '');
    setAudioUrl(p.audioUrl || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteProduct = async (productId: string) => {
    if (!canPublish) {
      notifyToast('Action réservée aux comptes Commerçant.', 'error');
      return;
    }
    if (!firebaseUser?.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de supprimer un produit.', 'info');
      return;
    }
    try {
      await deleteDoc(doc(db, 'products', productId));
      notifyToast('Produit supprimé', 'info');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de supprimer le produit.'), 'error');
      logFirestoreError(err, OperationType.DELETE, `products/${productId}`);
    }
  };

  if (!firebaseUser) {
    return (
      <div className="max-w-xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-4">
        <Store className="w-10 h-10 text-emerald-600 mx-auto" />
        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          Ouvrez votre boutique commerçant
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Connectez-vous pour créer votre boutique indépendante, prendre vos produits en photo/vidéo et recevoir des commandes.
        </p>
        <button
          type="button"
          onClick={() => setIsAuthModalOpen(true)}
          className="px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
        >
          Se connecter / S’inscrire
        </button>
      </div>
    );
  }

  if (!canPublish) {
    return (
      <div className="max-w-xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-4">
        <Store className="w-10 h-10 text-slate-400 mx-auto" />
        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          {userProfile?.accountStatus === 'deactivated'
            ? 'Compte temporairement désactivé'
            : 'Vérifiez votre e-mail pour publier'}
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          {userProfile?.accountStatus === 'deactivated'
            ? 'Réactivez votre compte depuis votre profil pour créer votre boutique ou publier des produits.'
            : 'Un seul compte CHOP-CONNECT permet d’acheter et de vendre. Confirmez votre adresse e-mail pour débloquer la publication.'}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => setActiveTab('accueil')}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
          >
            Retour à l’accueil
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('profil')}
            className="px-5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Voir mon profil
          </button>
        </div>
      </div>
    );
  }

  if (isSubscriptionBlocked && merchantSubscription?.access) {
    const isTrialExpired = merchantSubscription.access.state === 'trial_expired';
    const isSuspended = merchantSubscription.access.state === 'suspended';
    const priceXof = merchantSubscription.priceXof || 5000;
    return (
      <div className="max-w-xl mx-auto bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 rounded-2xl p-8 text-center space-y-4">
        <CreditCard className="w-10 h-10 text-amber-600 mx-auto" />
        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          {isTrialExpired
            ? 'Votre période d’essai gratuite est terminée'
            : isSuspended
              ? 'Votre abonnement commerçant est suspendu'
              : 'Votre abonnement mensuel a expiré'}
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Pour continuer à créer votre boutique, publier des produits ou modifier vos prix et stocks, activez votre abonnement mensuel ({formatXOF(priceXof)} / 30 jours).
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
          <button
            type="button"
            onClick={openSubscriptionTab}
            className="px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold"
          >
            Activer mon abonnement — {formatXOF(priceXof)}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('profil')}
            className="px-5 py-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Voir mon profil
          </button>
        </div>
      </div>
    );
  }

  if (isServicesAccount && !myShop) {
    return (
      <div className="max-w-xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-4">
        <Store className="w-10 h-10 text-emerald-600 mx-auto" />
        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          Compte configuré en catégorie Services
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Pour garantir la séparation des profils sur CHOP-CONNECT, un compte « SERVICES » ne peut pas ouvrir de boutique ni publier de produits de la catégorie « COMMERCE ». Gérez votre annonce depuis l’espace Services (SVC).
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => setActiveTab('profil')}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
          >
            Accéder à mon profil
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('accueil')}
            className="px-5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Retour à l’accueil
          </button>
        </div>
      </div>
    );
  }

  if (!myShop) {
    return (
      <div className="max-w-2xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Créer votre boutique indépendante
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Votre boutique possède son propre catalogue, ses vidéos, ses commandes et ses statistiques isolées.
          </p>
        </div>

        {isSubscriptionUnavailable && merchantSubscriptionLoading && (
          <div className="rounded-xl border border-sky-200 dark:border-sky-900 bg-sky-50 dark:bg-sky-950/30 p-3.5 text-xs text-sky-900 dark:text-sky-200 flex items-center gap-2.5">
            <RefreshCw className="w-4 h-4 shrink-0 animate-spin" />
            <span>Initialisation et vérification de votre essai gratuit de 7 jours...</span>
          </div>
        )}

        {isSubscriptionUnavailable && !merchantSubscriptionLoading && (
          <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 text-xs text-amber-900 dark:text-amber-200 space-y-2.5">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">Vérification de votre essai gratuit (7 jours) impossible</p>
                <p className="leading-relaxed">
                  {merchantSubscriptionError ||
                    'Cliquez sur « Réessayer la vérification » pour activer votre essai gratuit de 7 jours dans Firestore.'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 pl-6">
              <button
                type="button"
                disabled={merchantSubscriptionLoading}
                onClick={() => void refreshMerchantSubscription()}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${merchantSubscriptionLoading ? 'animate-spin' : ''}`} />
                Réessayer la vérification
              </button>
              <button
                type="button"
                onClick={openSubscriptionTab}
                className="px-3 py-1.5 rounded-lg border border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-100 font-semibold hover:bg-amber-100 dark:hover:bg-amber-900/40"
              >
                Voir « Mon abonnement »
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleCreateShop} className="space-y-4">
          <div className="flex items-center gap-4">
            <img
              src={logoFailed ? DEFAULT_SHOP_PLACEHOLDER : resolveMediaUrl(shopLogoUrl, DEFAULT_SHOP_PLACEHOLDER)}
              alt="Logo boutique"
              referrerPolicy="no-referrer"
              onError={() => setLogoFailed(true)}
              className="w-16 h-16 rounded-2xl object-cover border border-slate-200 dark:border-slate-700"
            />
            <label className="cursor-pointer px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800">
              {uploadingMedia ? 'Envoi...' : 'Importer un logo'}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleGalleryUpload(e, 'logo')}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Nom de la boutique
              </label>
              <input
                type="text"
                required
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                placeholder="Ex : Dakar Élégance"
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Catégorie principale
              </label>
              <select
                value={shopCategory}
                onChange={(e) => setShopCategory(e.target.value as ProductCategory)}
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                {PRODUCT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-3">
            <p className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              Localisation de la boutique (Région → Département → Commune → Quartier)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={shopRegion}
                onChange={(e) => {
                  const r = e.target.value;
                  setShopRegion(r);
                  setShopDepartment('');
                  setShopCommune('');
                  setShopQuartier('');
                  setShopCity(r);
                }}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                {REGION_NAMES.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
              <select
                value={shopDepartment}
                onChange={(e) => {
                  setShopDepartment(e.target.value);
                  setShopCommune('');
                  setShopQuartier('');
                }}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="">Département...</option>
                {getDepartments(shopRegion).map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
              <select
                value={shopCommune}
                onChange={(e) => {
                  const c = e.target.value;
                  setShopCommune(c);
                  setShopQuartier('');
                  if (c) setShopCity(c);
                }}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="">Commune...</option>
                {getCommunes(shopRegion, shopDepartment).map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              {getQuartiers(shopRegion, shopDepartment, shopCommune).length > 0 ? (
                <select
                  value={shopQuartier}
                  onChange={(e) => setShopQuartier(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="">Quartier...</option>
                  {getQuartiers(shopRegion, shopDepartment, shopCommune).map((q) => (
                    <option key={q} value={q}>{q}</option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={shopQuartier}
                  onChange={(e) => setShopQuartier(e.target.value)}
                  placeholder="Quartier (ex : Médina, Plateau...)"
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Ville affichée
              </label>
              <input
                type="text"
                required
                value={shopCity}
                onChange={(e) => setShopCity(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Téléphone
              </label>
              <input
                type="tel"
                required
                value={shopPhone}
                onChange={(e) => setShopPhone(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                E-mail pro
              </label>
              <input
                type="email"
                value={shopEmail}
                onChange={(e) => setShopEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Description de la boutique
            </label>
            <textarea
              rows={3}
              value={shopDesc}
              onChange={(e) => setShopDesc(e.target.value)}
              placeholder="Présentez vos spécialités, délais de livraison..."
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>

          <button
            type="submit"
            disabled={creatingShop}
            className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm transition-colors disabled:opacity-60"
          >
            {creatingShop ? 'Création...' : 'Lancer ma boutique maintenant'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="w-full min-w-0 max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start">
      {/* Streamlined Product & Video Publishing Form */}
      <section className="w-full min-w-0 lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 md:p-7 space-y-6 overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <PackagePlus className="w-5 h-5 text-emerald-600 shrink-0" />
              <span className="truncate">{editingId ? 'Modifier le produit' : 'Publier un produit'}</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              Boutique : <span className="font-medium text-slate-700 dark:text-slate-300">{myShop.name}</span>
            </p>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 shrink-0"
            >
              <X className="w-3.5 h-3.5" /> Annuler
            </button>
          )}
        </div>

        {/* Step 1: Media */}
        <div className="w-full min-w-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Photos ou vidéo
            </span>
            <span className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
              {imageUrls.length}/3 photos
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5 w-full min-w-0">
            <button
              type="button"
              onClick={() => openCamera(false)}
              disabled={imageUrls.length >= 3 || uploadingMedia}
              className="min-w-0 min-h-[46px] px-2.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 hover:bg-emerald-50 hover:border-emerald-300 dark:hover:bg-emerald-950/40 dark:hover:border-emerald-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
            >
              <Camera className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="truncate">Photo</span>
            </button>

            <label
              className={`min-w-0 min-h-[46px] px-2.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 hover:bg-emerald-50 hover:border-emerald-300 dark:hover:bg-emerald-950/40 dark:hover:border-emerald-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-2 transition-colors ${
                imageUrls.length >= 3 || uploadingMedia ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
              }`}
            >
              <ImagePlus className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="truncate">Galerie</span>
              <input
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => handleGalleryUpload(e, 'image')}
              />
            </label>

            {videoUnlock.unlocked && (videoCooldown.canPublish || editingId) ? (
              <label
                className={`col-span-2 sm:col-span-1 min-w-0 min-h-[46px] px-2.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 hover:bg-emerald-50 hover:border-emerald-300 dark:hover:bg-emerald-950/40 dark:hover:border-emerald-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-2 transition-colors ${
                  uploadingMedia ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
                }`}
              >
                <Video className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="truncate">Vidéo</span>
                <input
                  type="file"
                  accept="video/*"
                  className="hidden"
                  onChange={(e) => handleGalleryUpload(e, 'video')}
                />
              </label>
            ) : videoUnlock.unlocked ? (
              <button
                type="button"
                onClick={() =>
                  notifyToast(
                    `1 vidéo toutes les 24 h. Prochaine publication autorisée le ${videoCooldown.nextAllowedLabel}.`,
                    'info',
                  )
                }
                className="col-span-2 sm:col-span-1 min-w-0 min-h-[46px] px-2.5 py-2.5 rounded-xl border border-sky-200 dark:border-sky-900 bg-sky-50/70 dark:bg-sky-950/30 text-xs font-semibold text-sky-800 dark:text-sky-300 inline-flex items-center justify-center gap-1.5"
              >
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate tabular-nums">
                  {formatRemainingDuration(videoCooldown.remainingMs)}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() =>
                  notifyToast(
                    `Débloquez la vidéo avec ${videoUnlock.minLikes} « J’aime » (${videoUnlock.totalLikes}/${videoUnlock.minLikes}) et ${videoUnlock.minClients} clients (${videoUnlock.uniqueCustomers}/${videoUnlock.minClients}).`,
                    'info',
                  )
                }
                className="col-span-2 sm:col-span-1 min-w-0 min-h-[46px] px-2.5 py-2.5 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 text-xs font-semibold text-amber-800 dark:text-amber-300 inline-flex items-center justify-center gap-1.5"
              >
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Vidéo verrouillée</span>
              </button>
            )}
          </div>

          {/* Video Unlock & 24h Cooldown Status */}
          <div
            className={`rounded-xl border p-3.5 space-y-2.5 ${
              videoUnlock.unlocked && videoCooldown.canPublish
                ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/25'
                : videoUnlock.unlocked
                  ? 'border-sky-200 dark:border-sky-900 bg-sky-50/60 dark:bg-sky-950/25'
                  : 'border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                {videoUnlock.unlocked && videoCooldown.canPublish ? (
                  <Unlock className="w-3.5 h-3.5 text-emerald-600" />
                ) : videoUnlock.unlocked ? (
                  <Clock className="w-3.5 h-3.5 text-sky-600" />
                ) : (
                  <Lock className="w-3.5 h-3.5 text-amber-600" />
                )}
                {videoUnlock.unlocked
                  ? videoCooldown.canPublish
                    ? 'Publication vidéo : Disponible (1 / 24 h)'
                    : 'Publication vidéo en attente (1 / 24 h)'
                  : 'Publication vidéo : Verrouillée'}
              </span>
              {!videoUnlock.unlocked && (
                <span className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                  2 conditions requises
                </span>
              )}
            </div>

            {videoUnlock.unlocked && !videoCooldown.canPublish && (
              <div className="flex items-center gap-3.5 pt-1">
                <WaveProgressRing
                  percent={videoCooldown.elapsedPct}
                  size={68}
                  tone="sky"
                />
                <div className="min-w-0 space-y-1 text-xs">
                  <p className="font-bold text-slate-900 dark:text-slate-100">
                    Prochaine vidéo autorisée le{' '}
                    <span className="tabular-nums text-sky-700 dark:text-sky-300">
                      {videoCooldown.nextAllowedLabel}
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Temps restant :{' '}
                    <span className="font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                      {formatRemainingDuration(videoCooldown.remainingMs)}
                    </span>{' '}
                    · Limite appliquée côté serveur.
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Clients obtenus</span>
                  <span className="font-mono-num font-bold text-slate-900 dark:text-slate-100">
                    {videoUnlock.uniqueCustomers} / {videoUnlock.minClients}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-white/80 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                    style={{ width: `${videoUnlock.clientsPct}%` }}
                  />
                </div>
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Mentions « J’aime »</span>
                  <span className="font-mono-num font-bold text-slate-900 dark:text-slate-100">
                    {videoUnlock.totalLikes} / {videoUnlock.minLikes}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-white/80 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                    style={{ width: `${videoUnlock.likesPct}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span>
              {videoUnlock.unlocked ? 'JPG, PNG, WebP ou vidéo MP4/WebM' : 'Photos JPG, PNG, WebP'}
            </span>
            <button
              type="button"
              onClick={() => setShowLinkInput((prev) => !prev)}
              className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
            >
              <Link2 className="w-3.5 h-3.5" />
              {showLinkInput ? 'Masquer le lien' : 'Ajouter un lien HTTPS'}
            </button>
          </div>

          {uploadingMedia && (
            <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400 pt-0.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Ajout du média en cours...</span>
            </div>
          )}

          {showLinkInput && (
            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <input
                type="url"
                value={mediaLinkDraft}
                onChange={(e) => setMediaLinkDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddDirectMediaLink();
                  }
                }}
                placeholder="https://exemple.com/photo.jpg ou vidéo.mp4"
                className="flex-1 px-3.5 py-2.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={handleAddDirectMediaLink}
                disabled={!mediaLinkDraft.trim()}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 disabled:opacity-40 shrink-0 whitespace-nowrap"
              >
                Ajouter
              </button>
            </div>
          )}

          {cameraOpen && (
            <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-black space-y-2 p-2">
              <video ref={videoPreviewRef} autoPlay muted playsInline className="w-full max-h-72 object-cover rounded-xl" />
              <div className="flex flex-wrap items-center justify-center gap-2 py-1">
                <button
                  type="button"
                  onClick={capturePhoto}
                  disabled={uploadingMedia}
                  className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Camera className="w-4 h-4" />
                  Capturer
                </button>
                {videoUnlock.unlocked && (videoCooldown.canPublish || editingId) &&
                  (!recordingVideo ? (
                    <button
                      type="button"
                      onClick={startVideoRecording}
                      className="px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Video className="w-4 h-4" />
                      Filmer
                    </button>
                  ) : (
                  <button
                    type="button"
                    onClick={stopVideoRecording}
                    className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <StopCircle className="w-4 h-4" />
                    Arrêter
                  </button>
                ))}
                <button
                  type="button"
                  onClick={stopCamera}
                  className="px-3.5 py-2 rounded-xl bg-slate-800 text-white text-xs font-semibold"
                >
                  Fermer
                </button>
              </div>
            </div>
          )}

          {(imageUrls.length > 0 || videoUrl || audioUrl) && (
            <div className="space-y-2.5 pt-1">
              {videoUrl && (
                <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 aspect-[16/10]">
                  <ProductMediaCarousel
                    title={title || 'Aperçu du produit'}
                    mediaType={mediaType}
                    imageUrl={imageUrls[0] || ''}
                    imageUrls={imageUrls}
                    videoUrl={videoUrl}
                    audioUrl={audioUrl}
                  />
                </div>
              )}

              {imageUrls.length > 0 && (
                <div className="grid grid-cols-3 gap-2.5">
                  {imageUrls.map((url, idx) => (
                    <div
                      key={`${url}_${idx}`}
                      className="relative group aspect-[4/3] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-950"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewZoomed(false);
                          setPreviewIndex(idx);
                        }}
                        aria-label={`Afficher la photo ${idx + 1} en plein écran`}
                        title="Afficher en plein écran"
                        className="w-full h-full block cursor-zoom-in focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      >
                        <img
                          src={resolveMediaUrl(url, DEFAULT_PRODUCT_PLACEHOLDER)}
                          alt={`Photo ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            const target = e.currentTarget;
                            if (target.src !== DEFAULT_PRODUCT_PLACEHOLDER) {
                              target.src = DEFAULT_PRODUCT_PLACEHOLDER;
                            }
                          }}
                          className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                        />
                      </button>
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute top-1.5 left-1.5 w-6 h-6 rounded-full bg-black/60 text-white flex items-center justify-center opacity-85 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                      </span>
                      {idx === 0 && (
                        <span className="pointer-events-none absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/65 text-white text-[10px] font-medium">
                          Principale
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removePhotoAt(idx);
                        }}
                        aria-label={`Retirer la photo ${idx + 1}`}
                        className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/70 hover:bg-rose-600 text-white flex items-center justify-center transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {previewIndex !== null &&
                imageUrls[previewIndex] &&
                typeof document !== 'undefined' &&
                createPortal(
                  <div
                    role="dialog"
                    aria-modal="true"
                    aria-label={`Photo ${previewIndex + 1} en plein écran`}
                    onClick={() => setPreviewIndex(null)}
                    className="fixed inset-0 z-[100] bg-black flex flex-col"
                  >
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3 bg-black/70 border-b border-white/10 text-white shrink-0"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate">
                          {title.trim() || `Photo ${previewIndex + 1}`}
                        </p>
                        <p className="text-xs text-white/70 font-mono-num">
                          Photo {previewIndex + 1} / {imageUrls.length}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setPreviewZoomed((prev) => !prev)}
                          aria-label={previewZoomed ? 'Réduire le zoom' : 'Zoomer'}
                          className="min-h-[40px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          {previewZoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
                          <span className="hidden sm:inline">{previewZoomed ? 'Vue normale' : 'Zoomer'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewIndex(null)}
                          aria-label="Fermer le plein écran"
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-white"
                        >
                          <X className="w-5 h-5" />
                        </button>
                      </div>
                    </div>

                    <div className="relative flex-1 min-h-0 flex items-center justify-center p-1 sm:p-3 overflow-auto">
                      <img
                        src={resolveMediaUrl(imageUrls[previewIndex], DEFAULT_PRODUCT_PLACEHOLDER)}
                        alt={`Photo ${previewIndex + 1}`}
                        referrerPolicy="no-referrer"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPreviewZoomed((prev) => !prev);
                        }}
                        className={`select-none transition-transform duration-200 ${
                          previewZoomed
                            ? 'max-w-none max-h-none w-[150vw] sm:w-[1300px] object-contain cursor-zoom-out'
                            : 'w-full h-full max-w-full max-h-full object-contain cursor-zoom-in'
                        }`}
                      />

                      {imageUrls.length > 1 && (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPreviewZoomed(false);
                              setPreviewIndex((prev) =>
                                prev === null ? null : (prev - 1 + imageUrls.length) % imageUrls.length,
                              );
                            }}
                            aria-label="Photo précédente"
                            className="fixed left-3 sm:left-6 top-1/2 -translate-y-1/2 z-20 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-black/65 hover:bg-black/85 text-white border border-white/15"
                          >
                            <ChevronLeft className="w-6 h-6" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPreviewZoomed(false);
                              setPreviewIndex((prev) =>
                                prev === null ? null : (prev + 1) % imageUrls.length,
                              );
                            }}
                            aria-label="Photo suivante"
                            className="fixed right-3 sm:right-6 top-1/2 -translate-y-1/2 z-20 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-black/65 hover:bg-black/85 text-white border border-white/15"
                          >
                            <ChevronRight className="w-6 h-6" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>,
                  document.body,
                )}

              {videoUrl && (
                <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                  <span>Vidéo jointe</span>
                  <button
                    type="button"
                    onClick={() => {
                      setVideoUrl('');
                      setMediaType('image');
                      if (imageUrls.length === 1 && isDefaultProductPlaceholder(imageUrls[0])) {
                        setImageUrls([]);
                      }
                    }}
                    className="text-rose-600 hover:underline font-medium inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Retirer la vidéo
                  </button>
                </div>
              )}

              {audioUrl && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 text-xs">
                  <audio src={resolveMediaUrl(audioUrl, '')} controls preload="metadata" className="h-8 w-full sm:flex-1" />
                  <button
                    type="button"
                    onClick={() => setAudioUrl('')}
                    className="text-rose-600 hover:underline font-medium inline-flex items-center gap-1 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Retirer l’audio
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <hr className="border-slate-100 dark:border-slate-800" />

        {/* Step 2: Product Details */}
        <form onSubmit={handlePublishProduct} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Nom du produit
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex : Ensemble Bazin Brodé"
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Prix (FCFA)
              </label>
              <input
                type="number"
                inputMode="numeric"
                required
                min={100}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="25000"
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 font-mono-num focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Stock
              </label>
              <input
                type="number"
                inputMode="numeric"
                required
                min={0}
                value={stock}
                onChange={(e) => setStock(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono-num focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
              />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Catégorie
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ProductCategory)}
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
              >
                {PRODUCT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Description <span className="font-normal text-slate-400">(optionnel)</span>
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Tailles, matières, livraison..."
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 resize-y"
            />
          </div>

          <button
            type="submit"
            disabled={submittingProduct || uploadingMedia}
            className="w-full h-12 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
          >
            {submittingProduct ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Check className="w-4 h-4" />
            )}
            {submittingProduct
              ? 'Enregistrement...'
              : editingId
                ? 'Enregistrer les modifications'
                : 'Publier le produit'}
          </button>
        </form>
      </section>

      {/* Merchant Catalogue */}
      <aside className="lg:col-span-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
          <button
            type="button"
            onClick={() => setCatalogExpanded((prev) => !prev)}
            aria-expanded={catalogExpanded}
            className="w-full flex items-center justify-between gap-3 text-left lg:pointer-events-none"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Store className="w-4 h-4 text-emerald-600 shrink-0" />
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  Mes produits ({myProducts.length})
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate lg:hidden">
                  {catalogExpanded ? 'Réduire la liste' : 'Modifier ou supprimer'}
                </p>
              </div>
            </div>
            <span className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 lg:hidden">
              {catalogExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </span>
          </button>

          <div className={`${catalogExpanded ? 'block' : 'hidden'} lg:block mt-3 pt-3 border-t border-slate-100 dark:border-slate-800`}>
            {myProducts.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                Aucun produit publié pour le moment.
              </p>
            ) : (
              <div className="max-h-[460px] overflow-y-auto pr-1 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-2.5">
                {myProducts.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 overflow-hidden flex flex-col"
                  >
                    <div className="relative aspect-square w-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      {Boolean(p.videoUrl) && (p.mediaType === 'video' || !p.imageUrl || isDefaultProductPlaceholder(p.imageUrl)) && (!p.imageUrl || isDefaultProductPlaceholder(p.imageUrl)) ? (
                        <>
                          <video
                            src={(() => {
                              const resolved = resolveMediaUrl(p.videoUrl, '');
                              return resolved && !resolved.includes('#') ? `${resolved}#t=0.001` : resolved;
                            })()}
                            muted
                            playsInline
                            preload="metadata"
                            aria-label={p.title}
                            className="w-full h-full object-cover bg-slate-900"
                          />
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute top-2 right-2 w-7 h-7 rounded-full bg-black/60 text-white flex items-center justify-center"
                          >
                            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                          </span>
                        </>
                      ) : (
                        <img
                          src={resolveMediaUrl(p.imageUrl, DEFAULT_PRODUCT_PLACEHOLDER)}
                          alt={p.title}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            const target = e.currentTarget;
                            if (target.src !== DEFAULT_PRODUCT_PLACEHOLDER) {
                              target.src = DEFAULT_PRODUCT_PLACEHOLDER;
                            }
                          }}
                          className="w-full h-full object-cover"
                        />
                      )}
                    </div>
                    <div className="p-2.5 flex-1 flex flex-col justify-between gap-2 min-w-0">
                      <div className="min-w-0">
                        <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {p.title}
                        </h4>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-1.5 mt-0.5 tabular-nums">
                          <span className="font-mono-num text-emerald-600 dark:text-emerald-400 font-semibold">
                            {formatXOF(p.price)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Stock {p.stock}</span>
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-1 pt-1 border-t border-slate-200/70 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => handleEdit(p)}
                          aria-label={`Modifier ${p.title}`}
                          title="Modifier"
                          className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteProduct(p.id)}
                          aria-label={`Supprimer ${p.title}`}
                          title="Supprimer"
                          className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Modern Upload & Publish Progress Modal (0-100%) */}
      {uploadOverlayOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Progression de la publication"
            className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-2xl space-y-4">
              <div className="flex items-center gap-3">
                {uploadOverlayStatus === 'done' ? (
                  <div className="w-11 h-11 rounded-2xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                ) : uploadOverlayStatus === 'error' ? (
                  <div className="w-11 h-11 rounded-2xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 flex items-center justify-center shrink-0">
                    <AlertCircle className="w-6 h-6" />
                  </div>
                ) : (
                  <div className="w-11 h-11 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 flex items-center justify-center shrink-0">
                    <Loader2 className="w-6 h-6 animate-spin" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {uploadOverlayStatus === 'done'
                      ? 'Terminé !'
                      : uploadOverlayStatus === 'error'
                        ? 'Échec du téléchargement'
                        : 'Publication en cours...'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {uploadOverlayStatus === 'error' ? uploadOverlayError : uploadStepLabel}
                  </p>
                </div>
                <span className="text-lg font-mono-num font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums shrink-0">
                  {Math.round(uploadPercent)}%
                </span>
              </div>

              <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-200 ${
                    uploadOverlayStatus === 'error' ? 'bg-rose-500' : 'bg-emerald-600'
                  }`}
                  style={{ width: `${Math.max(0, Math.min(100, uploadPercent))}%` }}
                />
              </div>

              {uploadOverlayStatus === 'error' && (
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setUploadOverlayOpen(false)}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    Fermer
                  </button>
                  {lastFailedUploadRef.current && (
                    <button
                      type="button"
                      onClick={() => {
                        const failed = lastFailedUploadRef.current;
                        if (failed) void runMediaUpload(failed.files, failed.expected);
                      }}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Réessayer
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
