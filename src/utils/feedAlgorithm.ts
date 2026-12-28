/**
 * Algorithme de recommandation équitable CHOP-CONNECT.
 * Objectif : offrir une visibilité juste à tous les commerçants (petits, nouveaux et établis) :
 *  - influence limitée et plafonnée des likes/ventes/abonnés (aucun monopole des grands comptes)
 *  - avantage neutralisé pour le badge vérifié et la vidéo (évite de pénaliser les boutiques sans déblocage vidéo)
 *  - fraîcheur & qualité visuelle accessible à tous (photos et description claire)
 *  - rotation équitable des opportunités sur chaque créneau pour faire remonter toutes les boutiques actives
 *  - proximité géographique & rapprochement confidentiel des contacts (hashes SHA-256 opt-in uniquement)
 *  - espacement anti-répétition strict entre publications d'une même boutique
 */

import type { Product, Shop } from '../types/shopconnect';
import {
  getCoordsForLocation,
  haversineDistanceKm,
  inferRegionFromCity,
  normalizeCityName,
} from '../data/senegalLocations';

export interface FeedRankingContext {
  userRegion?: string;
  userDepartment?: string;
  userCommune?: string;
  userQuartier?: string;
  userCity?: string;
  selectedCity?: string; // 'all' ou nom de ville
  matchedContactHashes?: Set<string>;
  followedShopIds?: Set<string>;
  seed?: number;
}

export interface RankedProduct {
  product: Product;
  score: number;
  distanceKm: number | null;
  reason?: 'local' | 'contact' | 'trending' | 'discovery' | 'followed';
}

function deterministicJitter(id: string, seed: number): number {
  let h = seed | 0;
  for (let i = 0; i < id.length; i += 1) {
    h = (h * 31 + id.charCodeAt(i)) | 0;
  }
  return ((h >>> 0) % 1000) / 1000;
}

export function resolveProductLocation(product: Product, shop?: Shop) {
  const city = product.city || shop?.city || '';
  const region = product.region || shop?.region || inferRegionFromCity(city) || '';
  const department = product.department || shop?.department || '';
  const commune = product.commune || shop?.commune || city;
  const quartier = product.quartier || shop?.quartier || '';
  return { city, region, department, commune, quartier };
}

export function productMatchesCity(product: Product, shop: Shop | undefined, selectedCity?: string): boolean {
  if (!selectedCity || selectedCity === 'all') return true;
  const target = normalizeCityName(selectedCity);
  if (!target) return true;
  const loc = resolveProductLocation(product, shop);
  const candidates = [loc.city, loc.commune, loc.department, loc.region].map(normalizeCityName);
  return candidates.some((c) => c === target || (c && (c.includes(target) || target.includes(c))));
}

function toMillis(val: unknown): number {
  if (typeof val === 'number') return val;
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (val && typeof val === 'object' && 'seconds' in val && typeof (val as { seconds: number }).seconds === 'number') {
    return (val as { seconds: number }).seconds * 1000;
  }
  return Date.now();
}

