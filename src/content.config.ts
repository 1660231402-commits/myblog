import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

/**
 * 内容 Schema —— 唯一来源。
 * 新增字段：先改这里，再改 src/components 与（未来的）CMS 表单。
 * 命名统一 camelCase，唯一例外是书单条目的 book_slug。
 */

const books = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './content/books' }),
  schema: z.object({
    title: z.string(),
    author: z.string(),
    category: z.string().optional(),
    rating: z.number().min(0).max(5).optional(),
    status: z.enum(['want', 'reading', 'finished', 'dropped']),
    progress: z.number().min(0).max(100).default(0),
    isPinned: z.boolean().default(false),
    isFeatured: z.boolean().default(false),
    featuredOrder: z.number().optional(),
    publishedAt: z.coerce.date(),
    excerpt: z.string().max(140),
    draft: z.boolean().default(false),
  }),
});

const posts = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './content/posts' }),
  schema: z.object({
    title: z.string(),
    type: z.enum(['cross', 'booklist', 'annual']),
    relatedBooks: z.array(z.string()).default([]),
    items: z
      .array(
        z.object({
          book_slug: z.string(),
          blurb: z.string(),
        })
      )
      .default([]),
    isPinned: z.boolean().default(false),
    publishedAt: z.coerce.date(),
    excerpt: z.string().max(140),
    draft: z.boolean().default(false),
  }),
});

export const collections = { books, posts };
