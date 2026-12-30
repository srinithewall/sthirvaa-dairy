import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        // App screens need a login; keep them out of search results
        disallow: [
          '/login', '/dashboard', '/shop', '/checkout', '/orders', '/admin', '/api/',
          '/activities', '/bank', '/efficiency', '/feeds', '/herds', '/inventory', '/invoices',
          '/ledger', '/production', '/reports', '/sales', '/staff', '/store',
          '/my-milk', '/shed', '/treatments', '/farm',
        ],
      },
    ],
    sitemap: 'https://farm.sthirvaa.com/sitemap.xml',
  };
}
