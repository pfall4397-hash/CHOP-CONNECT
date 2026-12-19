import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  CheckCircle2,
  MapPin,
  Phone,
  Mail,
  ShoppingBag,
  ShoppingCart,
  MessageCircle,
  UserPlus,
  UserCheck,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { DEFAULT_SHOP_PLACEHOLDER, formatXOF, resolveMediaUrl, resolveShopAvatarUrl } from '../utils/format';
import { ProductMediaCarousel } from './ProductMediaCarousel';

export function ShopStorefrontModal() {
  const {
    firebaseUser,
    userProfile,
    canBuy,
    shops,
    selectedShopView,
    setSelectedShopView,
    products,
    followedShopIds,
    toggleFollowShop,
    openChatWithMerchant,
    addToCart,
    setIsCartOpen,
  } = useApp();

  const [avatarFailed, setAvatarFailed] = useState(false);

  const liveShop = useMemo(() => {
    if (!selectedShopView) return null;
    return shops.find((s) => s.id === selectedShopView.id) || selectedShopView;
  }, [selectedShopView, shops]);

  useEffect(() => {
    setAvatarFailed(false);
  }, [liveShop?.id]);

  useEffect(() => {
    if (!liveShop) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setSelectedShopView(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [liveShop, setSelectedShopView]);

  const shopProducts = useMemo(() => {
    if (!liveShop) return [];
    return products.filter((p) => p.shopId === liveShop.id && p.status !== 'archived');
  }, [liveShop, products]);

  if (!liveShop) return null;

  const isFollowed = followedShopIds.has(liveShop.id);
  const isOwnShop = Boolean(firebaseUser && liveShop.ownerId === firebaseUser.uid);
  const accountPhotoUrl = userProfile?.photoUrl || firebaseUser?.photoURL || '';
  const displayedAvatarUrl = avatarFailed
    ? DEFAULT_SHOP_PLACEHOLDER
    : resolveMediaUrl(
        resolveShopAvatarUrl(liveShop, firebaseUser?.uid, accountPhotoUrl),
        DEFAULT_SHOP_PLACEHOLDER,
      );
  const displayedCity = liveShop.city || (isOwnShop ? userProfile?.city || 'Dakar' : 'Dakar');
  const displayedPhone = liveShop.phone || (isOwnShop ? userProfile?.phone || '' : '');
  const displayedEmail = liveShop.email || (isOwnShop ? userProfile?.email || firebaseUser?.email || '' : '');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="shop-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) setSelectedShopView(null);
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-2.5 sm:p-4"
    >
      <div className="w-full max-w-4xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-2xl max-h-[92dvh] flex flex-col">
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={displayedAvatarUrl}
              alt={liveShop.name}
              referrerPolicy="no-referrer"
              onError={() => setAvatarFailed(true)}
              className="w-12 h-12 sm:w-14 sm:h-14 rounded-full object-cover border-2 border-emerald-500/40 dark:border-emerald-400/40 shrink-0 bg-slate-100 dark:bg-slate-800"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 id="shop-modal-title" className="text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
                  {liveShop.name}
                </h2>
                {liveShop.isVerified && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {liveShop.category} · {liveShop.followersCount} abonnés
                {isOwnShop && (userProfile?.displayName || firebaseUser?.displayName)
                  ? ` · ${userProfile?.displayName || firebaseUser?.displayName}`
                  : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSelectedShopView(null)}
            aria-label="Fermer la vitrine"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-6 overflow-y-auto space-y-5 sm:space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
            <div className="space-y-2 max-w-xl">
              <p className="text-sm text-slate-700 dark:text-slate-300">
                {liveShop.description || 'Boutique indépendante sur SHOP CONNECT.'}
              </p>
              <div className="flex flex-wrap gap-4 text-xs text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" /> {displayedCity}
                </span>
                {displayedPhone && (
                  <span className="inline-flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5" /> {displayedPhone}
                  </span>
                )}
                {displayedEmail && (
                  <span className="inline-flex items-center gap-1">
                    <Mail className="w-3.5 h-3.5" /> {displayedEmail}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => toggleFollowShop(liveShop)}
                className={`px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                  isFollowed
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                    : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                }`}
              >
                {isFollowed ? <UserCheck className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                {isFollowed ? 'Abonné' : "S'abonner"}
              </button>
              <button
                type="button"
                onClick={() => {
                  const shop = liveShop;
                  setSelectedShopView(null);
                  openChatWithMerchant(shop);
                }}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <MessageCircle className="w-4 h-4" />
                Contacter
              </button>
            </div>
          </div>

          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 mb-4">
              Catalogue ({shopProducts.length} produits)
            </h3>
            {shopProducts.length === 0 ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                Cette boutique n’a pas encore publié d’articles.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {shopProducts.map((product) => {
                  const outOfStock = product.stock <= 0;
                  return (
                    <div
                      key={product.id}
                      className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-slate-50/70 dark:bg-slate-950/60 flex flex-col"
                    >
                      <div className="aspect-[4/3] w-full bg-slate-100 dark:bg-slate-950 overflow-hidden">
                        <ProductMediaCarousel
                          title={product.title}
                          mediaType={product.mediaType}
                          imageUrl={product.imageUrl}
                          imageUrls={product.imageUrls}
                          videoUrl={product.videoUrl}
                          audioUrl={product.audioUrl}
                          compact
                        />
                      </div>
                      <div className="p-3.5 flex-1 flex flex-col justify-between space-y-2.5">
                        <div>
                          <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 line-clamp-1">
                            {product.title}
                          </h4>
                          <div className="flex items-center justify-between gap-2 mt-1">
                            <p className="text-sm font-mono-num font-bold text-emerald-600 dark:text-emerald-400">
                              {formatXOF(product.price)}
                            </p>
                            <span
                              className={`text-[11px] font-medium tabular-nums ${
                                outOfStock
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {outOfStock ? 'Épuisé' : `Stock : ${product.stock}`}
                            </span>
                          </div>
                        </div>
                        {canBuy && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={outOfStock}
                              onClick={() => {
                                addToCart(product, 1);
                                setSelectedShopView(null);
                                setIsCartOpen(true);
                              }}
                              className="flex-1 min-h-[38px] py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                            >
                              <ShoppingBag className="w-3.5 h-3.5" />
                              {outOfStock ? 'Épuisé' : 'Acheter'}
                            </button>
                            <button
                              type="button"
                              disabled={outOfStock}
                              onClick={() => addToCart(product, 1)}
                              aria-label="Ajouter au panier"
                              title="Ajouter au panier"
                              className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 inline-flex items-center justify-center disabled:opacity-50"
                            >
                              <ShoppingCart className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
