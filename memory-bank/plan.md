# 读书博客 · 整体实现方案

| 项目 | 内容 |
| --- | --- |
| 文档 | memory-bank/plan.md |
| 对应需求 | [PRD.md](../PRD.md) v0.3 |
| 更新日期 | 2026-11-26 |
| 状态 | 待开工（M1 技术方案已定稿） |

---

## 0. 一句话总览

这套东西的本质是：**没有"服务器"和"数据库"，只有一堆存着笔记的文本文件。每次把文件存进仓库，机器自动把这堆文件"烤"成一堆现成的网页，访客来了直接拿网页。**

这个"烤"的过程叫**静态生成**。好处是快、便宜、不会挂；代价是后台不再是活的，只能编辑文件。

核心取舍：
- **换来**：零运维、零月费、内容永久属于自己、访问快。
- **代价**：发文是填表改文件而非点按钮；数据要去第三方统计看；点赞这类互动做不了太重。

---

## 1. 技术选型

| 层 | 选什么 | 为什么是它 |
| --- | --- | --- |
| 建站框架 | **Astro** | 专为内容站设计，默认不打包 JS，输出静态 HTML，SEO 与 LCP 天然占优。Next.js 更适合有登录、有实时数据的应用，本站用不上 |
| 内容格式 | **Markdown + YAML 头** | 一篇笔记 = 一个 `.md` 文件，正文 Markdown，文件头写书名/作者/评分。Obsidian 可直接编辑 |
| 内容校验 | **Zod**（Astro Content Collections） | 相当于"表头校验"：字段错、类型错、日期格式错 → 构建直接失败，脏数据上不了线 |
| 后台 | **Keystatic** | Git 型 CMS，后台是网页表单，保存即一次 Git 提交。可与 Astro 共用同一份 schema，不用写两遍 |
| 样式 | **Tailwind CSS** | 极简黑白灰风格易落地，不必维护大量 CSS 文件 |
| 检索 | **Pagefind** | 构建时自动生成检索索引，纯前端查询，无需服务器，支持中文 |
| 统计 | **Umami Cloud**（备选百度统计） | 按 IP 去重算 UV，轻量、无 Cookie 弹窗、免费额度够用；国内速度敏感可换百度统计 |
| 托管 | **Cloudflare Pages** | 免费、push 自动构建、每条分支自动生成预览地址（正好用于草稿预览） |
| 代码托管 | **GitHub** | 内容即仓库文件，备份、回滚、迁移全靠它 |

### 1.1 CMS 登录：分两步走，不要一上来搞 OAuth

| 阶段 | 做法 | 说明 |
| --- | --- | --- |
| M1 | Keystatic **本地模式** | 电脑上 `npm run dev`，访问 `localhost:4321/keystatic` 即后台，填表保存改本地文件，再 `git push` 上线。零配置、零登录 |
| M2（可选） | 接 GitHub OAuth | 变成线上后台，支持手机/异地发文。需配 GitHub App 与环境变量 |

> 理由：登录只服务自己一个人，为"优雅"在第一周卡在 OAuth 上不值得。

---

## 2. 架构规范（写代码时守住这 5 条）

1. **内容与展示彻底分离**：`content/` 只放笔记，`src/` 只放页面与样式。改版式不碰内容，改内容不碰代码。
2. **Schema 单一来源**：所有字段定义只在 `src/content.config.ts` 写一次，构建校验与后台表单都认它。加字段只改这一处。
3. **默认全静态，只有后台一处动态**：除 `/keystatic` 走服务端，其余页面全部构建期生成。
4. **排序与置顶逻辑集中一处**：统一在 `src/lib/content.ts` 实现"按 `publishedAt` 倒序、编辑不改时间、置顶取最新一条"。页面只调函数，不各写一遍，否则三个列表会排出三种顺序。
5. **URL 上线后不改**：slug 即文件名，定死。改名必须加 301，否则搜索引擎旧链接全废。

---

## 3. 项目目录结构

```
myblog/
├── content/                       ← 内容区，CMS 编辑的就是这里
│   ├── books/
│   │   ├── sapiens.md             ← 一本书 = 一个文件 = 一篇笔记
│   │   └── thinking-fast-slow.md
│   ├── posts/
│   │   ├── 2026-reading-list.md   ← 书单
│   │   └── 2026-annual-review.md  ← 年度总结
│   └── site.yml                   ← 站点配置：关于我、活动位、组件开关
│
├── public/
│   ├── og-default.png             ← 默认分享图
│   └── robots.txt
│
├── src/
│   ├── content.config.ts          ← ★ 内容 Schema（唯一来源）
│   ├── keystatic.config.tsx       ← 后台表单定义
│   │
│   ├── layouts/
│   │   ├── Base.astro             ← 全站骨架：head、导航、页脚、皮肤变量
│   │   └── Article.astro          ← 阅读页骨架：限宽 720、字号档位、进度条
│   │
│   ├── components/
│   │   ├── ui/                    ← Card / Rating / StatusBadge / Pagination / ThemeToggle
│   │   ├── content/               ← BookCard / PostCard / Booklist / Toc
│   │   └── widgets/               ← PinnedHero / FeatureSlot / ReaderControls / Pet
│   │
│   ├── lib/
│   │   ├── content.ts             ← ★ 排序、置顶、分页、活动位取值
│   │   ├── seo.ts                 ← title / description / OG / JSON-LD
│   │   └── theme.ts               ← 皮肤与字号本地记忆
│   │
│   ├── pages/                     ← 路由（见第 4 节）
│   └── styles/global.css          ← 设计 token：颜色、字号、间距、断点
│
├── astro.config.mjs
├── tailwind.config.mjs
├── package.json
└── README.md
```

