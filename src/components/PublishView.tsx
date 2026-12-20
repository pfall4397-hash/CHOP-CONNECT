import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ImagePlus,
  Video,
  Store,
  Trash2,
  Pencil,
  Check,
  X,
  PackagePlus,
  StopCircle,
  ChevronDown,
  ChevronUp,
  FolderOpen,
  Upload,
  Link2,
  Mic,
  CreditCard,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { useApp } from '../context/AppContext';
import { db, logFirestoreError, OperationType } from '../firebase';
import { PRODUCT_CATEGORIES } from '../types/shopconnect';
import type { Product, ProductCategory, StoredMediaFile } from '../types/shopconnect';
import {
  clampStr,
  DEFAULT_PRODUCT_PLACEHOLDER,
  DEFAULT_SHOP_PLACEHOLDER,
  formatFileSize,
  formatXOF,
  getFriendlyErrorMessage,
  hasApiBackend,
  resolveMediaUrl,
  sanitizeId,
} from '../utils/format';
import { getClientFreeCloudProviderLabel } from '../utils/freeStorage';
import { getMediaErrorMessage, getSupportedVideoMimeType, requestMediaStream } from '../utils/mediaPermissions';
import { ProductMediaCarousel } from './ProductMediaCarousel';

export function PublishView() {
  const {
    firebaseUser,
    userProfile,
    isAdmin,
    canPublish,
    myShop,
    products,
    setActiveTab,
    setIsAuthModalOpen,
    uploadMediaFile,
    storedFiles,
    deleteStoredFile,
    merchantSubscription,
    merchantSubscriptionLoading,
    merchantSubscriptionError,
    refreshMerchantSubscription,
    openSubscriptionTab,
    notifyToast,
  } = useApp();

  const isSubscriptionBlocked =
    userProfile?.role === 'merchant' &&
    !isAdmin &&
    Boolean(merchantSubscription?.access) &&
    merchantSubscription?.access?.allowed === false;

  const isSubscriptionUnavailable =
    userProfile?.role === 'merchant' &&
    !isAdmin &&
    !merchantSubscription?.access;

  // Shop Creation State
  const accountPhotoUrl = userProfile?.photoUrl || firebaseUser?.photoURL || '';
  const [shopName, setShopName] = useState('');
  const [shopCategory, setShopCategory] = useState<ProductCategory>('Mode & Wax');
  const [shopCity, setShopCity] = useState(userProfile?.city || 'Dakar');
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
  const [mediaLinkDraft, setMediaLinkDraft] = useState('');
  const [submittingProduct, setSubmittingProduct] = useState(false);
  const [catalogExpanded, setCatalogExpanded] = useState(false);
  const [storageExpanded, setStorageExpanded] = useState(false);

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
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9),
      );
      if (!blob) throw new Error('Capture échouée');
      const file = new File([blob], `camera_${Date.now()}.jpg`, { type: 'image/jpeg' });
      const uploaded = await uploadMediaFile(file);
      if (!videoUrl) setMediaType('image');
      appendProductImages([uploaded.url]);
      stopCamera();
      notifyToast(`Photo ajoutée (${Math.min(3, imageUrls.length + 1)}/3)`, 'success');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Erreur capture photo'), 'error');
    } finally {
      setUploadingMedia(false);
    }
  };

  const startVideoRecording = async () => {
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
      try {
        const uploaded = await uploadMediaFile(file);
        setMediaType('video');
        setVideoUrl(uploaded.url);
        if (imageUrls.length === 0) {
          setImageUrls([DEFAULT_PRODUCT_PLACEHOLDER]);
        }
        notifyToast('Vidéo enregistrée et prête à publier', 'success');
      } catch (err) {
        notifyToast(getFriendlyErrorMessage(err, 'Erreur vidéo'), 'error');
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

  const handleGalleryUpload = async (e: React.ChangeEvent<HTMLInputElement>, expected: 'image' | 'video' | 'audio' | 'logo') => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    if (expected === 'image' && imageUrls.length >= 3) {
      notifyToast('Maximum 3 photos par publication.', 'info');
      e.target.value = '';
      return;
    }

    setUploadingMedia(true);
    try {
      if (expected === 'logo') {
        const uploaded = await uploadMediaFile(files[0]);
        setLogoFailed(false);
        setShopLogoUrl(uploaded.url);
        notifyToast('Logo importé avec succès', 'success');
      } else if (expected === 'video') {
        const uploaded = await uploadMediaFile(files[0]);
        setMediaType('video');
        setVideoUrl(uploaded.url);
        if (imageUrls.length === 0) {
          setImageUrls([DEFAULT_PRODUCT_PLACEHOLDER]);
        }
        notifyToast('Vidéo importée avec succès', 'success');
      } else if (expected === 'audio') {
        const uploaded = await uploadMediaFile(files[0]);
        setAudioUrl(uploaded.url);
        notifyToast('Fichier audio ajouté à la publication', 'success');
      } else {
        const remaining = 3 - imageUrls.length;
        const filesToUpload = files.slice(0, remaining);
        const uploadedUrls: string[] = [];
        for (const f of filesToUpload) {
          const uploaded = await uploadMediaFile(f);
          if (uploaded.mediaType === 'image') {
            uploadedUrls.push(uploaded.url);
          }
        }
        if (uploadedUrls.length > 0) {
          if (!videoUrl) setMediaType('image');
          appendProductImages(uploadedUrls);
          notifyToast(`${uploadedUrls.length} photo(s) ajoutée(s) (${Math.min(3, imageUrls.length + uploadedUrls.length)}/3)`, 'success');
        }
        if (files.length > remaining) {
          notifyToast('Limite atteinte : maximum 3 photos par publication.', 'info');
        }
      }
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Erreur import média'), 'error');
    } finally {
      setUploadingMedia(false);
      e.target.value = '';
    }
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
      notifyToast('Lien audio ajouté à la publication', 'success');
      return;
    }
    if (isVideoLink) {
      setMediaType('video');
      setVideoUrl(trimmed);
      if (imageUrls.length === 0) {
        setImageUrls([DEFAULT_PRODUCT_PLACEHOLDER]);
      }
      setMediaLinkDraft('');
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
    const cleanCity = clampStr(shopCity, 80) || 'Dakar';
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
        email: clampStr(shopEmail || firebaseUser.email || '', 120),
        city: cleanCity,
        isVerified: false,
        isActive: true,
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
      if (isPermDenied && userProfile?.role === 'merchant' && !isAdmin) {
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

    const cleanImages = (
      imageUrls.length > 0
        ? imageUrls
        : [DEFAULT_PRODUCT_PLACEHOLDER]
    )
      .slice(0, 3)
      .map((u) => clampStr(resolveMediaUrl(u, DEFAULT_PRODUCT_PLACEHOLDER), 300));
    const finalImage = cleanImages[0];
    const safeShopName = clampStr(myShop.name || 'Boutique', 80) || 'Boutique';
    const cleanVideoUrl = mediaType === 'video' ? clampStr(videoUrl, 300) : '';
    const cleanAudioUrl = clampStr(audioUrl, 300);
    const finalMediaType: 'image' | 'video' = cleanVideoUrl ? 'video' : 'image';

    setSubmittingProduct(true);
    try {
      if (editingId) {
        await updateDoc(doc(db, 'products', editingId), {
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
          status: numStock > 0 ? 'active' : 'out_of_stock',
          shopName: safeShopName,
          updatedAt: serverTimestamp(),
        });
        notifyToast('Produit mis à jour', 'success');
      } else {
        const prodId = sanitizeId(`prod_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
        await setDoc(doc(db, 'products', prodId), {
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
          likesCount: 0,
          commentsCount: 0,
          sharesCount: 0,
          status: numStock > 0 ? 'active' : 'out_of_stock',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        notifyToast('Produit publié dans le fil SHOP CONNECT !', 'success');
      }
      resetForm();
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible d’enregistrer le produit.'), 'error');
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
    setImageUrls(
      p.imageUrls && p.imageUrls.length > 0
        ? p.imageUrls.slice(0, 3)
        : p.imageUrl
          ? [p.imageUrl]
          : [],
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
          Espace réservé aux commerçants
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Votre compte {userProfile?.role === 'courier' ? 'Livreur' : 'Client'} ne permet pas de créer une boutique ni de publier des produits. Vous pouvez découvrir le catalogue, discuter avec les vendeurs et suivre vos commandes.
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
          Pour continuer à créer votre boutique, publier des produits ou modifier vos prix et stocks, activez votre abonnement mensuel Wave Business ({formatXOF(priceXof)} / 30 jours).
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

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Ville / Quartier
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
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Product & Video Studio Form */}
      <section className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <PackagePlus className="w-5 h-5 text-emerald-600" />
              {editingId ? 'Modifier le produit' : 'Publier un produit ou une vidéo'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Boutique : {myShop.name}
            </p>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs text-slate-500 hover:text-slate-800 inline-flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" /> Annuler
            </button>
          )}
        </div>

        {/* Media Capture Controls */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Photos de la publication (jusqu’à 3 photos)</span>
            <span className="font-mono-num font-semibold">{imageUrls.length}/3</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => openCamera(false)}
              disabled={imageUrls.length >= 3}
              className="h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Camera className="w-4 h-4 text-emerald-600" />
              Prendre photo
            </button>

            <label className={`h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-2 ${imageUrls.length >= 3 ? 'opacity-50 pointer-events-none' : 'cursor-pointer'}`}>
              <ImagePlus className="w-4 h-4 text-emerald-600" />
              Galerie (max 3)
              <input
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => handleGalleryUpload(e, 'image')}
              />
            </label>

            <label className="h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-2 cursor-pointer">
              <Video className="w-4 h-4 text-emerald-600" />
              Vidéo (max 15 Mo)
              <input
                type="file"
                accept="video/*"
                className="hidden"
                onChange={(e) => handleGalleryUpload(e, 'video')}
              />
            </label>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Formats acceptés : photos JPG/PNG/WebP et vidéos MP4/WebM/MOV.
          </p>
          <div className="flex flex-col sm:flex-row gap-2 pt-1">
            <div className="relative flex-1">
              <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                placeholder="Ou coller un lien HTTPS direct (photo, vidéo ou audio)..."
                className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <button
              type="button"
              onClick={handleAddDirectMediaLink}
              disabled={!mediaLinkDraft.trim()}
              className="min-h-[36px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 shrink-0"
            >
              Ajouter le lien
            </button>
          </div>
        </div>

        {cameraOpen && (
          <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-black space-y-2 p-2">
            <video ref={videoPreviewRef} autoPlay muted playsInline className="w-full max-h-72 object-cover rounded-xl" />
            <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3 py-1">
              <button
                type="button"
                onClick={capturePhoto}
                disabled={uploadingMedia}
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Camera className="w-4 h-4" />
                Capturer photo
              </button>
              {!recordingVideo ? (
                <button
                  type="button"
                  onClick={startVideoRecording}
                  className="px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Video className="w-4 h-4" />
                  Filmer vidéo
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopVideoRecording}
                  className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <StopCircle className="w-4 h-4" />
                  Arrêter et enregistrer
                </button>
              )}
              <button
                type="button"
                onClick={stopCamera}
                className="px-3 py-2 rounded-xl bg-slate-800 text-white text-xs font-semibold"
              >
                Fermer
              </button>
            </div>
          </div>
        )}

        {(imageUrls.length > 0 || videoUrl || audioUrl) && (
          <div className="space-y-3">
            <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 aspect-[16/10]">
              <ProductMediaCarousel
                title={title || 'Aperçu du produit'}
                mediaType={mediaType}
                imageUrl={imageUrls[0] || DEFAULT_PRODUCT_PLACEHOLDER}
                imageUrls={imageUrls}
                videoUrl={videoUrl}
                audioUrl={audioUrl}
              />
            </div>

            {imageUrls.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {imageUrls.map((url, idx) => (
                  <div
                    key={`${url}_${idx}`}
                    className="relative aspect-[4/3] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-950"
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
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/65 text-white text-[10px] font-mono-num">
                      {idx === 0 ? 'Principale' : `Photo ${idx + 1}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => removePhotoAt(idx)}
                      aria-label={`Retirer la photo ${idx + 1}`}
                      className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/70 hover:bg-rose-600 text-white flex items-center justify-center"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {videoUrl && (
              <div className="flex items-center justify-between px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs">
                <span className="text-slate-600 dark:text-slate-300 font-medium">
                  Vidéo ajoutée à la publication
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setVideoUrl('');
                    setMediaType('image');
                    if (imageUrls.length === 1 && imageUrls[0] === DEFAULT_PRODUCT_PLACEHOLDER) {
                      setImageUrls([]);
                    }
                  }}
                  className="text-rose-600 hover:underline font-semibold inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Retirer la vidéo
                </button>
              </div>
            )}
            {audioUrl && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs">
                <audio src={resolveMediaUrl(audioUrl, '')} controls preload="metadata" className="h-8 w-full sm:flex-1" />
                <button
                  type="button"
                  onClick={() => setAudioUrl('')}
                  className="text-rose-600 hover:underline font-semibold inline-flex items-center gap-1 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Retirer l’audio
                </button>
              </div>
            )}
          </div>
        )}

        <form onSubmit={handlePublishProduct} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Nom du produit
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex : Ensemble Bazin Brodé Premium"
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Prix (FCFA)
              </label>
              <input
                type="number"
                required
                min={100}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="25000"
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Quantité en stock
              </label>
              <input
                type="number"
                required
                min={0}
                value={stock}
                onChange={(e) => setStock(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Catégorie
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ProductCategory)}
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                {PRODUCT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Description détaillée
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Tailles, matières, garantie, options de livraison..."
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>

          <button
            type="submit"
            disabled={submittingProduct || uploadingMedia}
            className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
          >
            <Check className="w-4 h-4" />
            {submittingProduct
              ? 'Enregistrement...'
              : editingId
                ? 'Mettre à jour le produit'
                : 'Publier sur SHOP CONNECT'}
          </button>
        </form>
      </section>

      {/* Merchant's Compact Collapsible Catalogue & File Storage */}
      <aside className="lg:col-span-4 space-y-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4">
          <button
            type="button"
            onClick={() => setCatalogExpanded((prev) => !prev)}
            aria-expanded={catalogExpanded}
            className="w-full flex items-center justify-between gap-3 text-left"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Store className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  Catalogue ({myProducts.length})
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {myShop.name} · {catalogExpanded ? 'Réduire' : 'Voir mes articles'}
                </p>
              </div>
            </div>
            <span className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
              {catalogExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </span>
          </button>

          {catalogExpanded && (
            <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              {myProducts.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-3 text-center">
                  Aucun produit publié pour le moment.
                </p>
              ) : (
                <div className="max-h-72 overflow-y-auto pr-1 divide-y divide-slate-100 dark:divide-slate-800">
                  {myProducts.map((p) => (
                    <div key={p.id} className="py-2.5 flex items-center gap-2.5">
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
                        className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {p.title}
                        </h4>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                          <span className="font-mono-num text-emerald-600 dark:text-emerald-400 font-semibold">
                            {formatXOF(p.price)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">Stock : {p.stock}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleEdit(p)}
                          aria-label="Modifier"
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteProduct(p.id)}
                          aria-label="Supprimer"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* File Storage Box */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4">
          <button
            type="button"
            onClick={() => setStorageExpanded((prev) => !prev)}
            aria-expanded={storageExpanded}
            className="w-full flex items-center justify-between gap-3 text-left"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                <FolderOpen className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  Stockage gratuit ({storedFiles.length})
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {getClientFreeCloudProviderLabel() || (hasApiBackend() ? 'Serveur local gratuit' : 'Lien HTTPS direct uniquement')} ·{' '}
                  {formatFileSize(storedFiles.reduce((s, f) => s + f.size, 0))} ·{' '}
                  {storageExpanded ? 'Réduire' : 'Gérer mes médias'}
                </p>
              </div>
            </div>
            <span className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
              {storageExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </span>
          </button>

          {storageExpanded && (
            <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              <label className="w-full h-9 px-3 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center gap-2 cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-emerald-600" />
                <span>{uploadingMedia ? 'Envoi...' : 'Importer photo ou vidéo (15 Mo)'}</span>
                <input
                  type="file"
                  accept="image/*,video/*"
                  disabled={uploadingMedia}
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setUploadingMedia(true);
                    try {
                      await uploadMediaFile(file);
                      notifyToast('Fichier enregistré dans le stockage', 'success');
                    } catch (err) {
                      notifyToast(getFriendlyErrorMessage(err, 'Erreur import fichier'), 'error');
                    } finally {
                      setUploadingMedia(false);
                      e.target.value = '';
                    }
                  }}
                />
              </label>

              {storedFiles.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-2 text-center">
                  Aucun média importé pour le moment.
                </p>
              ) : (
                <div className="max-h-64 overflow-y-auto pr-1 divide-y divide-slate-100 dark:divide-slate-800">
                  {storedFiles.map((file: StoredMediaFile) => (
                    <div key={file.name} className="py-2 flex items-center gap-2.5">
                      {file.mediaType === 'image' ? (
                        <img
                          src={resolveMediaUrl(file.url, DEFAULT_PRODUCT_PLACEHOLDER)}
                          alt={file.name}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            const target = e.currentTarget;
                            if (target.src !== DEFAULT_PRODUCT_PLACEHOLDER) {
                              target.src = DEFAULT_PRODUCT_PLACEHOLDER;
                            }
                          }}
                          className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-[10px] font-bold text-slate-600 dark:text-slate-300 shrink-0 uppercase">
                          {file.mediaType === 'video' ? 'Vidéo' : 'Audio'}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                          {file.mediaType === 'image' ? 'Photo' : file.mediaType === 'video' ? 'Vidéo' : 'Audio'}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                          {formatFileSize(file.size)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {file.mediaType !== 'voice' && (
                          <button
                            type="button"
                            onClick={() => {
                              if (file.mediaType === 'video') {
                                setMediaType('video');
                                setVideoUrl(file.url);
                                if (imageUrls.length === 0) {
                                  setImageUrls([DEFAULT_PRODUCT_PLACEHOLDER]);
                                }
                                notifyToast('Vidéo sélectionnée pour la publication', 'success');
                              } else {
                                if (imageUrls.length >= 3) {
                                  notifyToast('Maximum 3 photos par publication.', 'info');
                                  return;
                                }
                                if (!videoUrl) setMediaType('image');
                                appendProductImages([file.url]);
                                notifyToast('Photo ajoutée à la publication', 'success');
                              }
                            }}
                            className="px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold hover:bg-emerald-100 dark:hover:bg-emerald-900/60"
                          >
                            Utiliser
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            deleteStoredFile(file.name).catch((err) => {
                              notifyToast(getFriendlyErrorMessage(err, 'Erreur suppression'), 'error');
                            });
                          }}
                          aria-label="Supprimer le fichier"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
