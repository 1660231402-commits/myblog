import fs from 'node:fs';
import path from 'node:path';
import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';

/**
 * 构建期生成检索索引（纯静态，无服务端）。
 * 取标题、作者、摘要与正文前 1500 字，供前端做包含匹配。
 */

/** 正文优先取 entry.body；缺失时回退读文件，保证索引里一定有正文 */
function bodyOf(collection: 'books' | 'posts', id: string, body?: string): string {
  if (body) return body;
  try {
    const file = path.join(process.cwd(), 'content', collection, `${id}.md`);
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

export const GET: APIRoute = async () => {
  const [books, posts] = await Promise.all([getCollection('books'), getCollection('posts')]);
  const visible = <T extends { data: { draft: boolean } }>(list: T[]) =>
    import.meta.env.PROD ? list.filter((e) => !e.data.draft) : list;

  const entries = [
    ...visible(books).map((b) => {
      const raw = (b as { body?: string }).body;
      return {
        kind: 'book' as const,
        href: `/books/${b.id}`,
        title: b.data.title,
        subtitle: b.data.author,
        excerpt: b.data.excerpt,
        date: b.data.publishedAt.toISOString().slice(0, 10),
        text: [
          b.data.title,
          b.data.author,
          b.data.category ?? '',
          b.data.excerpt,
          bodyOf('books', b.id, raw).slice(0, 1500),
        ].join(' '),
      };
    }),
    ...visible(posts).map((p) => {
      const raw = (p as { body?: string }).body;
      return {
        kind: 'post' as const,
        href: `/posts/${p.id}`,
        title: p.data.title,
        subtitle: p.data.excerpt,
        excerpt: p.data.excerpt,
        date: p.data.publishedAt.toISOString().slice(0, 10),
        text: [
          p.data.title,
          p.data.excerpt,
          bodyOf('posts', p.id, raw).slice(0, 1500),
        ].join(' '),
      };
    }),
  ];

  return new Response(JSON.stringify(entries), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
