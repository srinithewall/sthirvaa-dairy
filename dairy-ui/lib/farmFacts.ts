// Public farm facts, shared by the Visit us modal and the /visit page.
// Copied from the business facts sheet; keep identical to the Google and Bing listings.

export const GREEN = '#1B4332';
export const GOLD = '#C5A059';
export const CREAM = '#FAF7F0';

// Orders go to the ekart shop (its own app). Local dev: ekart UI on :8007.
export const SHOP_URL = process.env.NEXT_PUBLIC_SHOP_URL
  || (process.env.NODE_ENV === 'development' ? 'http://localhost:8007/shop' : 'https://ekart.sthirvaa.com/shop');

export const MILKS = ['A2A2 milk', 'Buffalo milk', 'Fresh cow milk'];

export const FARM = {
  name: 'Sthirvaa Farms',
  hours: 'Open every day, 7:00 AM – 5:30 PM',
  addressLines: ['Sugulamma Temple Road, behind HRS Store', 'Halasahalli, Hoskote, Karnataka 562114'],
  whatsapp: 'https://wa.me/918431182353',
  directions: 'https://maps.google.com/?q=13.0932112,77.8354828',
  intro:
    'A working farm in Halasahalli, Hoskote (Bengaluru Rural). We raise our own dairy herd and sell fresh milk and country eggs at the farm. Pickup at the farm only — no delivery yet.',
};
