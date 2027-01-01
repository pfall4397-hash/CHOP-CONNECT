export type UserRole = 'client' | 'merchant' | 'courier' | 'admin';

export type AccountCategory = 'commerce' | 'services';

export type MainTab = 'accueil' | 'recherche' | 'publier' | 'messages' | 'profil';

export type ProductCategory =
  | 'Mode & Wax'
  | 'Électronique'
  | 'Beauté & Soins'
  | 'Maison & Artisanat'
  | 'Alimentation'
  | 'Sport & Loisirs'
  | 'Services';

export const PRODUCT_CATEGORIES: ProductCategory[] = [
  'Mode & Wax',
  'Électronique',
  'Beauté & Soins',
  'Maison & Artisanat',
  'Alimentation',
  'Sport & Loisirs',
  'Services',
];

export type PaymentMethod = 'wave' | 'cod';
export type PaymentStatus = 'pending' | 'paid' | 'refunded' | 'failed';
export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'preparing'
  | 'in_delivery'
  | 'delivered'
  | 'cancelled'
  | 'disputed'
  | 'refunded';

export interface UserProfile {
  uid: string;
  displayName: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  role: UserRole;
  accountCategory?: AccountCategory;
  photoUrl?: string;
  country?: string;
  city?: string;
  region?: string;
  department?: string;
  commune?: string;
  quartier?: string;
  address?: string;
  lat?: number;
  lng?: number;
  phoneHash?: string;
  lastVideoPublishedAt?: unknown;
  accountStatus?: 'active' | 'deactivated' | 'deleted';
  deactivatedAt?: unknown;
  themePreference?: 'light' | 'dark';
  blockedUserIds?: string[];
  likedProductIds?: string[];
  followedShopIds?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserPreferences {
  defaultPaymentMethod: PaymentMethod;
}

export interface Shop {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  logoUrl: string;
  bannerUrl?: string;
  category: string;
  phone: string;
  email: string;
  country?: string;
  city: string;
  region?: string;
  department?: string;
  commune?: string;
  quartier?: string;
  lat?: number;
  lng?: number;
  phoneHash?: string;
  wavePhone?: string;
  waveBusinessUrl?: string;
  isVerified: boolean;
  isActive: boolean;
  isOpen?: boolean;
  followersCount: number;
  rating?: number;
  totalSalesCount?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Product {
  id: string;
  shopId: string;
  ownerId: string;
  shopName: string;
  shopVerified?: boolean;
  title: string;
  description: string;
  price: number;
  stock: number;
  soldCount?: number;
  category: ProductCategory;
  mediaType: 'image' | 'video';
  imageUrl: string;
  imageUrls?: string[];
  videoUrl?: string;
  audioUrl?: string;
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  status: 'active' | 'out_of_stock' | 'archived';
  country?: string;
  city?: string;
  region?: string;
  department?: string;
  commune?: string;
  quartier?: string;
  lat?: number;
  lng?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProductComment {
  id: string;
  productId: string;
  authorId: string;
  authorName: string;
  text: string;
  createdAt?: unknown;
}

export interface CartItem {
  product: Product;
  quantity: number;
}

export interface OrderItem {
  productId: string;
  title: string;
  price: number;
  quantity: number;
  imageUrl: string;
}

export interface Order {
  id: string;
  receiptCode?: string;
  buyerId: string;
  buyerName: string;
  buyerPhone: string;
  deliveryAddress: string;
  deliveryCity: string;
  deliveryLat?: number;
  deliveryLng?: number;
  shopId: string;
  shopOwnerId: string;
  shopName: string;
  courierId?: string;
  courierName?: string;
  items: OrderItem[];
  subtotal: number;
  deliveryFee: number;
  commissionAmount: number;
  totalAmount: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  paymentId?: string;
  orderStatus: OrderStatus;
  disputeReason?: string;
  hiddenByBuyer?: boolean;
  hiddenByMerchant?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PaymentRecord {
  id: string;
  orderId: string;
  buyerId: string;
  shopId: string;
  shopOwnerId: string;
  method: PaymentMethod;
  amount: number;
  commissionAmount: number;
  currency: 'XOF';
  providerRef: string;
  maskedAccount?: string;
  status: 'pending' | 'succeeded' | 'refunded' | 'failed';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Conversation {
  id: string;
  participantIds: string[];
  participantNames: Record<string, string>;
  shopId?: string;
  shopName?: string;
  lastMessage?: string;
  lastSenderId?: string;
  hiddenFor?: string[];
  unreadFor?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  type: 'text' | 'image' | 'video' | 'voice' | 'product_link' | 'call_log';
  text?: string;
  mediaUrl?: string;
  productId?: string;
  productTitle?: string;
  productPrice?: number;
  productImageUrl?: string;
  durationSec?: number;
  createdAt?: unknown;
}

export interface ReportRecord {
  id: string;
  reporterId: string;
  targetType: 'user' | 'shop' | 'product' | 'order';
  targetId: string;
  reason: string;
  status: 'open' | 'investigating' | 'resolved' | 'dismissed';
  adminNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NotificationItem {
  id: string;
  recipientId: string;
  senderId?: string;
  senderName?: string;
  senderPhotoUrl?: string;
  orderId?: string;
  targetProductId?: string;
  targetShopId?: string;
  targetConversationId?: string;
  title: string;
  body: string;
  type: 'order' | 'message' | 'payment' | 'system' | 'call';
  linkTab?: MainTab;
  read: boolean;
  createdAt?: unknown;
}

export interface StoredMediaFile {
  name: string;
  url: string;
  mediaType: 'image' | 'video' | 'voice';
  size: number;
  createdAt: string;
  provider?: 'supabase' | 'imgbb' | 'local';
}

export type RoleRequestStatus = 'pending' | 'approved' | 'rejected';

export interface RoleChangeRequest {
  id: string;
  userId: string;
  userName: string;
  userEmail?: string;
  currentRole: 'client';
  requestedRole: 'merchant';
  shopName: string;
  motivation: string;
  status: RoleRequestStatus;
  adminNote?: string;
  reviewedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type MerchantSubscriptionStatus = 'pending' | 'active' | 'expired' | 'suspended';
export type MerchantTrialStatus = 'active' | 'expired' | 'converted' | 'none';
export type MerchantAccessState =
  | 'active'
  | 'trial_active'
  | 'trial_expired'
  | 'expired'
  | 'suspended'
  | 'none';

export interface MerchantSubscription {
  merchantId: string;
  status: MerchantSubscriptionStatus;
  amount: number;
  currency: 'XOF';
  durationDays: number;
  startAt?: string | null;
  expiresAt?: string | null;
  nextPaymentAt?: string | null;
  lastPaymentId?: string | null;
  trialStatus?: MerchantTrialStatus;
  trialDurationDays?: number;
  trialStartAt?: string | null;
  trialEndAt?: string | null;
  hasUsedTrial?: boolean;
  sentReminders?: string[];
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface SubscriptionPayment {
  id: string;
  merchantId: string;
  amount: number;
  currency: 'XOF';
  provider: 'wave';
  waveSessionId?: string | null;
  transactionId?: string | null;
  clientReference: string;
  status: 'pending' | 'succeeded' | 'failed' | 'cancelled';
  paidAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface SubscriptionAuditLog {
  id: string;
  merchantId: string;
  adminId: string;
  adminEmail?: string;
  action: 'activate' | 'suspend' | 'extend_30d' | 'price_change';
  note?: string;
  previousStatus?: string;
  nextStatus?: string;
  previousPriceXof?: number;
  nextPriceXof?: number;
  createdAt?: string | null;
}

export interface MerchantSubscriptionSummary {
  subscription: MerchantSubscription | null;
  access: {
    allowed: boolean;
    state: MerchantAccessState;
    daysRemaining: number;
    isTrial: boolean;
    expiresAtMs: number | null;
  };
  priceXof: number;
  currency: 'XOF';
  durationDays: number;
  trialDurationDays: number;
  lastPayment: SubscriptionPayment | null;
  waveConfigured: boolean;
}

export interface PlatformSettings {
  commissionRate: number;
  subscriptionAmountXof?: number;
  freeLaunchMode?: boolean;
  wavePaymentsEnabled?: boolean;
  seeded?: boolean;
  updatedBy?: string;
  updatedAt?: unknown;
}

export const DEFAULT_FREE_LAUNCH_MODE = true;
export const DEFAULT_WAVE_PAYMENTS_ENABLED = false;

export type ServiceCategory =
  | 'Maçonnerie'
  | 'Plomberie'
  | 'Installation Canal+'
  | 'Ménage'
  | 'Électricité'
  | 'Autre';

export const SERVICE_CATEGORIES: ServiceCategory[] = [
  'Maçonnerie',
  'Plomberie',
  'Installation Canal+',
  'Ménage',
  'Électricité',
  'Autre',
];

export const MAX_SERVICE_POSTERS = 3;

export interface ServiceListing {
  id: string;
  ownerId: string;
  ownerName: string;
  title: string;
  category: ServiceCategory;
  description: string;
  phone: string;
  city: string;
  quartier?: string;
  posterUrls: string[];
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ServiceAccount {
  uid: string;
  name: string;
  phone: string;
  quartier: string;
  city?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type GrandeBoutiqueCategory =
  | 'Supermarché'
  | 'Restauration rapide'
  | 'Mode & Retail'
  | 'Électronique & Télécom'
  | 'Pharmacie & Santé'
  | 'Services & Banque'
  | 'Autre';

export const GRANDE_BOUTIQUE_CATEGORIES: GrandeBoutiqueCategory[] = [
  'Supermarché',
  'Restauration rapide',
  'Mode & Retail',
  'Électronique & Télécom',
  'Pharmacie & Santé',
  'Services & Banque',
  'Autre',
];

export interface GrandeBoutique {
  id: string;
  name: string;
  category: GrandeBoutiqueCategory;
  description: string;
  logoUrl?: string;
  bannerUrl?: string;
  websiteUrl?: string;
  phone?: string;
  city: string;
  address?: string;
  openingHours?: string;
  isActive: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}