---

## 4. 路由设计

| 路径 | 页面 | 渲染方式 |
| --- | --- | --- |
| `/` | 首页：置顶 1 条 + 时间流 3–4 条 + 活动位 | 静态 |
| `/notes`、`/notes/2`… | 全量列表，每页 12 条 | 静态分页 |
| `/books` | 书库：6 本推荐置顶，其余按时间倒序 | 静态 |
| `/books/{slug}` | 书详情 = 书目信息 + 读书笔记正文 | 静态 |
| `/posts/{slug}` | 文章：跨书笔记 / 书单 / 年度总结 | 静态 |
| `/search` | 站内检索 | 静态页 + 前端查索引 |
| `/about` | 关于我 | 静态 |
| `/rss.xml` | RSS 最近 20 条 | 静态 |
| `/sitemap-index.xml` | 站点地图 | 静态 |
| `/keystatic` | 博客后台 | **唯一走服务端** |
| `/404` | 兜底页 | 静态 |

两个刻意的设计：

- **分页用 `/notes/2` 而非 `?page=2`**：搜索引擎认前者。
- **书详情与笔记详情是同一个页面**：一本书只有一篇笔记，拆两页无意义。

---

## 5. 内容 Schema（没有数据库，但有结构约定）

通俗讲：**数据库的活被"文件头 + 校验规则"接管了。** 每篇笔记开头一段 YAML，像快递面单，写清书名、几分、读没读完、什么时候发。Zod 是检查面单填得对不对的关卡，填错即构建失败。

### 5.1 书籍 `content/books/{slug}.md`

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `title` | 文本 | 是 | 书名 |
| `author` | 文本 | 是 | 作者 |
| `category` | 文本 | 否 | 分类，本期不展示，留作扩展 |
| `rating` | 数字 0–5 | 否 | 评分，空着不显示 |
| `status` | 枚举 | 是 | `want` 想读 / `reading` 在读 / `finished` 读完 / `dropped` 弃读 |
| `progress` | 0–100 | 否 | 仅"在读"时手填 |
| `isPinned` | 布尔 | 否 | 是否置顶 |
| `isFeatured` | 布尔 | 否 | 是否进书库 6 本推荐位 |
| `featuredOrder` | 数字 | 否 | 推荐位排序 |
| `publishedAt` | 日期 | 是 | 发布时间，**改内容不动它** |
| `excerpt` | 文本 ≤140 | 是 | 摘要，供卡片与搜索结果 |

文件正文 = 这篇读书笔记。

### 5.2 文章 `content/posts/{slug}.md`

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `title` | 文本 | 是 | 标题 |
| `type` | 枚举 | 是 | `cross` 跨书笔记 / `booklist` 书单 / `annual` 年度总结 |
| `relatedBooks` | 数组 | 否 | 关联书 slug，用于内链 |
| `items` | 数组 | 仅书单 | 每条 = 一本书 + 一句推荐语（`book_slug` + `blurb`） |
| `isPinned` | 布尔 | 否 | 是否置顶 |
| `publishedAt` | 日期 | 是 | 发布时间 |
| `excerpt` | 文本 ≤140 | 是 | 摘要 |

### 5.3 站点配置 `content/site.yml`

站点标题、描述、关于我内容、默认皮肤、组件开关（互动/萌宠）、两个活动位各放哪篇内容、默认分享图。

### 5.4 校验规则（真实可用）

```ts
// src/content.config.ts
import { defineCollection, z } from 'astro:content';

const books = defineCollection({
  type: 'content',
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
  }),
});

const posts = defineCollection({
  type: 'content',
  schema: z.object({
    title: z.string(),
    type: z.enum(['cross', 'booklist', 'annual']),
    relatedBooks: z.array(z.string()).default([]),
    items: z
      .array(z.object({ book_slug: z.string(), blurb: z.string() }))
      .default([]),
    isPinned: z.boolean().default(false),
    publishedAt: z.coerce.date(),
    excerpt: z.string().max(140),
  }),
});

export const collections = { books, posts };
```

