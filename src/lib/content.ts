import { getCollection, type CollectionEntry } from 'astro:content';

/**
 * 内容逻辑层 —— 排序 / 置顶 / 分页 / 活动位 / 归一化的唯一实现处。
 * 页面里禁止自己写 .sort()，一律调用这里的函数。
 * 规则来源：CLAUDE.md 第 7 节。
 */

export type BookStatus = 'want' | 'reading' | 'finished' | 'dropped';
export type PostType = 'cross' | 'booklist' | 'annual';
export type ContentKind = 'book' | 'post';

export interface ContentItem {
  kind: ContentKind;
  /** 文件名（不含扩展名），即 slug */
  id: string;
  href: string;
  title: string;
  /** 书名下的作者，或文章的类型名 */
  subtitle: string;
  excerpt: string;
  publishedAt: Date;
  isPinned: boolean;
  /** 1 = 首屏主位，2/3 = 次级置顶 */
  pinRank?: number;
  rating?: number;
  status?: BookStatus;
  progress?: number;
  category?: string;
  postType?: PostType;
  relatedBooks?: string[];
  isFeatured?: boolean;
  featuredOrder?: number;
}

export const POST_TYPE_LABEL: Record<PostType, string> = {
  cross: '跨书笔记',
  booklist: '书单',
  annual: '年度总结',
};

export const STATUS_LABEL: Record<BookStatus, string> = {
  want: '想读',
  reading: '在读',
  finished: '读完',
  dropped: '弃读',
};

/** 内容量决定置顶库存上限：<10 → 1；10–29 → 2；≥30 → 3 */
export function pinnedLimit(total: number): number {
  if (total < 10) return 1;
  if (total < 30) return 2;
  return 3;
}

/** 草稿只在开发环境可见，不进正式构建产物 */
function visible<T extends { data: { draft: boolean } }>(entries: T[]): T[] {
  return import.meta.env.PROD ? entries.filter((e) => !e.data.draft) : entries;
}

function toBook(entry: CollectionEntry<'books'>): ContentItem {
  const d = entry.data;
  return {
    kind: 'book',
    id: entry.id,
    href: `/books/${entry.id}`,
    title: d.title,
    subtitle: d.author,
    excerpt: d.excerpt,
    publishedAt: d.publishedAt,
    isPinned: d.isPinned,
    rating: d.rating,
    status: d.status,
    progress: d.progress,
    category: d.category,
    isFeatured: d.isFeatured,
    featuredOrder: d.featuredOrder,
  };
}

function toPost(entry: CollectionEntry<'posts'>): ContentItem {
  const d = entry.data;
  return {
    kind: 'post',
    id: entry.id,
    href: `/posts/${entry.id}`,
    title: d.title,
    subtitle: POST_TYPE_LABEL[d.type],
    excerpt: d.excerpt,
    publishedAt: d.publishedAt,
    isPinned: d.isPinned,
    postType: d.type,
    relatedBooks: d.relatedBooks,
  };
}

const byPublishedDesc = (a: ContentItem, b: ContentItem) =>
  b.publishedAt.getTime() - a.publishedAt.getTime();

/** 全部内容（书 + 文章），按发布时间倒序 */
export async function getAllContent(): Promise<ContentItem[]> {
  const [books, posts] = await Promise.all([
    getCollection('books', (e) => !import.meta.env.PROD || !e.data.draft),
    getCollection('posts', (e) => !import.meta.env.PROD || !e.data.draft),
  ]);

  return [...books.map(toBook), ...posts.map(toPost)].sort(byPublishedDesc);
}

export interface HomeData {
  mainPin: ContentItem | null;
  /** 时间流候选（已排除主位），页面取前 4 条，第 4 条在移动端隐藏 */
  timeline: ContentItem[];
  pinnedLimit: number;
}

/**
 * 首页数据。
 * 规则：主位只渲染 1 条（置顶中最新者）；其余置顶不占主位，按时间流正常排序。
 */
export async function getHomeData(): Promise<HomeData> {
  const all = await getAllContent();
  const limit = pinnedLimit(all.length);
  const effectivePins = all.filter((i) => i.isPinned).slice(0, limit);

  const mainPin = effectivePins[0] ?? null;
  if (mainPin) mainPin.pinRank = 1;

  const subPins = effectivePins.slice(1);
  subPins.forEach((item, idx) => {
    item.pinRank = idx + 2;
  });

  const timeline = all.filter((i) => i !== mainPin);

  return { mainPin, timeline, pinnedLimit: limit };
}

export interface Page<T> {
  items: T[];
  current: number;
  totalPages: number;
  total: number;
}

export function paginate<T>(items: T[], page: number, perPage = 12): Page<T> {
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const current = Math.min(Math.max(1, page), totalPages);
  const start = (current - 1) * perPage;

  return { items: items.slice(start, start + perPage), current, totalPages, total };
}

/** 书库：推荐位优先（按 featuredOrder），其余按发布时间倒序 */
export async function getBookEntries(): Promise<CollectionEntry<'books'>[]> {
  const books = visible(await getCollection('books'));
  return books.sort((a, b) => {
    const fa = a.data.isFeatured ? 0 : 1;
    const fb = b.data.isFeatured ? 0 : 1;
    if (fa !== fb) return fa - fb;
    if (fa === 0) {
      const oa = a.data.featuredOrder ?? 999;
      const ob = b.data.featuredOrder ?? 999;
      if (oa !== ob) return oa - ob;
    }
    return b.data.publishedAt.getTime() - a.data.publishedAt.getTime();
  });
}

/** 活动位：按配置的 slug 取一篇文章，找不到返回 null（页面据此不渲染区块） */
export async function getFeaturePost(
  slug: string | undefined
): Promise<CollectionEntry<'posts'> | null> {
  if (!slug) return null;
  const posts = visible(await getCollection('posts'));
  return posts.find((p) => p.id === slug) ?? null;
}

/** 同作者的其他书（用于书详情页底部内链） */
export async function getSameAuthorBooks(
  author: string,
  excludeId: string
): Promise<CollectionEntry<'books'>[]> {
  const books = visible(await getCollection('books'));
  return books
    .filter((b) => b.data.author === author && b.id !== excludeId)
    .sort((a, b) => b.data.publishedAt.getTime() - a.data.publishedAt.getTime());
}

/** 按 slug 批量取书（书单、跨书笔记用） */
export async function getBooksBySlugs(
  slugs: string[]
): Promise<Map<string, CollectionEntry<'books'>>> {
  const books = visible(await getCollection('books'));
  const map = new Map<string, CollectionEntry<'books'>>();
  for (const slug of slugs) {
    const found = books.find((b) => b.id === slug);
    if (found) map.set(slug, found);
  }
  return map;
}

/** 全站内容计数（关于我页 / 构建期清单用） */
export async function getStats() {
  const all = await getAllContent();
  return {
    total: all.length,
    books: all.filter((i) => i.kind === 'book').length,
    posts: all.filter((i) => i.kind === 'post').length,
    finished: all.filter((i) => i.status === 'finished').length,
    reading: all.filter((i) => i.status === 'reading').length,
  };
}