export function rankProductsForFeed(
  products: Product[],
  shopsById: Map<string, Shop>,
  ctx: FeedRankingContext
): RankedProduct[] {
  const now = Date.now();
  const seed = ctx.seed ?? Math.floor(now / (1000 * 60 * 15)); // rotation équitable toutes les 15 min
  const userCoords = getCoordsForLocation({
    region: ctx.userRegion,
    department: ctx.userDepartment,
    commune: ctx.userCommune,
    city: ctx.selectedCity && ctx.selectedCity !== 'all' ? ctx.selectedCity : ctx.userCity,
  });

  const normUserRegion = normalizeCityName(ctx.userRegion || inferRegionFromCity(ctx.userCity));
  const normUserCommune = normalizeCityName(ctx.userCommune || ctx.userCity);
  const normUserQuartier = normalizeCityName(ctx.userQuartier);

  const scored: RankedProduct[] = products.map((product) => {
    const shop = shopsById.get(product.shopId);
    const loc = resolveProductLocation(product, shop);
    const productCoords =
      (typeof product.lat === 'number' && typeof product.lng === 'number'
        ? { lat: product.lat, lng: product.lng }
        : typeof shop?.lat === 'number' && typeof shop?.lng === 'number'
        ? { lat: shop.lat, lng: shop.lng }
        : null) || getCoordsForLocation(loc);

    const distanceKm =
      userCoords && productCoords ? Math.round(haversineDistanceKm(userCoords, productCoords)) : null;

    // 1. Score d'engagement strictement plafonné pour préserver l'équité
    const likes = Math.max(0, product.likesCount || 0);
    const comments = Math.max(0, product.commentsCount || 0);
    const shares = Math.max(0, product.sharesCount || 0);
    const sold = Math.max(0, product.soldCount || 0);
    const followers = Math.max(0, shop?.followersCount || 0);
    const shopSales = Math.max(0, shop?.totalSalesCount || 0);

    const rawEngagement =
      Math.log1p(likes) * 1.1 +
      Math.log1p(comments) * 1.6 +
      Math.log1p(shares) * 1.4 +
      Math.log1p(sold) * 1.3 +
      Math.log1p(followers) * 0.6 +
      Math.log1p(shopSales) * 0.5;
    const engagementScore = Math.min(10, rawEngagement);

    // 2. Score de fraîcheur & qualité visuelle accessible à toutes les boutiques
    const createdMs = toMillis(product.createdAt);
    const ageHours = Math.max(0, (now - createdMs) / 3600000);
    const freshnessScore = Math.max(0, 16 * Math.exp(-ageHours / 144)); // décroissance douce sur 6 jours
    const mediaCount = (product.imageUrls || []).length + (product.videoUrl ? 1 : 0) || (product.imageUrl ? 1 : 0);
    const hasVideo = product.mediaType === 'video' || Boolean(product.videoUrl);
    const qualityScore =
      (mediaCount >= 3 ? 4 : mediaCount >= 1 ? 3 : 0) +
      (hasVideo ? 1.5 : 0) +
      ((product.description || '').length >= 30 ? 3 : 0) +
      (shop?.isVerified || product.shopVerified ? 1 : 0);

    // 3. Chance équitable & découverte pour les petits / nouveaux commerçants
    const isSmallMerchant = followers < 50 || shopSales < 30;
    const discoveryBoost = isSmallMerchant ? 10 + deterministicJitter(product.id, seed) * 6 : 2;

    // 4. Rotation équitable par boutique (toutes les boutiques actives remontent régulièrement)
    const shopRotationBoost = deterministicJitter(product.shopId || product.id, seed + 31) * 9;

    // 5. Score de proximité locale (pertinence sans exclure les autres régions)
    let localScore = 0;
    const normProdRegion = normalizeCityName(loc.region);
    const normProdCommune = normalizeCityName(loc.commune || loc.city);
    const normProdQuartier = normalizeCityName(loc.quartier);
    if (normUserQuartier && normProdQuartier && normProdQuartier === normUserQuartier) {
      localScore += 14;
    } else if (normUserCommune && normProdCommune && normProdCommune === normUserCommune) {
      localScore += 10;
    } else if (normUserRegion && normProdRegion && normProdRegion === normUserRegion) {
      localScore += 6;
    }

    // 6. Boutique suivie par l'utilisateur
    const isFollowed = Boolean(ctx.followedShopIds?.has(product.shopId));
    const followedBoost = isFollowed ? 8 : 0;

    // 7. Contact proche (hash SHA-256 uniquement — confidentialité totale)
    const isContactMatch = Boolean(
      shop?.phoneHash && ctx.matchedContactHashes && ctx.matchedContactHashes.has(shop.phoneHash)
    );
    const contactBoost = isContactMatch ? 12 : 0;

    // 8. Légère variété produit pour garder le fil vivant
    const mixJitter = deterministicJitter(product.id, seed + 17) * 4.5;

    // 9. Petite pénalité visuelle si la boutique est temporairement fermée (reste visible)
    const closedPenalty = shop?.isOpen === false ? -5 : 0;

    const totalScore =
      engagementScore +
      freshnessScore +
      qualityScore +
      discoveryBoost +
      shopRotationBoost +
      localScore +
      followedBoost +
      contactBoost +
      mixJitter +
      closedPenalty;

    let reason: RankedProduct['reason'] = 'discovery';
    if (isContactMatch) reason = 'contact';
    else if (isFollowed) reason = 'followed';
    else if (localScore >= 10) reason = 'local';
    else if (!isSmallMerchant && engagementScore >= 7) reason = 'trending';

    return { product, score: totalScore, distanceKm, reason };
  });

  // Tri initial décroissant par score équitable
  scored.sort((a, b) => b.score - a.score);

  // Entrelacement équitable strict :
  // privilégie d'abord une boutique encore peu exposée et absente des 3 derniers emplacements
  const interleaved: RankedProduct[] = [];
  const pool = [...scored];
  const shopExposureCount = new Map<string, number>();

  while (pool.length > 0) {
    const recentShops = new Set(
      interleaved.slice(-3).map((item) => item.product.shopId),
    );
    const lastShopId = interleaved.length > 0 ? interleaved[interleaved.length - 1].product.shopId : null;

    let bestIdx = 0;
    let bestEffectiveKey = Number.POSITIVE_INFINITY;

    const windowSize = Math.min(pool.length, 18);
    for (let i = 0; i < windowSize; i += 1) {
      const candidateShopId = pool[i].product.shopId;
      const seenCount = shopExposureCount.get(candidateShopId) || 0;
      const repeatPenalty =
        candidateShopId === lastShopId ? 100 : recentShops.has(candidateShopId) ? 20 : 0;
      const effectiveRank = seenCount * 4 + repeatPenalty + i * 0.35;
      if (effectiveRank < bestEffectiveKey) {
        bestEffectiveKey = effectiveRank;
        bestIdx = i;
      }
    }

    // Si toute la fenêtre immédiate répète la dernière boutique, chercher ailleurs dans tout le pool
    if (lastShopId && pool[bestIdx].product.shopId === lastShopId && pool.length > windowSize) {
      const altIdx = pool.findIndex((item) => item.product.shopId !== lastShopId);
      if (altIdx !== -1) {
        bestIdx = altIdx;
      }
    }

    const picked = pool.splice(bestIdx, 1)[0];
    shopExposureCount.set(picked.product.shopId, (shopExposureCount.get(picked.product.shopId) || 0) + 1);
    interleaved.push(picked);
  }

  return interleaved;
}
