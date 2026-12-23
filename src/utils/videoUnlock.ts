import type { Order, Product } from '../types/shopconnect';

export const VIDEO_UNLOCK_MIN_CLIENTS = 10;
export const VIDEO_UNLOCK_MIN_LIKES = 20;

export interface VideoUnlockStatus {
  unlocked: boolean;
  unlockedBy: 'clients' | 'likes' | 'both' | 'admin' | null;
  uniqueCustomers: number;
  totalLikes: number;
  minClients: number;
  minLikes: number;
  clientsPct: number;
  likesPct: number;
}

export function computeVideoUnlockStatus(params: {
  orders: Order[];
  products: Product[];
  shopId?: string | null;
  ownerId?: string | null;
  isAdmin?: boolean;
}): VideoUnlockStatus {
  const { orders, products, shopId, ownerId, isAdmin = false } = params;

  const merchantOrders = orders.filter((order) => {
    if (order.orderStatus === 'cancelled' || order.orderStatus === 'refunded') return false;
    if (shopId && ownerId) return order.shopId === shopId && order.shopOwnerId === ownerId;
    if (shopId) return order.shopId === shopId;
    if (ownerId) return order.shopOwnerId === ownerId;
    return false;
  });

  const merchantProducts = products.filter((product) => {
    if (product.status === 'archived') return false;
    if (shopId && ownerId) return product.shopId === shopId && product.ownerId === ownerId;
    if (shopId) return product.shopId === shopId;
    if (ownerId) return product.ownerId === ownerId;
    return false;
  });

  const uniqueCustomers = new Set(merchantOrders.map((o) => o.buyerId).filter(Boolean)).size;
  const totalLikes = merchantProducts.reduce((sum, p) => sum + Math.max(0, Number(p.likesCount) || 0), 0);

  const clientsMet = uniqueCustomers >= VIDEO_UNLOCK_MIN_CLIENTS;
  const likesMet = totalLikes >= VIDEO_UNLOCK_MIN_LIKES;

  let unlockedBy: VideoUnlockStatus['unlockedBy'] = null;
  if (isAdmin && !clientsMet && !likesMet) {
    unlockedBy = 'admin';
  } else if (clientsMet && likesMet) {
    unlockedBy = 'both';
  } else if (clientsMet) {
    unlockedBy = 'clients';
  } else if (likesMet) {
    unlockedBy = 'likes';
  }

  return {
    unlocked: Boolean(isAdmin || clientsMet || likesMet),
    unlockedBy,
    uniqueCustomers,
    totalLikes,
    minClients: VIDEO_UNLOCK_MIN_CLIENTS,
    minLikes: VIDEO_UNLOCK_MIN_LIKES,
    clientsPct: Math.min(100, Math.round((uniqueCustomers / VIDEO_UNLOCK_MIN_CLIENTS) * 100)),
    likesPct: Math.min(100, Math.round((totalLikes / VIDEO_UNLOCK_MIN_LIKES) * 100)),
  };
}
