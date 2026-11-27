import { defineConfig } from 'astro/config';
import tailwind from '@astrojs/tailwind';
import sitemap from '@astrojs/sitemap';

// 部署前把 site 改成你的真实域名，sitemap / RSS / OG 都依赖它
export default defineConfig({
  site: 'https://reading-blog.pages.dev',
  trailingSlash: 'ignore',
  // 后台保存后会用 ASTRO_OUT_DIR=dist-next 先构建到临时目录，再整体换上来，
  // 这样重建那十几秒里前台仍然访问旧的 dist，不会整站 502。
  outDir: process.env.ASTRO_OUT_DIR || './dist',
  integrations: [
    tailwind({ applyBaseStyles: false }),
    sitemap({
      filter: (page) => !page.includes('/keystatic'),
    }),
  ],
  markdown: {
    shikiConfig: { theme: 'github-light', wrap: true },
  },
  build: {
    format: 'directory',
  },
});
