import type { MetadataRoute } from 'next';

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: 'https://farm.sthirvaa.com/', changeFrequency: 'weekly', priority: 1 },
    { url: 'https://farm.sthirvaa.com/visit', changeFrequency: 'monthly', priority: 0.8 },
  ];
}
