import React, { useEffect, useMemo, useRef, useState } from 'react';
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

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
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

        <form onSubmit={handleSend} className="p-3 border-t border-slate-200 dark:border-slate-800 flex gap-2 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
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

function VideoSlide({
  product,
  shop,
  isActive,
  isNear,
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
}: {
  product: Product;
  shop: Shop;
  isActive: boolean;
  isNear: boolean;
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
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [pausedByUser, setPausedByUser] = useState(false);

  const src = resolveMediaUrl(product.videoUrl || '');
  const poster = resolveMediaUrl(product.imageUrl || '');

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (isActive && !pausedByUser) {
      video.muted = muted;
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {});
      }
    } else {
      video.pause();
    }
  }, [isActive, pausedByUser, muted]);

  useEffect(() => {
    if (!isActive) {
      setPausedByUser(false);
    }
  }, [isActive]);

  const handleTogglePlay = () => {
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
  };

  return (
    <div className="relative w-full h-[100dvh] snap-start snap-always flex items-center justify-center bg-black overflow-hidden">
      {/* Responsive portrait stage on desktop, full viewport on mobile */}
      <div className="relative w-full h-full sm:max-w-[440px] lg:max-w-[460px] bg-black sm:rounded-none md:rounded-2xl overflow-hidden md:h-[calc(100dvh-2rem)] md:shadow-2xl">
        <video
          ref={videoRef}
          src={src}
          poster={poster}
          playsInline
          loop
          muted={muted}
          preload={isActive ? 'auto' : isNear ? 'metadata' : 'none'}
          onClick={handleTogglePlay}
          className="w-full h-full object-cover cursor-pointer"
        />

        {/* Subtle gradient overlays for readability */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/70 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-black/85 via-black/45 to-transparent" />

        {/* Pause indicator */}
        {pausedByUser && (
          <button
            type="button"
            onClick={handleTogglePlay}
            aria-label="Lire la vidéo"
            className="absolute inset-0 m-auto w-16 h-16 rounded-full bg-black/50 backdrop-blur-sm text-white flex items-center justify-center"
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
          className="absolute top-[calc(0.85rem+env(safe-area-inset-top,0px))] right-14 sm:right-4 min-h-[40px] min-w-[40px] rounded-full bg-black/45 backdrop-blur-sm text-white flex items-center justify-center hover:bg-black/65 transition-colors"
        >
          {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
        </button>

        {/* Right vertical action rail */}
        <div className="absolute right-3 bottom-[calc(6.5rem+env(safe-area-inset-bottom,0px))] sm:bottom-28 flex flex-col items-center gap-4 z-10">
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
            className="flex flex-col items-center gap-1 text-white active:scale-90 transition-transform"
          >
            <span className="w-11 h-11 rounded-full bg-black/45 backdrop-blur-sm flex items-center justify-center">
              <Share2 className="w-5 h-5" />
            </span>
            <span className="text-[11px] font-bold drop-shadow">Partager</span>
          </button>
        </div>

        {/* Bottom-left merchant & product overlay */}
        <div className="absolute left-3.5 right-20 bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] sm:bottom-5 z-10 text-white space-y-2">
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
                className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-lg disabled:opacity-50"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>{product.stock > 0 ? 'Acheter' : 'Épuisé'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenShop}
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-white/20 hover:bg-white/30 backdrop-blur-sm text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Store className="w-4 h-4" />
              <span>Boutique</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function TikTokVideoFeed({
  open,
  products,
  onClose,
  onBuyNow,
  onShare,
  localCommentsMap,
  onAddLocalComment,
  onDeleteLocalComment,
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
  const [activeIndex, setActiveIndex] = useState(0);
  const [muted, setMuted] = useState(true);
  const [commentsProduct, setCommentsProduct] = useState<Product | null>(null);

  const videoProducts = useMemo(
    () => products.filter((p) => p.status !== 'archived' && p.mediaType === 'video' && Boolean(p.videoUrl)),
    [products],
  );

  useEffect(() => {
    if (!open) return;
    setActiveIndex(0);
    setCommentsProduct(null);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  useEffect(() => {
    if (!open || videoProducts.length === 0) return;
    const container = containerRef.current;
    if (!container) return;

    const slides = Array.from(container.querySelectorAll<HTMLElement>('[data-video-slide]'));
    if (slides.length === 0 || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        let bestIdx = activeIndex;
        let bestRatio = 0;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio > bestRatio) {
            bestRatio = entry.intersectionRatio;
            const raw = (entry.target as HTMLElement).dataset.videoSlide;
            if (raw !== undefined) bestIdx = Number(raw);
          }
        }
        if (bestRatio >= 0.55) {
          setActiveIndex(bestIdx);
        }
      },
      { root: container, threshold: [0.55, 0.75] },
    );

    slides.forEach((s) => observer.observe(s));
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, videoProducts.length]);

  const scrollToIndex = (nextIdx: number) => {
    const container = containerRef.current;
    if (!container) return;
    const clamped = Math.max(0, Math.min(videoProducts.length - 1, nextIdx));
    const slide = container.querySelector<HTMLElement>(`[data-video-slide="${clamped}"]`);
    if (slide) {
      slide.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (commentsProduct) {
        if (e.key === 'Escape') setCommentsProduct(null);
        return;
      }
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        scrollToIndex(activeIndex + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        scrollToIndex(activeIndex - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeIndex, commentsProduct, videoProducts.length]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Fil vidéo plein écran"
      className="fixed inset-0 z-[110] bg-black"
    >
      {/* Top close button */}
      <button
        type="button"
        onClick={onClose}
        aria-label="Quitter le mode vidéo"
        className="fixed top-[calc(0.85rem+env(safe-area-inset-top,0px))] left-3.5 sm:left-5 z-20 min-h-[42px] px-3 rounded-full bg-black/50 backdrop-blur-sm text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-black/70 transition-colors"
      >
        <X className="w-5 h-5" />
        <span className="hidden sm:inline">Fermer</span>
      </button>

      {/* Desktop vertical arrow controls */}
      {videoProducts.length > 1 && (
        <div className="hidden md:flex fixed right-6 top-1/2 -translate-y-1/2 z-20 flex-col gap-3">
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
          className="w-full h-[100dvh] overflow-y-scroll snap-y snap-mandatory scroll-smooth no-scrollbar"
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
              <div key={product.id} data-video-slide={idx}>
                <VideoSlide
                  product={product}
                  shop={resolvedShop}
                  isActive={idx === activeIndex}
                  isNear={Math.abs(idx - activeIndex) <= 1}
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
                />
              </div>
            );
          })}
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