### 5.5 派生数据（构建时生成，不落盘存储）

内容清单（各类型条数）、检索索引、sitemap、RSS。

---

## 6. 实现步骤（每步做完都能看见东西）

| 步 | 做什么 | 做完能看到 |
| --- | --- | --- |
| 1 | 初始化 Astro + Tailwind + TypeScript | 白底 Hello 页面跑起来 |
| 2 | 写 `content.config.ts`，手造 3 本假书 + 1 篇书单 | 构建不报错；字段填错会红字报错 |
| 3 | 做 `Base.astro` + 设计 token（黑白灰、字号、断点） | 版式骨架：导航、页脚、留白 |
| 4 | 做书详情页 `/books/[slug]` + 阅读器（字号档、背景、位置记忆） | **能完整读一篇笔记**，全站主路径成立 |
| 5 | 做 `lib/content.ts` 排序规则 + 首页（置顶 1 条 + 3/4 条） | 首页顺序正确；改旧笔记不往前跳 |
| 6 | 做 `/notes` 分页 + `/books` 书库（6 本推荐） | 能翻页、能浏览全部书 |
| 7 | 接 Pagefind，做 `/search` | 搜书名、作者、正文都能命中 |
| 8 | 做 SEO：title/description、OG、sitemap、RSS、结构化数据 | 分享出去有卡片；搜索结果有摘要 |
| 9 | 接 Keystatic 后台（先本地模式）+ 预览 | 填表就能发一篇；预览链接不被收录 |
| 10 | 接统计、皮肤、互动、（M3）萌宠 | 能看到每天多少个 IP 来访 |
| 11 | 部署上线 | 域名可访问；push 后自动更新 |

**顺序的理由**：

- 第 4 步先做"读"而不是"写"，因为站点价值在阅读页。
- 第 5、6 步的排序规则一旦写错，后面所有列表都会歪，所以放在页面铺开之前。

---

## 7. 部署方案

```
本地写 md → git push → GitHub → Cloudflare Pages 自动构建 → 全球 CDN 分发
```

| 项 | 方案 |
| --- | --- |
| 构建触发 | push 到 main 自动构建发布；开分支自动生成独立预览地址（草稿预览靠这个，天然 `noindex`） |
| 域名 | 自有域名绑定 Cloudflare，开 CDN 与自动 HTTPS |
| 环境变量 | 统计站点 ID；将来接 GitHub OAuth 时放 client id / secret |
| 成本 | 域名约 60 元/年，其余 0 |
| 备份 | 内容全在 GitHub，天然多版本；每月再导出一次 zip 到本地 |

### 7.1 国内访问的现实问题

读者在国内、托管在海外，Cloudflare / Vercel 在国内速度不稳，偶尔会慢。两个解法：

| 方案 | 说明 |
| --- | --- |
| 先上线再观察 | Cloudflare 够用就先用，成本 0；先验证这件事值不值得继续 |
| 速度不行再迁 | 换阿里云 OSS + CDN，速度快，但**域名必须备案**（政策要求，约 1–2 周） |

**建议**：先走 Cloudflare 免费上线，把内容与功能跑通；等真有读者抱怨慢，再花时间备案迁移。

---

## 8. 与 PRD 的对应关系

| PRD 条目 | 本方案落点 |
| --- | --- |
| F-01 首页（置顶 1 + 时间流 3–4） | `/` + `lib/content.ts` 的置顶/排序函数 |
| F-02 全量列表分页 | `/notes`、`/notes/[page]` |
| F-03 书库（6 本推荐） | `/books` + `isFeatured` |
| F-04 书详情 | `/books/[slug]` |
| F-05 文章（三类） | `/posts/[slug]` + `type` 枚举 |
| F-06 关于我 | `/about` + `site.yml` |
| F-07 编辑不改排序时间 | `publishedAt` 与文件修改时间分离 |
| F-10 检索 | Pagefind |
| F-11 分享卡 | `lib/seo.ts` 输出 OG |
| C-04 草稿预览 | 分支预览部署 + `noindex` |
| C-05 删除恢复 | Git 历史回滚 |
| 访问统计 | Umami Cloud，按 IP 去重 |

---

## 9. 待确认

| 编号 | 事项 | 影响 |
| --- | --- | --- |
| Q18 | CMS 最终选型（本方案主推 Keystatic，备选 Decap） | 决定后台体验与 OAuth 复杂度 |
| Q19 | 托管平台（本方案主推 Cloudflare Pages，备选 Vercel / Netlify） | 决定预览机制与构建触发方式 |
| Q7 | 互动数据形态（第三方轻量服务 or 仅前端即时反馈） | 只影响 M2，不阻塞 M1 |

---

*本方案与 [PRD.md](../PRD.md) v0.3 对齐。开工前只需确认 Q18 / Q19，其余可在实现过程中收敛。*
