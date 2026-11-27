import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

export interface SiteConfig {
  title: string;
  description: string;
  author: string;
  defaultTheme: 'light' | 'sepia' | 'dark';
  components: {
    interaction: boolean;
    pet: boolean;
  };
  featureSlots: {
    home?: string;
    books?: string;
  };
  ogImage: string;
  statsId?: string;
}

const DEFAULTS: SiteConfig = {
  title: '读书笔记',
  description: '一个人读过的书，和一些不太客气的想法',
  author: '',
  defaultTheme: 'light',
  components: { interaction: true, pet: false },
  featureSlots: { home: '', books: '' },
  ogImage: '/og-default.png',
  statsId: '',
};

let cached: SiteConfig | null = null;

/**
 * 读取 content/site.yml。
 * 构建期读一次并缓存；dev 下不缓存，便于改完刷新即见效。
 */
export function getSite(): SiteConfig {
  if (import.meta.env.PROD && cached) return cached;

  const file = path.join(process.cwd(), 'content', 'site.yml');
  let parsed: Record<string, unknown> = {};

  try {
    parsed = (YAML.parse(fs.readFileSync(file, 'utf8')) ?? {}) as Record<string, unknown>;
  } catch {
    parsed = {};
  }

  const parsedComponents = (parsed.components ?? {}) as Partial<SiteConfig['components']>;
  const parsedSlots = (parsed.featureSlots ?? {}) as Partial<SiteConfig['featureSlots']>;
  const parsedTheme = parsed.defaultTheme as SiteConfig['defaultTheme'] | undefined;

  const site: SiteConfig = {
    title: (parsed.title as string) || DEFAULTS.title,
    description: (parsed.description as string) || DEFAULTS.description,
    author: (parsed.author as string) || DEFAULTS.author,
    defaultTheme:
      parsedTheme === 'sepia' || parsedTheme === 'dark' || parsedTheme === 'light'
        ? parsedTheme
        : DEFAULTS.defaultTheme,
    components: { ...DEFAULTS.components, ...parsedComponents },
    featureSlots: { ...DEFAULTS.featureSlots, ...parsedSlots },
    ogImage: (parsed.ogImage as string) || DEFAULTS.ogImage,
    statsId: (parsed.statsId as string) || '',
  };

  if (import.meta.env.PROD) cached = site;
  return site;
}
