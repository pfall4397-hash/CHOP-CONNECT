import React, { useEffect, useMemo, useState } from 'react';
import {
  Heart,
  MessageCircle,
  MessageSquare,
  Share2,
  ShoppingBag,
  ShoppingCart,
  CheckCircle2,
  Play,
  Flag,
  Send,
  UserPlus,
  UserCheck,
  Sparkles,
  Trash2,
  ArrowRight,
  Store,
  Clock,
} from 'lucide-react';
import {
  collection,
  doc,
  documentId,
  getDocs,
  increment,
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
import { HERO_BANNER_IMAGE } from '../data/catalogSeed';
import { PRODUCT_CATEGORIES } from '../types/shopconnect';
import type { Product, ProductComment, Shop } from '../types/shopconnect';
import {
  clampStr,
  DEFAULT_SHOP_PLACEHOLDER,
  formatRelativeDate,
  formatYoutubePublishedAt,
  formatXOF,
  getFriendlyErrorMessage,
  resolveShopAvatarUrl,
  sanitizeId,
} from '../utils/format';
import { ProductMediaCarousel } from './ProductMediaCarousel';
import { TikTokVideoFeed } from './TikTokVideoFeed';

const LOCAL_COMMENTS_KEY = 'shopconnect_local_comments';

function loadLocalCommentsMap(): Record<string, ProductComment[]> {
  try {
    const raw = localStorage.getItem(LOCAL_COMMENTS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, ProductComment[]>) : {};
  } catch {
    return {};
  }
}

async function copyShareTextWithFallback(textToCopy: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(textToCopy);
      return true;
    } catch {
      // fall back to textarea copy
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = textToCopy;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

const COMMENTS_PAGE_SIZE = 10;

function CommentsPanel({
  product,
  isPersisted,
  localComments,
  onAddLocalComment,
  onDeleteLocalComment,
}: {
  product: Product;
  isPersisted: boolean;
  localComments: ProductComment[];
  onAddLocalComment: (productId: string, comment: ProductComment) => void;
  onDeleteLocalComment: (productId: string, commentId: string) => void;
}) {
  const { firebaseUser, userProfile, isAdmin, setIsAuthModalOpen, notifyToast } = useApp();
  const [firestoreComments, setFirestoreComments] = useState<ProductComment[]>([]);
  const [extraComments, setExtraComments] = useState<ProductComment[]>([]);
  const [hasMoreComments, setHasMoreComments] = useState(false);
  const [loadingMoreComments, setLoadingMoreComments] = useState(false);
  const lastCommentDocRef = React.useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const commentsFallbackRef = React.useRef(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    setExtraComments([]);
    setHasMoreComments(false);
    lastCommentDocRef.current = null;
    if (!isPersisted) {
      setFirestoreComments([]);
      return;
    }
    const indexedQ = query(
      collection(db, 'products', product.id, 'comments'),
      orderBy('createdAt', 'desc'),
      orderBy(documentId(), 'desc'),
      limit(COMMENTS_PAGE_SIZE),
    );
    const fallbackQ = query(
      collection(db, 'products', product.id, 'comments'),
      orderBy('createdAt', 'desc'),
      limit(COMMENTS_PAGE_SIZE),
    );
    let active = true;
    let unsubCurrent: (() => void) | null = null;
    unsubCurrent = onSnapshot(
      indexedQ,
      (snap) => {
        if (!active) return;
        commentsFallbackRef.current = false;
        setFirestoreComments(snap.docs.map((d) => ({ ...(d.data() as ProductComment), id: d.id })));
        lastCommentDocRef.current = snap.docs[snap.docs.length - 1] ?? null;
        setHasMoreComments(snap.docs.length === COMMENTS_PAGE_SIZE);
      },
      (err) => {
        if (!active) return;
        if ((err as { code?: string }).code === 'failed-precondition') {
          commentsFallbackRef.current = true;
          unsubCurrent = onSnapshot(
            fallbackQ,
            (snap) => {
              if (!active) return;
              setFirestoreComments(snap.docs.map((d) => ({ ...(d.data() as ProductComment), id: d.id })));
              setHasMoreComments(false);
            },
            () => {},
          );
        }
      },
    );
    return () => {
      active = false;
      unsubCurrent?.();
    };
  }, [product.id, isPersisted]);

  const loadMoreComments = async () => {
    if (!isPersisted || loadingMoreComments || !hasMoreComments || !lastCommentDocRef.current || commentsFallbackRef.current) {
      return;
    }
    setLoadingMoreComments(true);
    try {
      const snap = await getDocs(
        query(
          collection(db, 'products', product.id, 'comments'),
          orderBy('createdAt', 'desc'),
          orderBy(documentId(), 'desc'),
          startAfter(lastCommentDocRef.current),
          limit(COMMENTS_PAGE_SIZE),
        ),
      );
      const rows = snap.docs.map((d) => ({ ...(d.data() as ProductComment), id: d.id }));
      setExtraComments((prev) => {
        const map = new Map<string, ProductComment>();
        for (const c of prev) map.set(c.id, c);
        for (const c of rows) map.set(c.id, c);
        return Array.from(map.values());
      });
      if (snap.docs.length > 0) {
        lastCommentDocRef.current = snap.docs[snap.docs.length - 1];
      }
      setHasMoreComments(snap.docs.length === COMMENTS_PAGE_SIZE);
    } catch {
      setHasMoreComments(false);
    } finally {
      setLoadingMoreComments(false);
    }
  };

  const displayedComments = useMemo(() => {
    if (!isPersisted) return localComments;
    if (extraComments.length === 0) return firestoreComments;
    const map = new Map<string, ProductComment>();
    for (const c of firestoreComments) map.set(c.id, c);
    for (const c of extraComments) {
      if (!map.has(c.id)) map.set(c.id, c);
    }
    return Array.from(map.values());
  }, [isPersisted, localComments, firestoreComments, extraComments]);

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
        const prodRef = doc(db, 'products', product.id);
        const batch = writeBatch(db);
        batch.set(doc(db, 'products', product.id, 'comments', commentId), {
          id: commentId,
          productId: product.id,
          authorId: firebaseUser.uid,
          authorName,
          text,
          createdAt: serverTimestamp(),
        });
        batch.update(prodRef, {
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

  const handleDeleteComment = async (comment: ProductComment) => {
    if (!firebaseUser) return;
    if (!isPersisted) {
      onDeleteLocalComment(product.id, comment.id);
      notifyToast('Commentaire supprimé', 'info');
      return;
    }
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail pour gérer vos commentaires.', 'info');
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
      notifyToast('Commentaire supprimé', 'info');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de supprimer le commentaire.'), 'error');
      logFirestoreError(err, OperationType.DELETE, `products/${product.id}/comments/${comment.id}`);
    }
  };

  return (
    <div className="pt-3 mt-1 border-t border-slate-200 dark:border-slate-800 space-y-3">
      <form onSubmit={handleSend} className="flex gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Poser une question ou laisser un avis..."
          className="flex-1 min-w-0 px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
        />
        <button
          type="submit"
          disabled={sending || !draft.trim()}
          className="min-h-[40px] px-3.5 sm:px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-50 shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
          <span>Envoyer</span>
        </button>
      </form>
      <div className="space-y-2 max-h-48 overflow-y-auto">
        {displayedComments.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Aucun commentaire pour le moment. Soyez le premier à réagir.
          </p>
        ) : (
          <>
            {displayedComments.map((c) => {
              const canDelete = Boolean(firebaseUser && (c.authorId === firebaseUser.uid || isAdmin));
              return (
                <div key={c.id} className="text-xs bg-slate-50 dark:bg-slate-950 rounded-xl p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">{c.authorName}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-slate-400">{formatRelativeDate(c.createdAt)}</span>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDeleteComment(c)}
                          aria-label="Supprimer le commentaire"
                          className="p-1 text-slate-400 hover:text-rose-600 rounded"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300 mt-1 break-words">{c.text}</p>
                </div>
              );
            })}
            {isPersisted && hasMoreComments && (
              <button
                type="button"
                disabled={loadingMoreComments}
                onClick={loadMoreComments}
                className="w-full py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                {loadingMoreComments ? 'Chargement...' : 'Voir plus d’avis'}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function HomeFeedView() {
  const {
    products,
    hasMoreProducts,
    loadingMoreProducts,
    loadMoreProducts,
    firestoreProductIds,
    shops,
    myShop,
    likedProductIds,
    followedShopIds,
    toggleLikeProduct,
    toggleFollowShop,
    addToCart,
    setIsCartOpen,
    openChatWithMerchant,
    setSelectedShopView,
    setActiveTab,
    firebaseUser,
    userProfile,
    canPublish,
    canBuy,
    setIsAuthModalOpen,
    notifyToast,
  } = useApp();

  const [filterMode, setFilterMode] = useState<'all' | 'videos' | string>('all');
  const [videoFeedOpen, setVideoFeedOpen] = useState(false);
  const [openCommentsId, setOpenCommentsId] = useState<string | null>(null);
  const [localCommentsMap, setLocalCommentsMap] = useState<Record<string, ProductComment[]>>(loadLocalCommentsMap);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const handleAddLocalComment = (productId: string, comment: ProductComment) => {
    setLocalCommentsMap((prev) => {
      const next = {
        ...prev,
        [productId]: [comment, ...(prev[productId] || [])].slice(0, 30),
      };
      try {
        localStorage.setItem(LOCAL_COMMENTS_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota
      }
      return next;
    });
  };

  const handleDeleteLocalComment = (productId: string, commentId: string) => {
    setLocalCommentsMap((prev) => {
      const next = {
        ...prev,
        [productId]: (prev[productId] || []).filter((c) => c.id !== commentId),
      };
      try {
        localStorage.setItem(LOCAL_COMMENTS_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota
      }
      return next;
    });
  };

  const filteredProducts = useMemo(() => {
    let list = products.filter((p) => p.status !== 'archived');
    if (filterMode === 'videos') {
      list = list.filter((p) => p.mediaType === 'video');
    } else if (filterMode !== 'all') {
      list = list.filter((p) => p.category === filterMode);
    }
    return list;
  }, [products, filterMode]);

  const handleBuyNow = (product: Product) => {
    if (!canBuy) {
      notifyToast('Les achats sont réservés aux comptes Client.', 'error');
      return;
    }
    if (product.stock <= 0) {
      notifyToast('Produit en rupture de stock', 'error');
      return;
    }
    addToCart(product, 1);
    setIsCartOpen(true);
  };

  const handleShare = async (product: Product) => {
    const shareUrl = `${window.location.origin}${window.location.pathname}#product-${product.id}`;
    const shareText = `${product.title} — ${formatXOF(product.price)} chez ${product.shopName} sur SHOP CONNECT`;
    let sharedViaNative = false;

    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: product.title, text: shareText, url: shareUrl });
        sharedViaNative = true;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
      }
    }

    if (sharedViaNative) {
      notifyToast('Produit partagé !', 'success');
    } else {
      const copied = await copyShareTextWithFallback(`${shareText}\n${shareUrl}`);
      notifyToast(
        copied ? 'Lien du produit copié pour partage' : 'Lien du produit prêt à être partagé',
        copied ? 'success' : 'info',
      );
    }
  };

  const handleReportProduct = async (product: Product) => {
    if (!firebaseUser) {
      setIsAuthModalOpen(true);
      return;
    }
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de signaler un produit.', 'info');
      return;
    }
    const reportId = sanitizeId(`rep_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
    try {
      await setDoc(doc(db, 'reports', reportId), {
        id: reportId,
        reporterId: firebaseUser.uid,
        targetType: 'product',
        targetId: product.id,
        reason: clampStr(`Signalement utilisateur concernant le produit ${product.title}`, 500),
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      notifyToast('Signalement transmis à l’administration', 'success');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible d’envoyer le signalement.'), 'error');
      logFirestoreError(err, OperationType.CREATE, `reports/${reportId}`);
    }
  };

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Compact Storefront Hero Anchor */}
      <section className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900 text-white">
        <img
          src={HERO_BANNER_IMAGE}
          alt="Boutiques et créateurs du Sénégal sur SHOP CONNECT"
          className="absolute inset-0 w-full h-full object-cover opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-950/70 to-slate-950/35" />
        <div className="relative p-5 sm:p-7 flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight leading-tight">
              Le commerce sénégalais en direct
            </h1>
            <p className="text-xs sm:text-sm text-slate-200 max-w-xl">
              {shops.length} boutiques · Wave Business &amp; Paiement à la livraison
            </p>
          </div>
          {(!firebaseUser || canPublish) && (
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (!firebaseUser) {
                    setIsAuthModalOpen(true);
                  } else {
                    setActiveTab('publier');
                  }
                }}
                className="min-h-[44px] px-4 sm:px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <Store className="w-4 h-4" />
                <span>{myShop ? 'Publier un produit' : 'Ouvrir ma boutique'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Interactive Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setFilterMode('all')}
          className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
            filterMode === 'all'
              ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          Pour vous
        </button>
        <button
          type="button"
          onClick={() => setVideoFeedOpen(true)}
          className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors bg-emerald-600 hover:bg-emerald-700 text-white"
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          Vidéos
        </button>
        {PRODUCT_CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setFilterMode(cat)}
            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              filterMode === cat
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Main Responsive Feed */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-5 lg:gap-6 items-stretch">
        {filteredProducts.length === 0 ? (
          <div className="col-span-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 sm:p-10 text-center space-y-3">
            <Sparkles className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Aucune publication dans cette catégorie pour l’instant.
            </p>
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              Voir tout le fil
            </button>
          </div>
        ) : (
          filteredProducts.map((product) => {
            const matchedShop = shops.find((s) => s.id === product.shopId);
            const resolvedShop: Shop = matchedShop || {
              id: product.shopId,
              ownerId: product.ownerId,
              name: product.shopName || 'Boutique',
              description: product.description || 'Boutique indépendante sur SHOP CONNECT.',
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
            const publishedMeta = formatYoutubePublishedAt(
              product.createdAt || product.updatedAt,
              product.id,
              nowMs,
            );

            const hasVideoSlide = product.mediaType === 'video' && Boolean(product.videoUrl);
            const useImageOverlay = !hasVideoSlide;

            return (
              <article
                key={product.id}
                id={`product-${product.id}`}
                className={`relative flex flex-col h-full border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden transition-transform hover:-translate-y-0.5 ${
                  useImageOverlay
                    ? 'min-h-[430px] sm:min-h-[470px] bg-slate-950'
                    : 'bg-white dark:bg-slate-900'
                }`}
              >
                {/* Merchant Header */}
                <div
                  className={`flex items-center justify-between gap-2 px-3.5 sm:px-4 py-3 shrink-0 ${
                    useImageOverlay
                      ? 'relative z-10 bg-gradient-to-b from-black/70 via-black/35 to-transparent pointer-events-none'
                      : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedShopView(resolvedShop)}
                    className={`flex items-center gap-2.5 sm:gap-3 text-left min-w-0 group ${
                      useImageOverlay ? 'pointer-events-auto' : ''
                    }`}
                  >
                    <img
                      src={shopAvatar}
                      alt={product.shopName}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        const target = e.currentTarget;
                        if (target.src !== DEFAULT_SHOP_PLACEHOLDER) {
                          target.src = DEFAULT_SHOP_PLACEHOLDER;
                        }
                      }}
                      className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full object-cover shrink-0 ${
                        useImageOverlay
                          ? 'border border-white/40 shadow-sm'
                          : 'border border-slate-200 dark:border-slate-700'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`text-xs sm:text-sm font-bold truncate ${
                            useImageOverlay
                              ? 'text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)] group-hover:text-emerald-300'
                              : 'text-slate-900 dark:text-slate-100 group-hover:text-emerald-600'
                          }`}
                        >
                          {product.shopName}
                        </span>
                        {(resolvedShop.isVerified || product.shopVerified) && (
                          <CheckCircle2
                            className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${
                              useImageOverlay ? 'text-emerald-400 drop-shadow-sm' : 'text-emerald-600'
                            }`}
                          />
                        )}
                      </div>
                      <div
                        className={`text-[11px] sm:text-xs flex items-center gap-1.5 truncate ${
                          useImageOverlay
                            ? 'text-white/85 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <span className="truncate">{resolvedShop.city || 'Dakar'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{product.category}</span>
                      </div>
                    </div>
                  </button>

                  <div
                    className={`flex items-center gap-1 shrink-0 ${
                      useImageOverlay ? 'pointer-events-auto' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleFollowShop(resolvedShop)}
                      className={`min-h-[36px] inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap ${
                        useImageOverlay
                          ? isFollowed
                            ? 'bg-emerald-600/85 text-white border border-emerald-400/50 backdrop-blur-sm'
                            : 'bg-black/40 hover:bg-black/60 text-white border border-white/25 backdrop-blur-sm'
                          : isFollowed
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {isFollowed ? <UserCheck className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
                      {isFollowed ? 'Abonné' : "S'abonner"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReportProduct(product)}
                      title="Signaler ce produit"
                      aria-label="Signaler"
                      className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg ${
                        useImageOverlay
                          ? 'text-white/85 hover:text-rose-300 hover:bg-black/35'
                          : 'text-slate-400 hover:text-rose-600'
                      }`}
                    >
                      <Flag className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Unobstructed Media Showcase */}
                <div
                  className={
                    useImageOverlay
                      ? 'absolute inset-0 w-full h-full z-0 bg-slate-950 overflow-hidden'
                      : 'relative w-full bg-slate-100 dark:bg-slate-950 aspect-[4/3] overflow-hidden shrink-0'
                  }
                >
                  <ProductMediaCarousel
                    title={product.title}
                    mediaType={product.mediaType}
                    imageUrl={product.imageUrl}
                    imageUrls={product.imageUrls}
                    videoUrl={product.videoUrl}
                    audioUrl={product.audioUrl}
                    priceLabel={formatXOF(product.price)}
                    overlayLayout={useImageOverlay}
                    onBuyNow={canBuy && product.stock > 0 ? () => handleBuyNow(product) : undefined}
                  />
                </div>

                {/* Content & Clean Purchase Module */}
                <div
                  className={
                    useImageOverlay
                      ? 'relative z-10 mt-auto p-4 pt-20 flex flex-col justify-end gap-3 bg-gradient-to-t from-black/80 via-black/40 to-transparent pointer-events-none'
                      : 'p-4 flex-1 flex flex-col justify-between gap-3'
                  }
                >
                  <div className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <p
                        className={`text-base sm:text-lg font-mono-num font-bold ${
                          useImageOverlay
                            ? 'text-emerald-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {formatXOF(product.price)}
                      </p>
                      <span
                        className={`text-[11px] font-medium tabular-nums shrink-0 ${
                          product.stock > 0
                            ? useImageOverlay
                              ? 'text-white/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]'
                              : 'text-slate-500 dark:text-slate-400'
                            : useImageOverlay
                              ? 'text-rose-300 font-semibold drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]'
                              : 'text-rose-600 dark:text-rose-400 font-semibold'
                        }`}
                      >
                        {product.stock > 0 ? `${product.stock} en stock` : 'Rupture de stock'}
                      </span>
                    </div>
                    <h2
                      className={`text-sm sm:text-base font-bold line-clamp-2 ${
                        useImageOverlay
                          ? 'text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {product.title}
                    </h2>
                    <p
                      className={`text-xs sm:text-sm leading-relaxed line-clamp-2 ${
                        useImageOverlay
                          ? 'text-white/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {product.description}
                    </p>
                    {publishedMeta && (
                      <div
                        className={`flex items-center gap-1.5 text-[11px] pt-0.5 ${
                          useImageOverlay
                            ? 'text-white/80 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <Clock
                          className={`w-3.5 h-3.5 shrink-0 ${
                            useImageOverlay ? 'text-white/75' : 'text-slate-400 dark:text-slate-500'
                          }`}
                        />
                        <time dateTime={publishedMeta.iso} title={publishedMeta.fullTitle} className="truncate tabular-nums">
                          Publié {publishedMeta.relativeLabel} · {publishedMeta.timeLabel}
                        </time>
                      </div>
                    )}
                  </div>

                  <div
                    className={`space-y-2.5 pt-2.5 border-t ${
                      useImageOverlay
                        ? 'border-white/20 pointer-events-auto'
                        : 'border-slate-100 dark:border-slate-800/80'
                    }`}
                  >
                    {/* Minimalist Social Utility Bar */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => toggleLikeProduct(product)}
                          aria-label={isLiked ? 'Retirer le J’aime' : 'Aimer'}
                          className={`min-h-[34px] px-2.5 py-1 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold transition-colors ${
                            useImageOverlay
                              ? isLiked
                                ? 'text-rose-400 bg-rose-500/20'
                                : 'text-white/95 hover:bg-white/15 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]'
                              : isLiked
                                ? 'text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60'
                                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
                          <span className="tabular-nums">{displayedLikesCount}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setOpenCommentsId((prev) => (prev === product.id ? null : product.id))
                          }
                          aria-expanded={openCommentsId === product.id}
                          aria-label="Afficher les avis"
                          className={`min-h-[34px] px-2.5 py-1 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold transition-colors ${
                            useImageOverlay
                              ? openCommentsId === product.id
                                ? 'text-emerald-300 bg-emerald-500/25'
                                : 'text-white/95 hover:bg-white/15 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]'
                              : openCommentsId === product.id
                                ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50'
                                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <MessageCircle className="w-4 h-4" />
                          <span className="tabular-nums">{displayedCommentsCount}</span>
                          <span className="hidden sm:inline">Avis</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleShare(product)}
                        aria-label="Partager ce produit"
                        className={`min-h-[34px] px-2.5 py-1 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold transition-colors ${
                          useImageOverlay
                            ? 'text-white/95 hover:bg-white/15 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Share2 className="w-4 h-4" />
                        <span>Partager</span>
                      </button>
                    </div>

                    {/* Unified Commerce Action Row */}
                    <div className="flex items-center gap-2">
                      {canBuy && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleBuyNow(product)}
                            disabled={product.stock <= 0}
                            className={`flex-1 min-h-[42px] px-4 py-2 rounded-xl text-white text-xs sm:text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-all disabled:opacity-50 whitespace-nowrap ${
                              useImageOverlay
                                ? 'bg-emerald-500 hover:bg-emerald-400 shadow-md shadow-black/25'
                                : 'bg-emerald-600 hover:bg-emerald-700'
                            }`}
                          >
                            <ShoppingBag className="w-4 h-4 shrink-0" />
                            <span>{product.stock > 0 ? 'Acheter' : 'Épuisé'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => addToCart(product, 1)}
                            disabled={product.stock <= 0}
                            aria-label="Ajouter au panier"
                            title="Ajouter au panier"
                            className={`min-h-[42px] px-3.5 py-2 rounded-xl inline-flex items-center justify-center gap-1.5 text-xs font-semibold whitespace-nowrap disabled:opacity-50 transition-colors ${
                              useImageOverlay
                                ? 'bg-white/15 hover:bg-white/25 backdrop-blur-md border border-white/25 text-white'
                                : 'border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            <ShoppingCart className="w-4 h-4 shrink-0" />
                            <span>Panier</span>
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => openChatWithMerchant(resolvedShop, product)}
                        aria-label={`Discuter avec ${product.shopName}`}
                        title="Discuter avec le vendeur"
                        className={`min-h-[42px] rounded-xl flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors ${
                          useImageOverlay
                            ? 'bg-white/15 hover:bg-white/25 backdrop-blur-md border border-white/25 text-white'
                            : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                        } ${canBuy ? 'min-w-[42px] px-2.5 shrink-0' : 'flex-1 px-4'}`}
                      >
                        <MessageSquare className="w-4 h-4 shrink-0" />
                        {!canBuy && <span>Contacter la boutique</span>}
                      </button>
                    </div>
                  </div>

                  {openCommentsId === product.id && (
                    <div
                      className={
                        useImageOverlay
                          ? 'pointer-events-auto bg-white/95 dark:bg-slate-900/95 backdrop-blur-md rounded-xl p-3 text-slate-900 dark:text-slate-100 shadow-lg border border-white/20'
                          : ''
                      }
                    >
                      <CommentsPanel
                        product={product}
                        isPersisted={isPersisted}
                        localComments={localComments}
                        onAddLocalComment={handleAddLocalComment}
                        onDeleteLocalComment={handleDeleteLocalComment}
                      />
                    </div>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>

      {hasMoreProducts && (
        <div className="flex justify-center pt-2">
          <button
            type="button"
            disabled={loadingMoreProducts}
            onClick={() => void loadMoreProducts()}
            className="min-h-[42px] px-6 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-200 disabled:opacity-50"
          >
            {loadingMoreProducts ? 'Chargement...' : 'Charger plus de publications'}
          </button>
        </div>
      )}
      <TikTokVideoFeed
        open={videoFeedOpen}
        products={products}
        onClose={() => setVideoFeedOpen(false)}
        onBuyNow={handleBuyNow}
        onShare={handleShare}
        localCommentsMap={localCommentsMap}
        onAddLocalComment={handleAddLocalComment}
        onDeleteLocalComment={handleDeleteLocalComment}
        hasMoreProducts={hasMoreProducts}
        onLoadMoreProducts={() => void loadMoreProducts()}
      />
    </div>
  );
}
