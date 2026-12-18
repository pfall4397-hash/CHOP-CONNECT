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
];
