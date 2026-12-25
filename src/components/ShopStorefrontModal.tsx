import { useEffect, useMemo, useState } from 'react';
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
  Heart,
  Grid,
  Video,
  Package,
  AlertCircle,
  ArrowLeft,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  DEFAULT_SHOP_PLACEHOLDER,
  formatCompactNumber,
  formatXOF,
  resolveMediaUrl,
  resolveShopAvatarUrl,
} from '../utils/format';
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
  const [channelTab, setChannelTab] = useState<'all' | 'products' | 'videos'>('all');

  const liveShop = useMemo(() => {
    if (!selectedShopView) return null;
    return shops.find((s) => s.id === selectedShopView.id) || selectedShopView;
  }, [selectedShopView, shops]);

  useEffect(() => {
    setAvatarFailed(false);
    setChannelTab('all');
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

  const shopVideos = useMemo(
    () => shopProducts.filter((p) => p.mediaType === 'video' || Boolean(p.videoUrl)),
    [shopProducts],
  );

  const totalLikes = useMemo(
    () => shopProducts.reduce((sum, p) => sum + Math.max(0, p.likesCount || 0), 0),
    [shopProducts],
  );

  const displayedItems = useMemo(() => {
    if (channelTab === 'videos') return shopVideos;
    if (channelTab === 'products') return shopProducts.filter((p) => p.mediaType !== 'video');
    return shopProducts;
  }, [channelTab, shopProducts, shopVideos]);

  if (!liveShop) return null;

  const isFollowed = followedShopIds.has(liveShop.id);
  const isOwnShop = Boolean(firebaseUser && liveShop.ownerId === firebaseUser.uid);
  const isShopOpen = liveShop.isOpen !== false;
  const accountPhotoUrl = userProfile?.photoUrl || firebaseUser?.photoURL || '';
  const displayedAvatarUrl = avatarFailed
    ? DEFAULT_SHOP_PLACEHOLDER
    : resolveMediaUrl(
        resolveShopAvatarUrl(liveShop, firebaseUser?.uid, accountPhotoUrl),
        DEFAULT_SHOP_PLACEHOLDER,
      );
  const displayedBannerUrl = liveShop.bannerUrl
    ? resolveMediaUrl(liveShop.bannerUrl, '')
    : '';
  const displayedLocation = [
    liveShop.quartier,
    liveShop.commune || liveShop.city || (isOwnShop ? userProfile?.city || 'Dakar' : 'Dakar'),
    liveShop.region && liveShop.region !== liveShop.city ? liveShop.region : '',
  ]
    .filter(Boolean)
    .join(', ');
  const displayedPhone = liveShop.phone || (isOwnShop ? userProfile?.phone || '' : '');
  const displayedEmail = liveShop.email || (isOwnShop ? userProfile?.email || firebaseUser?.email || '' : '');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="shop-modal-title"
      className="fixed inset-0 z-50 bg-slate-50 dark:bg-slate-950 flex flex-col overflow-hidden"
    >
      {/* Barre supérieure persistante (plein écran mobile & desktop) */}
      <div className="sticky top-0 z-20 flex items-center justify-between px-3 sm:px-6 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 shrink-0">
        <button
          type="button"
          onClick={() => setSelectedShopView(null)}
          className="glass-icon-btn h-10 pl-3 pr-4 gap-2 text-sm font-semibold"
        >
          <ArrowLeft className="w-4 h-4" />
          <span className="truncate max-w-[160px] sm:max-w-xs">{liveShop.name}</span>
        </button>
        <div className="flex items-center gap-2">
          <span
            className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
              isShopOpen
                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
            }`}
          >
            {isShopOpen ? '● Boutique ouverte' : '● Boutique fermée'}
          </span>
          <button
            type="button"
            onClick={() => setSelectedShopView(null)}
            aria-label="Fermer la page publique"
            className="glass-icon-btn h-10 w-10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Corps scrollable façon chaîne YouTube */}
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-6xl mx-auto pb-12">
          {/* Bannière chaîne */}
          <div className="relative h-36 sm:h-52 md:h-60 w-full bg-gradient-to-br from-emerald-700 via-teal-600 to-slate-900 overflow-hidden sm:rounded-b-3xl">
            {displayedBannerUrl && (
              <img
                src={displayedBannerUrl}
                alt={`Bannière ${liveShop.name}`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover opacity-90"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/15 to-transparent" />
          </div>

          {/* En-tête profil chaîne */}
          <div className="px-4 sm:px-6 -mt-12 sm:-mt-16 relative z-10">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 sm:p-6 shadow-sm space-y-5">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div className="flex flex-col sm:flex-row sm:items-center gap-4 min-w-0">
                  <img
                    src={displayedAvatarUrl}
                    alt={liveShop.name}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="w-20 h-20 sm:w-24 sm:h-24 rounded-full object-cover border-4 border-white dark:border-slate-900 shadow-md shrink-0 bg-slate-100 dark:bg-slate-800"
                  />
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2
                        id="shop-modal-title"
                        className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-100 truncate"
                      >
                        {liveShop.name}
                      </h2>
                      {liveShop.isVerified && (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" aria-label="Compte vérifié" />
                      )}
                    </div>
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                      {liveShop.category}
                      {displayedLocation ? ` · ${displayedLocation}` : ''}
                    </p>
                    <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 max-w-2xl pt-0.5">
                      {liveShop.description || 'Boutique locale indépendante sur CHOP-CONNECT.'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => toggleFollowShop(liveShop)}
                    className={`min-h-[42px] px-5 py-2.5 rounded-full text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors ${
                      isFollowed
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
                        : 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90'
                    }`}
                  >
                    {isFollowed ? <UserCheck className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                    {isFollowed ? 'Suivi' : 'Suivre'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const shop = liveShop;
                      setSelectedShopView(null);
                      openChatWithMerchant(shop);
                    }}
                    className="min-h-[42px] px-5 py-2.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    Contacter
                  </button>
                </div>
              </div>

              {/* Statistiques publiques */}
              <div className="grid grid-cols-3 gap-2 sm:gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                <div className="rounded-2xl bg-slate-50 dark:bg-slate-950/70 p-3 text-center">
                  <p className="text-base sm:text-lg font-mono-num font-extrabold text-slate-900 dark:text-slate-100">
                    {formatCompactNumber(liveShop.followersCount || 0)}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Abonnés</p>
                </div>
                <div className="rounded-2xl bg-slate-50 dark:bg-slate-950/70 p-3 text-center">
                  <p className="text-base sm:text-lg font-mono-num font-extrabold text-rose-600 dark:text-rose-400 inline-flex items-center gap-1 justify-center">
                    <Heart className="w-3.5 h-3.5 fill-current" />
                    {formatCompactNumber(totalLikes)}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">J’aime</p>
                </div>
                <div className="rounded-2xl bg-slate-50 dark:bg-slate-950/70 p-3 text-center">
                  <p className="text-base sm:text-lg font-mono-num font-extrabold text-emerald-600 dark:text-emerald-400">
                    {shopProducts.length}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Publications</p>
                </div>
              </div>

              {/* Coordonnées & avis boutique fermée */}
              <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-500 dark:text-slate-400">
                {displayedLocation && (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-emerald-600" /> {displayedLocation}
                  </span>
                )}
                {displayedPhone && (
                  <span className="inline-flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-emerald-600" /> {displayedPhone}
                  </span>
                )}
                {displayedEmail && (
                  <span className="inline-flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-emerald-600" /> {displayedEmail}
                  </span>
                )}
              </div>

              {!isShopOpen && (
                <div className="rounded-2xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 p-3.5 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <div>
                    <p className="font-bold">Boutique fermée</p>
                    <p className="mt-0.5">
                      Ce commerçant ne prend actuellement pas de commandes. Vous pouvez continuer à parcourir ses produits et vidéos.
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Onglets Chaîne dans une capsule Liquid Glass : Tout / Produits / Vidéos */}
            <div className="mt-6 mb-5 flex justify-start overflow-x-auto no-scrollbar pb-1">
              <div className="glass-pill inline-flex items-center gap-1 p-1">
                {[
                  { id: 'all' as const, label: `Tout (${shopProducts.length})`, icon: Grid },
                  { id: 'products' as const, label: `Produits (${shopProducts.filter((p) => p.mediaType !== 'video').length})`, icon: Package },
                  { id: 'videos' as const, label: `Vidéos (${shopVideos.length})`, icon: Video },
                ].map((t) => {
                  const Icon = t.icon;
                  const active = channelTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setChannelTab(t.id)}
                      className={`glass-pill-item inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm whitespace-nowrap ${
                        active
                          ? 'glass-pill-active font-bold'
                          : 'font-medium text-slate-600 dark:text-slate-200/80 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Grille moderne des produits / vidéos */}
            {displayedItems.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                Aucune publication dans cette rubrique pour le moment.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {displayedItems.map((product) => {
                  const outOfStock = product.stock <= 0;
                  const purchaseBlocked = outOfStock || !isShopOpen || isOwnShop;
                  return (
                    <div
                      key={product.id}
                      className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden bg-white dark:bg-slate-900 shadow-xs hover:shadow-md transition-shadow flex flex-col"
                    >
                      <div className="aspect-[4/3] w-full bg-slate-100 dark:bg-slate-950 overflow-hidden relative">
                        <ProductMediaCarousel
                          title={product.title}
                          mediaType={product.mediaType}
                          imageUrl={product.imageUrl}
                          imageUrls={product.imageUrls}
                          videoUrl={product.videoUrl}
                          audioUrl={product.audioUrl}
                          compact
                        />
                        {!isShopOpen && (
                          <span className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full bg-rose-600/95 text-white text-[10px] font-bold shadow-sm">
                            Boutique fermée
                          </span>
                        )}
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
                              disabled={purchaseBlocked}
                              onClick={() => {
                                addToCart(product, 1);
                                setSelectedShopView(null);
                                setIsCartOpen(true);
                              }}
                              className="flex-1 min-h-[40px] py-2 px-4 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white border border-white/20 text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                            >
                              <ShoppingBag className="w-3.5 h-3.5" />
                              {!isShopOpen
                                ? 'Boutique fermée'
                                : outOfStock
                                  ? 'Épuisé'
                                  : isOwnShop
                                    ? 'Votre produit'
                                    : 'Acheter'}
                            </button>
                            <button
                              type="button"
                              disabled={purchaseBlocked}
                              onClick={() => addToCart(product, 1)}
                              aria-label="Ajouter au panier"
                              title="Ajouter au panier"
                              className="glass-icon-btn h-10 w-10 disabled:opacity-50"
                            >
                              <ShoppingCart className="w-4 h-4" />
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
