import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Heart,
  MessageCircle,
  Share2,
  ShoppingBag,
  Volume2,
  VolumeX,
  Play,
  CheckCircle2,
  UserPlus,
  UserCheck,
  Store,
  ChevronUp,
  ChevronDown,
  Send,
  Trash2,
  Loader2,
} from 'lucide-react';
import {
  collection,
  doc,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { useApp } from '../context/AppContext';
import { db, logFirestoreError, OperationType } from '../firebase';
import type { Product, ProductComment, Shop } from '../types/shopconnect';
import {
  clampStr,
  DEFAULT_SHOP_PLACEHOLDER,
  formatRelativeDate,
  formatXOF,
  getFriendlyErrorMessage,
  resolveMediaUrl,
  resolveShopAvatarUrl,
  sanitizeId,
} from '../utils/format';

interface TikTokVideoFeedProps {
  open: boolean;
  products: Product[];
  onClose: () => void;
  onBuyNow: (product: Product) => void;
  onShare: (product: Product) => void;
  localCommentsMap: Record<string, ProductComment[]>;
  onAddLocalComment: (productId: string, comment: ProductComment) => void;
  onDeleteLocalComment: (productId: string, commentId: string) => void;
  hasMoreProducts?: boolean;
  onLoadMoreProducts?: () => void;
}

function VideoCommentsSheet({
  product,
  isPersisted,
  localComments,
  onAddLocalComment,
  onDeleteLocalComment,
  onClose,
}: {
  product: Product;
  isPersisted: boolean;
  localComments: ProductComment[];
  onAddLocalComment: (productId: string, comment: ProductComment) => void;
  onDeleteLocalComment: (productId: string, commentId: string) => void;
  onClose: () => void;
}) {
  const { firebaseUser, userProfile, isAdmin, setIsAuthModalOpen, notifyToast } = useApp();
  const [firestoreComments, setFirestoreComments] = useState<ProductComment[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!isPersisted) {
      setFirestoreComments([]);
      return;
    }
    const q = query(
      collection(db, 'products', product.id, 'comments'),
      orderBy('createdAt', 'desc'),
      limit(30),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setFirestoreComments(snap.docs.map((d) => ({ ...(d.data() as ProductComment), id: d.id })));
      },
      () => {},
    );
    return () => unsub();
  }, [product.id, isPersisted]);

  const displayedComments = isPersisted ? firestoreComments : localComments;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      setIsAuthModalOpen(true);
      return;
    }
    if (isPersisted && !firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de commenter.', 'info');
      return;
    }
    const text = clampStr(draft, 500);
    if (!text) return;
    setSending(true);
    const commentId = sanitizeId(`cmt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
    const authorName = clampStr(userProfile?.displayName || firebaseUser.displayName || 'Client', 80) || 'Client';
    try {
      if (isPersisted) {
        const batch = writeBatch(db);
        batch.set(doc(db, 'products', product.id, 'comments', commentId), {
          id: commentId,
          productId: product.id,
          authorId: firebaseUser.uid,
          authorName,
          text,
          createdAt: serverTimestamp(),
        });
        batch.update(doc(db, 'products', product.id), {
          commentsCount: increment(1),
          lastCommentId: commentId,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      } else {
        onAddLocalComment(product.id, {
          id: commentId,
          productId: product.id,
          authorId: firebaseUser.uid,
          authorName,
          text,
          createdAt: new Date().toISOString(),
        });
      }
      setDraft('');
      notifyToast('Commentaire publié', 'success');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de publier le commentaire.'), 'error');
      logFirestoreError(err, OperationType.WRITE, `products/${product.id}/comments`);
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (comment: ProductComment) => {
    if (!firebaseUser) return;
    if (!isPersisted) {
      onDeleteLocalComment(product.id, comment.id);
      return;
    }
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'products', product.id, 'comments', comment.id));
      if ((product.commentsCount || 0) > 0) {
        batch.update(doc(db, 'products', product.id), {
          commentsCount: increment(-1),
          lastCommentId: comment.id,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Suppression impossible'), 'error');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md max-h-[75dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold">
            Commentaires ({displayedComments.length})
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer les commentaires"
            className="min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-2.5">
          {displayedComments.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-8">
              Aucun commentaire pour le moment.
            </p>
          ) : (
            displayedComments.map((c) => {
              const canDelete = Boolean(firebaseUser && (c.authorId === firebaseUser.uid || isAdmin));
              return (
                <div key={c.id} className="rounded-xl bg-slate-50 dark:bg-slate-950 p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold truncate">{c.authorName}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11px] text-slate-400">{formatRelativeDate(c.createdAt)}</span>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => void handleDelete(c)}
                          aria-label="Supprimer"
                          className="p-1 text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300 break-words">{c.text}</p>
                </div>
              );
            })
          )}
        </div>

        <form
          onSubmit={handleSend}
          className="p-3 border-t border-slate-200 dark:border-slate-800 flex gap-2 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]"
        >
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Ajouter un commentaire..."
            className="flex-1 min-w-0 px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          />
          <button
            type="submit"
            disabled={sending || !draft.trim()}
            className="min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      </div>
    </div>
  );
}

interface VideoSlideProps {
  product: Product;
  shop: Shop;
  isActive: boolean;
  isPageVisible: boolean;
  distanceFromActive: number;
  muted: boolean;
  onToggleMute: () => void;
  isLiked: boolean;
  isFollowed: boolean;
  isPersisted: boolean;
  displayedLikesCount: number;
  displayedCommentsCount: number;
  canBuy: boolean;
  shopAvatar: string;
  onLike: () => void;
  onFollow: () => void;
  onOpenComments: () => void;
  onShare: () => void;
  onBuyNow: () => void;
  onOpenShop: () => void;
  onEnded?: () => void;
}

const VideoSlide = React.memo(function VideoSlide({
  product,
  shop,
  isActive,
  isPageVisible,
  distanceFromActive,
  muted,
  onToggleMute,
  isLiked,
  isFollowed,
  isPersisted,
  displayedLikesCount,
  displayedCommentsCount,
  canBuy,
  shopAvatar,
  onLike,
  onFollow,
  onOpenComments,
  onShare,
  onBuyNow,
  onOpenShop,
  onEnded,
}: VideoSlideProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastTapRef = useRef(0);
  const tapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [pausedByUser, setPausedByUser] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [heartBurstKey, setHeartBurstKey] = useState(0);

  const src = resolveMediaUrl(product.videoUrl || '');
  const poster = resolveMediaUrl(product.imageUrl || '');

  // Progressive loading: only attach <video> within 2 slides of the active video
  // so mobile Safari/Android never choke on dozens of simultaneous decoders.
  const shouldMountVideo = distanceFromActive <= 2;
  const preloadMode: 'auto' | 'metadata' | 'none' =
    isActive ? 'auto' : distanceFromActive === 1 ? 'metadata' : 'none';

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (isActive && isPageVisible && !pausedByUser) {
      video.muted = muted;
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // If browser blocks unmuted autoplay, fallback to muted playback
          if (!video.muted) {
            video.muted = true;
            video.play().catch(() => {});
          }
        });
      }
    } else {
      video.pause();
      if (!isActive) {
        setBuffering(false);
      }
    }
  }, [isActive, isPageVisible, pausedByUser, muted, shouldMountVideo]);

  useEffect(() => {
    if (!isActive) {
      setPausedByUser(false);
    }
  }, [isActive]);

  useEffect(() => {
    return () => {
      if (tapTimerRef.current) clearTimeout(tapTimerRef.current);
    };
  }, []);

  const togglePlayPause = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      setPausedByUser(false);
      video.muted = muted;
      video.play().catch(() => {});
    } else {
      setPausedByUser(true);
      video.pause();
    }
  }, [muted]);

  const handleVideoSurfaceClick = () => {
    const now = Date.now();
    const delta = now - lastTapRef.current;
    lastTapRef.current = now;

    if (delta > 0 && delta < 280) {
      if (tapTimerRef.current) {
        clearTimeout(tapTimerRef.current);
        tapTimerRef.current = null;
      }
      setHeartBurstKey((k) => k + 1);
      if (!isLiked) {
        onLike();
      }
      return;
    }

    tapTimerRef.current = setTimeout(() => {
      togglePlayPause();
      tapTimerRef.current = null;
    }, 220);
  };

  const handleTimeUpdate = () => {
    const video = videoRef.current;
    if (!video || !video.duration || !Number.isFinite(video.duration)) return;
    setProgressPct(Math.min(100, (video.currentTime / video.duration) * 100));
  };

  return (
    <div className="relative w-full h-[100dvh] flex items-center justify-center bg-black overflow-hidden select-none">
      {/* Fullscreen on Android/iPhone, centered vertical 9:16 stage on tablets/desktop */}
      <div className="relative w-full h-full sm:max-w-[460px] md:max-w-[480px] bg-black md:rounded-2xl overflow-hidden md:h-[calc(100dvh-1.5rem)] md:shadow-2xl">
        {shouldMountVideo ? (
          <video
            ref={videoRef}
            src={src}
            poster={poster}
            playsInline
            webkit-playsinline="true"
            loop={!onEnded}
            muted={muted}
            preload={preloadMode}
            onClick={handleVideoSurfaceClick}
            onWaiting={() => isActive && setBuffering(true)}
            onCanPlay={() => setBuffering(false)}
            onPlaying={() => setBuffering(false)}
            onTimeUpdate={handleTimeUpdate}
            onEnded={onEnded}
            className="w-full h-full object-cover cursor-pointer"
          />
        ) : (
          <img
            src={poster}
            alt={product.title}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover opacity-85"
          />
        )}

        {/* Double-tap heart burst */}
        {heartBurstKey > 0 && (
          <div
            key={heartBurstKey}
            className="pointer-events-none absolute inset-0 flex items-center justify-center z-20"
          >
            <Heart className="w-24 h-24 text-rose-500 fill-rose-500 drop-shadow-2xl animate-chop-heart-pop" />
          </div>
        )}

        {/* Subtle gradient overlays for readability */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/70 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-60 bg-gradient-to-t from-black/85 via-black/45 to-transparent" />

        {/* Buffering spinner */}
        {buffering && !pausedByUser && isActive && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-10">
            <div className="w-12 h-12 rounded-full bg-black/45 backdrop-blur-sm flex items-center justify-center">
              <Loader2 className="w-6 h-6 text-white animate-spin" />
            </div>
          </div>
        )}

        {/* Pause indicator */}
        {pausedByUser && (
          <button
            type="button"
            onClick={togglePlayPause}
            aria-label="Lire la vidéo"
            className="absolute inset-0 m-auto w-16 h-16 rounded-full bg-black/50 backdrop-blur-sm text-white flex items-center justify-center z-10"
          >
            <Play className="w-8 h-8 fill-current ml-1" />
          </button>
        )}

        {/* Mute toggle */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleMute();
          }}
          aria-label={muted ? 'Activer le son' : 'Couper le son'}
          className="absolute top-[calc(0.85rem+env(safe-area-inset-top,0px))] right-3.5 sm:right-4 min-h-[42px] min-w-[42px] rounded-full bg-black/45 backdrop-blur-sm text-white flex items-center justify-center hover:bg-black/65 transition-colors z-20"
        >
          {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
        </button>

        {/* Right vertical action rail */}
        <div className="absolute right-3 bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] sm:bottom-24 flex flex-col items-center gap-4 z-10">
          {/* Merchant avatar + follow badge */}
          <div className="relative">
            <button
              type="button"
              onClick={onOpenShop}
              aria-label={`Voir la boutique ${shop.name}`}
              className="w-12 h-12 rounded-full overflow-hidden border-2 border-white shadow-lg block bg-slate-800"
            >
              <img
                src={shopAvatar}
                alt={shop.name}
                loading="lazy"
                className="w-full h-full object-cover"
                onError={(e) => {
                  const target = e.currentTarget;
                  if (target.src !== DEFAULT_SHOP_PLACEHOLDER) target.src = DEFAULT_SHOP_PLACEHOLDER;
                }}
              />
            </button>
            <button
              type="button"
              onClick={onFollow}
              aria-label={isFollowed ? 'Se désabonner' : "S'abonner"}
              className={`absolute -bottom-2 left-1/2 -translate-x-1/2 w-6 h-6 rounded-full flex items-center justify-center shadow ${
                isFollowed ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
              }`}
            >
              {isFollowed ? <UserCheck className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
            </button>
          </div>

          <button
            type="button"
            onClick={onLike}
            aria-label="J'aime"
            className="flex flex-col items-center gap-1 text-white active:scale-90 transition-transform"
          >
            <span
              className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-sm ${
                isLiked ? 'bg-rose-600 text-white' : 'bg-black/45 text-white'
              }`}
            >
              <Heart className={`w-5 h-5 ${isLiked ? 'fill-current' : ''}`} />
            </span>
            <span className="text-[11px] font-bold tabular-nums drop-shadow">{displayedLikesCount}</span>
          </button>

          <button
            type="button"
            onClick={onOpenComments}
            aria-label="Commentaires"
            className="flex flex-col items-center gap-1 text-white active:scale-90 transition-transform"
          >
            <span className="w-11 h-11 rounded-full bg-black/45 backdrop-blur-sm flex items-center justify-center">
              <MessageCircle className="w-5 h-5" />
            </span>
            <span className="text-[11px] font-bold tabular-nums drop-shadow">{displayedCommentsCount}</span>
          </button>

          <button
            type="button"
            onClick={onShare}
            aria-label="Partager"
            className="flex flex-col items-center gap-1 text-white active:scale-90 transition-transform"
          >
            <span className="w-11 h-11 rounded-full bg-black/45 backdrop-blur-sm flex items-center justify-center">
              <Share2 className="w-5 h-5" />
            </span>
            <span className="text-[11px] font-bold drop-shadow">Partager</span>
          </button>
        </div>

        {/* Bottom-left merchant & product overlay */}
        <div className="absolute left-3.5 right-20 bottom-[calc(1.25rem+env(safe-area-inset-bottom,0px))] sm:bottom-6 z-10 text-white space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenShop}
              className="text-sm font-bold inline-flex items-center gap-1 hover:underline drop-shadow"
            >
              <span>@{shop.name}</span>
              {(shop.isVerified || product.shopVerified) && (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
            </button>
            <button
              type="button"
              onClick={onFollow}
              className={`px-2.5 py-0.5 rounded-lg text-[11px] font-bold transition-colors ${
                isFollowed
                  ? 'bg-white/20 text-white'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white'
              }`}
            >
              {isFollowed ? 'Abonné' : 'Suivre'}
            </button>
          </div>

          <div className="space-y-1">
            <h2 className="text-sm sm:text-base font-bold leading-snug line-clamp-2 drop-shadow">
              {product.title}
            </h2>
            {product.description && (
              <p className="text-xs text-white/85 line-clamp-2 drop-shadow">
                {product.description}
              </p>
            )}
            <div className="flex items-center gap-2.5 text-xs pt-0.5">
              <span className="text-base font-mono-num font-extrabold text-emerald-400 drop-shadow">
                {formatXOF(product.price)}
              </span>
              <span className="text-white/80 tabular-nums">
                {product.stock > 0 ? `${product.stock} en stock` : 'Rupture'}
              </span>
              {!isPersisted && <span className="text-[10px] text-white/60">Démo</span>}
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            {canBuy && (
              <button
                type="button"
                disabled={product.stock <= 0}
                onClick={onBuyNow}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-lg disabled:opacity-50"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>{product.stock > 0 ? 'Acheter' : 'Épuisé'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenShop}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white/20 hover:bg-white/30 backdrop-blur-sm text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Store className="w-4 h-4" />
              <span>Boutique</span>
            </button>
          </div>
        </div>

        {/* Thin bottom playback progress bar */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-white/20 z-20">
          <div
            className="h-full bg-emerald-400 transition-[width] duration-150 ease-linear"
            style={{ width: `${isActive ? progressPct : 0}%` }}
          />
        </div>
      </div>
    </div>
  );
});

export function TikTokVideoFeed({
  open,
  products,
  onClose,
  onBuyNow,
  onShare,
  localCommentsMap,
  onAddLocalComment,
  onDeleteLocalComment,
  hasMoreProducts = false,
  onLoadMoreProducts,
}: TikTokVideoFeedProps) {
  const {
    shops,
    firestoreProductIds,
    likedProductIds,
    followedShopIds,
    toggleLikeProduct,
    toggleFollowShop,
    setSelectedShopView,
    firebaseUser,
    userProfile,
    canBuy,
  } = useApp();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const ratiosRef = useRef<Map<number, number>>(new Map());
  const loadMoreRequestedRef = useRef(false);

  const [activeIndex, setActiveIndex] = useState(0);
  const [muted, setMuted] = useState(true);
  const [commentsProduct, setCommentsProduct] = useState<Product | null>(null);
  const [isPageVisible, setIsPageVisible] = useState(() =>
    typeof document === 'undefined' ? true : !document.hidden,
  );
  const [showSwipeHint, setShowSwipeHint] = useState(true);

  const videoProducts = useMemo(
    () =>
      products.filter(
        (p) =>
          p.status !== 'archived' &&
          Boolean(p.videoUrl) &&
          (p.mediaType === 'video' || Boolean(p.videoUrl?.trim())),
      ),
    [products],
  );

  // Reset state & lock body scroll cleanly when opening fullscreen video mode
  useEffect(() => {
    if (!open) return;
    setActiveIndex(0);
    setCommentsProduct(null);
    setShowSwipeHint(true);
    ratiosRef.current.clear();
    loadMoreRequestedRef.current = false;

    const prevOverflow = document.body.style.overflow;
    const prevOverscroll = document.body.style.overscrollBehavior;
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';

    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.style.overscrollBehavior = prevOverscroll;
    };
  }, [open]);

  // Auto-hide swipe hint after first swipe or 3.5 seconds
  useEffect(() => {
    if (!open || !showSwipeHint) return;
    if (activeIndex > 0) {
      setShowSwipeHint(false);
      return;
    }
    const timer = window.setTimeout(() => setShowSwipeHint(false), 3500);
    return () => window.clearTimeout(timer);
  }, [open, activeIndex, showSwipeHint]);

  // Pause automatically when switching tab/app on Android, iPhone, or desktop
  useEffect(() => {
    if (!open) return;
    const handleVisibility = () => {
      setIsPageVisible(!document.hidden);
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [open]);

  // Accurate IntersectionObserver tracking all slide ratios so fast swipes
  // reliably activate the single visible video and pause every other video.
  useEffect(() => {
    if (!open || videoProducts.length === 0) return;
    const container = containerRef.current;
    if (!container) return;

    const slides = Array.from(container.querySelectorAll<HTMLElement>('[data-video-slide]'));
    if (slides.length === 0 || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const raw = (entry.target as HTMLElement).dataset.videoSlide;
          if (raw === undefined) continue;
          const idx = Number(raw);
          if (!Number.isNaN(idx)) {
            ratiosRef.current.set(idx, entry.isIntersecting ? entry.intersectionRatio : 0);
          }
        }
        let bestIdx = -1;
        let bestRatio = 0;
        ratiosRef.current.forEach((ratio, idx) => {
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestIdx = idx;
          }
        });
        if (bestIdx >= 0 && bestRatio >= 0.55) {
          setActiveIndex((prev) => (prev === bestIdx ? prev : bestIdx));
        }
      },
      { root: container, threshold: [0, 0.25, 0.55, 0.75, 0.95] },
    );

    slides.forEach((s) => observer.observe(s));
    return () => observer.disconnect();
  }, [open, videoProducts.length]);

  // Progressively request next page of products when approaching the end of the feed
  useEffect(() => {
    if (!open || !hasMoreProducts || !onLoadMoreProducts) return;
    if (videoProducts.length === 0) return;
    if (activeIndex >= videoProducts.length - 2 && !loadMoreRequestedRef.current) {
      loadMoreRequestedRef.current = true;
      onLoadMoreProducts();
    }
  }, [open, activeIndex, videoProducts.length, hasMoreProducts, onLoadMoreProducts]);

  useEffect(() => {
    loadMoreRequestedRef.current = false;
  }, [videoProducts.length]);

  const scrollToIndex = useCallback(
    (nextIdx: number) => {
      const container = containerRef.current;
      if (!container) return;
      const clamped = Math.max(0, Math.min(videoProducts.length - 1, nextIdx));
      const slide = container.querySelector<HTMLElement>(`[data-video-slide="${clamped}"]`);
      if (slide) {
        slide.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    },
    [videoProducts.length],
  );

  // Sync active index fallback for browsers where snap settles abruptly
  const handleScrollEndFallback = useCallback(() => {
    const container = containerRef.current;
    if (!container || container.clientHeight <= 0) return;
    const estimated = Math.round(container.scrollTop / container.clientHeight);
    if (estimated >= 0 && estimated < videoProducts.length) {
      setActiveIndex((prev) => (prev === estimated ? prev : estimated));
    }
  }, [videoProducts.length]);

  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleScroll = useCallback(() => {
    if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = setTimeout(handleScrollEndFallback, 120);
  }, [handleScrollEndFallback]);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    };
  }, []);

  // Keyboard navigation on desktop/tablets with keyboard
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (commentsProduct) {
        if (e.key === 'Escape') setCommentsProduct(null);
        return;
      }
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowDown' || e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        scrollToIndex(activeIndex + 1);
      } else if (e.key === 'ArrowUp' || e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        scrollToIndex(activeIndex - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, activeIndex, commentsProduct, onClose, scrollToIndex]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Fil vidéo plein écran CHOP"
      className="fixed inset-0 z-[110] bg-black overscroll-none"
    >
      {/* Top bar: close button */}
      <div className="fixed top-[calc(0.85rem+env(safe-area-inset-top,0px))] left-3.5 sm:left-5 z-30 flex items-center gap-2 pointer-events-none">
        <button
          type="button"
          onClick={onClose}
          aria-label="Quitter le mode vidéo"
          className="pointer-events-auto min-h-[42px] px-3 rounded-full bg-black/50 backdrop-blur-sm text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-black/70 transition-colors"
        >
          <X className="w-5 h-5" />
          <span className="hidden sm:inline">Fermer</span>
        </button>
      </div>

      {/* Tablet / Desktop vertical arrow controls */}
      {videoProducts.length > 1 && (
        <div className="hidden md:flex fixed right-6 top-1/2 -translate-y-1/2 z-30 flex-col gap-3">
          <button
            type="button"
            disabled={activeIndex <= 0}
            onClick={() => scrollToIndex(activeIndex - 1)}
            aria-label="Vidéo précédente"
            className="w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-sm text-white flex items-center justify-center disabled:opacity-30 transition-colors"
          >
            <ChevronUp className="w-6 h-6" />
          </button>
          <button
            type="button"
            disabled={activeIndex >= videoProducts.length - 1}
            onClick={() => scrollToIndex(activeIndex + 1)}
            aria-label="Vidéo suivante"
            className="w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-sm text-white flex items-center justify-center disabled:opacity-30 transition-colors"
          >
            <ChevronDown className="w-6 h-6" />
          </button>
        </div>
      )}

      {videoProducts.length === 0 ? (
        <div className="w-full h-[100dvh] flex flex-col items-center justify-center text-white text-center px-6 space-y-4">
          <Play className="w-12 h-12 text-emerald-400" />
          <h2 className="text-lg font-bold">Aucune vidéo publiée pour le moment</h2>
          <p className="text-xs text-white/70 max-w-xs">
            Les vidéos des boutiques apparaîtront ici en plein écran dès leur publication.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold"
          >
            Retour aux produits
          </button>
        </div>
      ) : (
        <div
          ref={containerRef}
          onScroll={handleScroll}
          className="tiktok-scroll-container w-full h-[100dvh] overflow-y-auto no-scrollbar"
        >
          {videoProducts.map((product, idx) => {
            const matchedShop = shops.find((s) => s.id === product.shopId);
            const resolvedShop: Shop = matchedShop || {
              id: product.shopId,
              ownerId: product.ownerId,
              name: product.shopName || 'Boutique',
              description: product.description || '',
              logoUrl: product.imageUrl || DEFAULT_SHOP_PLACEHOLDER,
              category: product.category,
              phone: '',
              email: '',
              city: 'Dakar',
              isVerified: Boolean(product.shopVerified),
              isActive: true,
              followersCount: 0,
            };
            const isPersisted = firestoreProductIds.has(product.id);
            const isLiked = likedProductIds.has(product.id);
            const isFollowed = followedShopIds.has(resolvedShop.id);
            const localComments = localCommentsMap[product.id] || [];
            const displayedLikesCount = (product.likesCount || 0) + (!isPersisted && isLiked ? 1 : 0);
            const displayedCommentsCount = (product.commentsCount || 0) + (!isPersisted ? localComments.length : 0);
            const shopAvatar = resolveShopAvatarUrl(
              resolvedShop,
              firebaseUser?.uid,
              userProfile?.photoUrl || firebaseUser?.photoURL,
              product.imageUrl,
            );

            return (
              <div
                key={product.id}
                data-video-slide={idx}
                className="w-full h-[100dvh] snap-start snap-always shrink-0"
              >
                <VideoSlide
                  product={product}
                  shop={resolvedShop}
                  isActive={idx === activeIndex}
                  isPageVisible={isPageVisible && !commentsProduct}
                  distanceFromActive={Math.abs(idx - activeIndex)}
                  muted={muted}
                  onToggleMute={() => setMuted((m) => !m)}
                  isLiked={isLiked}
                  isFollowed={isFollowed}
                  isPersisted={isPersisted}
                  displayedLikesCount={displayedLikesCount}
                  displayedCommentsCount={displayedCommentsCount}
                  canBuy={canBuy}
                  shopAvatar={shopAvatar}
                  onLike={() => toggleLikeProduct(product)}
                  onFollow={() => toggleFollowShop(resolvedShop)}
                  onOpenComments={() => setCommentsProduct(product)}
                  onShare={() => onShare(product)}
                  onBuyNow={() => {
                    onClose();
                    onBuyNow(product);
                  }}
                  onOpenShop={() => {
                    onClose();
                    setSelectedShopView(resolvedShop);
                  }}
                  onEnded={
                    idx < videoProducts.length - 1
                      ? () => scrollToIndex(idx + 1)
                      : undefined
                  }
                />
              </div>
            );
          })}
        </div>
      )}

      {/* Subtle swipe-up onboarding hint on first video */}
      {showSwipeHint && videoProducts.length > 1 && activeIndex === 0 && (
        <div className="pointer-events-none fixed bottom-[calc(0.9rem+env(safe-area-inset-bottom,0px))] left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 px-3 py-1 rounded-full bg-black/55 backdrop-blur-sm text-white/95 text-[11px] font-medium animate-chop-swipe-hint">
          <ChevronUp className="w-3.5 h-3.5" />
          <span>Glissez vers le haut</span>
        </div>
      )}

      {commentsProduct && (
        <VideoCommentsSheet
          product={commentsProduct}
          isPersisted={firestoreProductIds.has(commentsProduct.id)}
          localComments={localCommentsMap[commentsProduct.id] || []}
          onAddLocalComment={onAddLocalComment}
          onDeleteLocalComment={onDeleteLocalComment}
          onClose={() => setCommentsProduct(null)}
        />
      )}
    </div>,
    document.body,
  );
}
