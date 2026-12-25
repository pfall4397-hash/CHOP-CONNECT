/**
 * Algorithme intelligent du fil d'actualité CHOP-CONNECT (inspiré de TikTok).
 * Combine :
 *  - proximité géographique (Quartier > Commune > Ville/Région)
 *  - engagement & performance commerciale (clients/ventes, abonnés, likes, commentaires)
 *  - qualité & fraîcheur (présence vidéo/photos, récence)
 *  - découverte équitable des nouveaux / petits commerçants
 *  - rapprochement confidentiel des contacts (hashes SHA-256 opt-in uniquement)
 *  - entrelacement anti-répétition pour éviter trop de posts consécutifs du même commerçant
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
  const seed = ctx.seed ?? Math.floor(now / (1000 * 60 * 15)); // se renouvelle doucement toutes les 15 min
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

    // 1. Score d'activité & engagement (logarithmique pour ne pas écraser les petits comptes)
    const likes = Math.max(0, product.likesCount || 0);
    const comments = Math.max(0, product.commentsCount || 0);
    const shares = Math.max(0, product.sharesCount || 0);
    const sold = Math.max(0, product.soldCount || 0);
    const followers = Math.max(0, shop?.followersCount || 0);
    const shopSales = Math.max(0, shop?.totalSalesCount || 0);

    const engagementScore =
      Math.log1p(likes) * 4.5 +
      Math.log1p(comments) * 6.0 +
      Math.log1p(shares) * 5.2 +
      Math.log1p(sold) * 5.0 +
      Math.log1p(followers) * 3.0 +
      Math.log1p(shopSales) * 2.2;

    // 2. Score de fraîcheur & qualité visuelle
    const createdMs = toMillis(product.createdAt);
    const ageHours = Math.max(0, (now - createdMs) / 3600000);
    const freshnessScore = Math.max(0, 18 * Math.exp(-ageHours / 120)); // décroissance douce sur 5 jours
    const mediaCount = (product.imageUrls || []).length + (product.videoUrl ? 1 : 0) || (product.imageUrl ? 1 : 0);
    const hasVideo = product.mediaType === 'video' || Boolean(product.videoUrl);
    const qualityScore =
      (mediaCount >= 3 ? 6 : mediaCount >= 1 ? 3 : 0) +
      (hasVideo ? 5 : 0) +
      ((product.description || '').length >= 40 ? 3 : 0) +
      (shop?.isVerified || product.shopVerified ? 4 : 0);

    // 3. Boost découverte pour nouveaux / petits commerçants
    const isSmallMerchant = followers < 25 && shopSales < 15;
    const discoveryBoost = isSmallMerchant ? 7.5 + deterministicJitter(product.id, seed) * 5.5 : 0;

    // 4. Score de proximité locale
    let localScore = 0;
    const normProdRegion = normalizeCityName(loc.region);
    const normProdCommune = normalizeCityName(loc.commune || loc.city);
    const normProdQuartier = normalizeCityName(loc.quartier);
    if (normUserQuartier && normProdQuartier && normProdQuartier === normUserQuartier) {
      localScore += 20;
    } else if (normUserCommune && normProdCommune && normProdCommune === normUserCommune) {
      localScore += 14;
    } else if (normUserRegion && normProdRegion && normProdRegion === normUserRegion) {
      localScore += 8;
    }

    // 5. Boutique suivie
    const isFollowed = Boolean(ctx.followedShopIds?.has(product.shopId));
    const followedBoost = isFollowed ? 12 : 0;

    // 6. Contact proche (hash SHA-256 uniquement — confidentialité totale)
    const isContactMatch = Boolean(
      shop?.phoneHash && ctx.matchedContactHashes && ctx.matchedContactHashes.has(shop.phoneHash)
    );
    const contactBoost = isContactMatch ? 18 : 0;

    // 7. Léger facteur de variété type TikTok pour éviter un fil figé
    const mixJitter = deterministicJitter(product.id, seed + 17) * 6;

    // 8. Petite pénalité visuelle si la boutique est temporairement fermée (reste visible)
    const closedPenalty = shop?.isOpen === false ? -6 : 0;

    const totalScore =
      engagementScore +
      freshnessScore +
      qualityScore +
      discoveryBoost +
      localScore +
      followedBoost +
      contactBoost +
      mixJitter +
      closedPenalty;

    let reason: RankedProduct['reason'] = 'trending';
    if (isContactMatch) reason = 'contact';
    else if (isFollowed) reason = 'followed';
    else if (localScore >= 14) reason = 'local';
    else if (isSmallMerchant && discoveryBoost >= 9) reason = 'discovery';

    return { product, score: totalScore, distanceKm, reason };
  });

  // Tri initial décroissant par score
  scored.sort((a, b) => b.score - a.score);

  // Entrelacement équilibré : évite de coller >2 publications consécutives d'une même boutique
  const interleaved: RankedProduct[] = [];
  const pool = [...scored];
  while (pool.length > 0) {
    const lastShopId = interleaved.length > 0 ? interleaved[interleaved.length - 1].product.shopId : null;
    const prevShopId = interleaved.length > 1 ? interleaved[interleaved.length - 2].product.shopId : null;

    let pickIdx = 0;
    if (lastShopId) {
      const altIdx = pool.findIndex(
        (item) => item.product.shopId !== lastShopId && (prevShopId === null || item.product.shopId !== prevShopId)
      );
      if (altIdx !== -1 && altIdx <= 4) {
        pickIdx = altIdx;
      } else {
        const diffIdx = pool.findIndex((item) => item.product.shopId !== lastShopId);
        if (diffIdx !== -1 && diffIdx <= 5) {
          pickIdx = diffIdx;
        }
      }
    }
    interleaved.push(pool.splice(pickIdx, 1)[0]);
  }

  return interleaved;
}
