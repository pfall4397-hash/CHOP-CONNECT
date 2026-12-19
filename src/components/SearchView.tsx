import React, { useMemo, useState } from 'react';
import {
  Search,
  SlidersHorizontal,
  Store,
  CheckCircle2,
  ShoppingBag,
  ShoppingCart,
  MessageCircle,
  UserCheck,
  X,
  RotateCcw,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { PRODUCT_CATEGORIES } from '../types/shopconnect';
import type { Shop } from '../types/shopconnect';
import {
  DEFAULT_SHOP_PLACEHOLDER,
  formatXOF,
  resolveMediaUrl,
  resolveShopAvatarUrl,
} from '../utils/format';
import { ProductMediaCarousel } from './ProductMediaCarousel';

export function SearchView() {
  const {
    products,
    shops,
    firebaseUser,
    userProfile,
    canBuy,
    followedShopIds,
    toggleFollowShop,
    addToCart,
    setIsCartOpen,
    setSelectedShopView,
    openChatWithMerchant,
  } = useApp();

  const [queryText, setQueryText] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [maxPrice, setMaxPrice] = useState<string>('');
  const [sortBy, setSortBy] = useState<'popular' | 'price_asc' | 'price_desc'>('popular');
  const [failedLogos, setFailedLogos] = useState<Record<string, boolean>>({});

  const hasActiveFilters = Boolean(queryText.trim() || selectedCategory !== 'all' || maxPrice.trim());

  const resetFilters = () => {
    setQueryText('');
    setSelectedCategory('all');
    setMaxPrice('');
    setSortBy('popular');
  };

  const filteredShops = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    return shops.filter((s) => {
      if (!followedShopIds.has(s.id)) return false;
      const matchQ =
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        s.city.toLowerCase().includes(q);
      const matchCat = selectedCategory === 'all' || s.category === selectedCategory;
      return matchQ && matchCat;
    });
  }, [shops, queryText, selectedCategory, followedShopIds]);

  const filteredProducts = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    const parsedMax = maxPrice.trim() ? Number(maxPrice) : Infinity;
    const maxVal = Number.isFinite(parsedMax) && parsedMax >= 0 ? parsedMax : Infinity;

    const list = products.filter((p) => {
      if (p.status === 'archived') return false;
      const matchQ =
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.shopName.toLowerCase().includes(q);
      const matchCat = selectedCategory === 'all' || p.category === selectedCategory;
      const matchPrice = Number.isFinite(maxVal) ? p.price <= maxVal : true;
      return matchQ && matchCat && matchPrice;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'price_asc') return a.price - b.price;
      if (sortBy === 'price_desc') return b.price - a.price;
      return (b.likesCount || 0) + (b.soldCount || 0) - ((a.likesCount || 0) + (a.soldCount || 0));
    });
  }, [products, queryText, selectedCategory, maxPrice, sortBy]);

  return (
    <div className="space-y-8">
      {/* Search & Filter Toolbar */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-5 space-y-3.5 sm:space-y-4">
        <div className="flex flex-col md:flex-row gap-2.5 sm:gap-3">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5 pointer-events-none" />
            <input
              type="search"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Rechercher un produit, une boutique, une ville..."
              aria-label="Rechercher un produit ou une boutique"
              className="w-full min-h-[42px] pl-10 pr-10 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            {queryText && (
              <button
                type="button"
                onClick={() => setQueryText('')}
                aria-label="Effacer la recherche"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:flex items-center gap-2 shrink-0">
            <div className="relative">
              <SlidersHorizontal className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
              <input
                type="number"
                min={0}
                step={1000}
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                placeholder="Prix max (FCFA)"
                aria-label="Prix maximum en FCFA"
                className="w-full md:w-44 min-h-[42px] pl-9 pr-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono-num"
              />
            </div>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              aria-label="Trier les résultats"
              className="w-full md:w-auto min-h-[42px] px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="popular">Populaires</option>
              <option value="price_asc">Prix croissant</option>
              <option value="price_desc">Prix décroissant</option>
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 overflow-x-auto pb-1 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                selectedCategory === 'all'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-700'
              }`}
            >
              Toutes catégories
            </button>
            {PRODUCT_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                  selectedCategory === cat
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-700'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Réinitialiser
            </button>
          )}
        </div>
      </section>

      {/* Followed Shops Only */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Store className="w-5 h-5 text-emerald-600" />
            Mes abonnements ({filteredShops.length})
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {filteredShops.length === 0 ? (
            <div className="col-span-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 text-center space-y-1.5">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                {followedShopIds.size === 0
                  ? 'Vous n’êtes abonné à aucune boutique pour le moment.'
                  : 'Aucune boutique suivie ne correspond à ces filtres.'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {followedShopIds.size === 0
                  ? 'Abonnez-vous aux boutiques depuis le fil d’accueil ou la fiche d’un produit pour les retrouver ici.'
                  : 'Modifiez ou réinitialisez vos filtres pour voir tous vos abonnements.'}
              </p>
            </div>
          ) : (
            filteredShops.map((shop) => {
              const rawLogo = resolveShopAvatarUrl(
                shop,
                firebaseUser?.uid,
                userProfile?.photoUrl || firebaseUser?.photoURL,
              );
              const logoSrc = failedLogos[shop.id]
                ? DEFAULT_SHOP_PLACEHOLDER
                : resolveMediaUrl(rawLogo, DEFAULT_SHOP_PLACEHOLDER);

              return (
                <div
                  key={shop.id}
                  className="bg-white dark:bg-slate-900 border border-emerald-500/40 dark:border-emerald-500/30 rounded-2xl p-4 transition-colors flex flex-col justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedShopView(shop)}
                    className="text-left space-y-3 w-full"
                  >
                    <div className="flex items-center gap-3">
                      <img
                        src={logoSrc}
                        alt={shop.name}
                        referrerPolicy="no-referrer"
                        onError={() => setFailedLogos((prev) => ({ ...prev, [shop.id]: true }))}
                        className="w-12 h-12 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0 bg-slate-100 dark:bg-slate-800"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                            {shop.name}
                          </span>
                          {shop.isVerified && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {shop.city} · {shop.category}
                        </p>
                      </div>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                      {shop.description || 'Boutique locale vérifiée sur SHOP CONNECT.'}
                    </p>
                  </button>

                  <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
                      {shop.followersCount} abonnés
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleFollowShop(shop)}
                      className="min-h-[34px] px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      Abonné
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Matching Products Grid */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Produits populaires ({filteredProducts.length})
          </h2>
        </div>

        {filteredProducts.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 sm:p-10 text-center space-y-3">
            <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
              Aucun produit ne correspond à votre recherche.
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Afficher tout le catalogue
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
            {filteredProducts.map((product) => {
              const matchedShop = shops.find((s) => s.id === product.shopId);
              const shop: Shop = matchedShop || {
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
              const outOfStock = product.stock <= 0;
              return (
                <div
                  key={product.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col hover:-translate-y-0.5 transition-transform"
                >
                  <div className="aspect-[4/3] bg-slate-100 dark:bg-slate-950 overflow-hidden">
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
                  <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                    <div className="space-y-1.5">
                      <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 min-w-0">
                        <span className="shrink-0">{product.category}</span>
                        <span aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => setSelectedShopView(shop)}
                          className="truncate hover:text-emerald-600 dark:hover:text-emerald-400 text-left font-medium"
                        >
                          {product.shopName}
                        </button>
                      </div>
                      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 line-clamp-1">
                        {product.title}
                      </h3>
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <span className="text-sm font-mono-num font-bold text-emerald-600 dark:text-emerald-400">
                          {formatXOF(product.price)}
                        </span>
                        <span
                          className={`text-[11px] font-medium tabular-nums ${
                            outOfStock
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {outOfStock ? 'Rupture de stock' : `Stock : ${product.stock}`}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-800">
                      {canBuy && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              addToCart(product, 1);
                              setIsCartOpen(true);
                            }}
                            disabled={outOfStock}
                            className="flex-1 min-h-[40px] py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                          >
                            <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                            {outOfStock ? 'Épuisé' : 'Acheter'}
                          </button>
                          <button
                            type="button"
                            onClick={() => addToCart(product, 1)}
                            disabled={outOfStock}
                            aria-label="Ajouter au panier"
                            title="Ajouter au panier"
                            className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center justify-center disabled:opacity-50"
                          >
                            <ShoppingCart className="w-4 h-4" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => openChatWithMerchant(shop, product)}
                        aria-label="Contacter le commerçant"
                        title="Contacter le commerçant"
                        className={`min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 text-xs font-semibold ${
                          canBuy ? '' : 'flex-1'
                        }`}
                      >
                        <MessageCircle className="w-4 h-4" />
                        {!canBuy && <span>Contacter</span>}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
