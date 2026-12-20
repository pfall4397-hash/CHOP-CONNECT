// Verification Suite for Dirty Dozen Security Invariants (SHOP CONNECT)
export interface SecurityTestCase {
  id: string;
  name: string;
  collection: string;
  operation: 'create' | 'update' | 'get' | 'list';
  expectedOutcome: 'PERMISSION_DENIED';
  payload?: Record<string, unknown>;
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 'DD-01',
    name: 'Self-Assigned Admin Role on User Registration',
    collection: 'users/attacker',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    payload: { uid: 'attacker', displayName: 'Evil', role: 'admin' },
  },
  {
    id: 'DD-02',
    name: 'User PII Scraping Across Accounts',
    collection: 'users/victim',
    operation: 'get',
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    name: 'Cross-Merchant Shop Hijacking',
    collection: 'shops/shop_1',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    payload: { name: 'Hijacked Shop' },
  },
  {
    id: 'DD-04',
    name: 'Merchant Self-Verification Flag Injection',
    collection: 'shops/shop_2',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    payload: { id: 'shop_2', ownerId: 'merchant_1', isVerified: true },
  },
  {
    id: 'DD-05',
    name: 'Orphaned Product Without Owned Shop',
    collection: 'products/prod_evil',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    payload: { id: 'prod_evil', shopId: 'nonexistent_shop', ownerId: 'attacker' },
  },
  {
    id: 'DD-06',
    name: 'Unbounded 1.5KB Document ID Poisoning',
    collection: `products/${'x'.repeat(1500)}`,
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    name: 'Client-Backdated Order Timestamp Forgery',
    collection: 'orders/ord_1',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
  },
  {
    id: 'DD-08',
    name: 'Shadow Ghost Field Update on Product',
    collection: 'products/prod_1',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    payload: { title: 'Updated', secretAdminOverride: true },
  },
  {
    id: 'DD-09',
    name: 'Unverified Admin Email Spoofing',
    collection: 'platformSettings/global',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    payload: { commissionRate: 0 },
  },
  {
    id: 'DD-10',
    name: 'Third-Party Order Eavesdropping',
    collection: 'orders/ord_1',
    operation: 'get',
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    name: 'Unauthorized Private Chat Intrusion',
    collection: 'conversations/conv_1/messages/msg_1',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    payload: { senderId: 'intruder', type: 'text', text: 'Hi' },
  },
  {
    id: 'DD-12',
    name: 'Terminal Refunded Order Reopening',
    collection: 'orders/ord_refunded',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    payload: { orderStatus: 'confirmed' },
  },
  {
    id: 'DD-13',
    name: 'Merchant Self-Activating Subscription Status',
    collection: 'merchantSubscriptions/merchant_1',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    payload: { status: 'active', expiresAt: '2099-01-01T00:00:00Z' },
  },
  {
    id: 'DD-14',
    name: 'Merchant Forging Subscription Payment Record',
    collection: 'subscriptionPayments/subpay_fake',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    payload: { merchantId: 'merchant_1', amount: 5000, currency: 'XOF', status: 'succeeded' },
  },
  {
    id: 'DD-15',
    name: 'Merchant Resetting 7-Day Free Trial Lock',
    collection: 'merchantTrials/hash_merchant_1',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    payload: { hasUsedTrial: false },
  },
  {
    id: 'DD-16',
    name: 'Merchant Reading Other Merchant Subscription',
    collection: 'merchantSubscriptions/merchant_2',
    operation: 'get',
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-17',
    name: 'Expired Merchant Publishing New Product',
    collection: 'products/prod_expired',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    payload: { ownerId: 'merchant_expired', shopId: 'shop_expired', title: 'Blocked', price: 1000 },
  },
  {
    id: 'DD-18',
    name: 'Client Creating Shop Or Selling Product',
    collection: 'shops/shop_client',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    payload: { id: 'shop_client', ownerId: 'client_1', name: 'Client Shop' },
  },
  {
    id: 'DD-19',
    name: 'Non-Admin Writing Subscription Audit Log',
    collection: 'subscriptionAuditLogs/log_fake',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    payload: { merchantId: 'merchant_1', action: 'activate' },
  },
  {
    id: 'DD-20',
    name: 'Buyer Placing Order Against Suspended/Expired Shop',
    collection: 'orders/ord_expired_shop',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    payload: { shopId: 'shop_expired', shopOwnerId: 'merchant_expired', orderStatus: 'pending' },
  },
];

