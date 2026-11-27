import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { getAllContent } from '@/lib/content';
import { getSite } from '@/lib/site';

export async function GET(context: APIContext) {
  const site = getSite();
  const items = await getAllContent();

  return rss({
    title: site.title,
    description: site.description,
    site: context.site ?? 'https://example.com',
    trailingSlash: false,
    customData: '<language>zh-cn</language>',
    items: items.slice(0, 20).map((item) => ({
      title: item.title,
      description: item.excerpt,
      pubDate: item.publishedAt,
      link: item.href,
    })),
  });
}
