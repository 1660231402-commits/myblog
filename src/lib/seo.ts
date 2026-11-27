import type { SiteConfig } from './site';

export interface SeoInput {
  title?: string;
  description?: string;
  image?: string;
  type?: 'website' | 'article';
  publishedAt?: Date;
}

export interface SeoMeta {
  title: string;
  description: string;
  image: string;
  type: 'website' | 'article';
  publishedAt?: Date;
}

/** 统一生成 title / description / og 信息，页面里只负责拼标签 */
export function buildSeo(input: SeoInput, site: SiteConfig): SeoMeta {
  return {
    title: input.title ? `${input.title} · ${site.title}` : site.title,
    description: input.description?.trim() || site.description,
    image: input.image || site.ogImage,
    type: input.type ?? 'website',
    publishedAt: input.publishedAt,
  };
}

/** 书详情的结构化数据 */
export function bookJsonLd(params: {
  url: string;
  title: string;
  author: string;
  rating?: number;
  publishedAt: Date;
  site: SiteConfig;
}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Review',
    itemReviewed: {
      '@type': 'Book',
      name: params.title,
      author: { '@type': 'Person', name: params.author },
    },
    reviewRating: params.rating
      ? { '@type': 'Rating', ratingValue: params.rating, bestRating: 5 }
      : undefined,
    datePublished: params.publishedAt.toISOString(),
    url: params.url,
    author: { '@type': 'Person', name: params.site.author || params.site.title },
  };
}

/** 文章的 BlogPosting 结构化数据 */
export function postJsonLd(params: {
  url: string;
  title: string;
  description: string;
  publishedAt: Date;
  site: SiteConfig;
}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: params.title,
    description: params.description,
    datePublished: params.publishedAt.toISOString(),
    url: params.url,
    author: { '@type': 'Person', name: params.site.author || params.site.title },
  };
}
