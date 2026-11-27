# CLAUDE.md

本文件是给 AI 编码助手（以及未来的自己）看的项目工作说明。**动手前先读完本文件和 `memory-bank/plan.md`。**

---

## 1. 项目是什么

个人读书笔记博客。博主一个人写、一个人维护，靠内容沉淀和社媒导流获得读者。

技术形态：**静态前台 + 自建 Node 后台**。

- 前台：Astro 构建期生成的静态 HTML，由 Node 服务托管（SEO 不受影响）。
- 后台：`server/index.mjs` 提供账号密码登录、会话、内容读写 API，保存后自动重新构建前台。
- 内容：Git 仓库里的 Markdown 文件，没有数据库。
- 后台界面：`admin/` 里的 Decap CMS 静态包（只当 UI 用），它的读写全部打到同源 `/api/v1`。

- 需求文档：`PRD.md`（v0.5）
- 技术方案：`memory-bank/plan.md`

> 当前状态：M1 主体完成，后台已从"GitHub OAuth + 本地代理"改为"账号密码 + 自建服务"。视觉改为暖纸 + 全衬线。「关于」页已按需求删除。

---

## 2. 技术栈

| 层 | 选型 | 备注 |
| --- | --- | --- |
| 前台框架 | Astro | 构建期静态输出，零客户端框架 |
| 内容 | Markdown + YAML frontmatter | 存放在 `content/` |
| 校验 | Zod（Astro Content Collections） | 定义在 `src/content.config.ts` |
| 服务端 | 原生 Node（`server/index.mjs`） | 零依赖：静态托管 + 会话 + 内容 API + 触发构建 |
| 会话 | HMAC 签名 cookie（HttpOnly, SameSite=Lax） | 内存会话表，重启即失效 |
| 密码 | scrypt 哈希存 `server/auth.json` | 不进 Git；`npm run set-password` 写入 |
| 后台 UI | Decap CMS 静态包（`admin/`） | `backend: proxy-local` → `/api/v1`，由本服务鉴权与落盘 |
| 样式 | Tailwind CSS + CSS 变量 | 暖纸 / 全衬线 |
| 检索 | 构建期 JSON 索引 | `/search-index.json` + 前端过滤 |
| 统计 | Umami Cloud | 按 IP 去重 |
| 托管 | 任意能跑 Node 的主机（VPS / Render / Railway） | 不再是纯静态托管 |

---

## 3. 常用命令

```bash
npm run set-password -- 你的密码   # 设置/重置后台账号密码（默认用户名 admin）
npm start        # 构建 + 起服务：前台 http://localhost:4321 ，后台 /admin/
npm run serve    # 只起服务（dist 已存在时用）
npm run dev      # 只跑前台 dev（改样式用，后台不可用）
npm run build    # 只构建静态站
npm run check    # astro check + TS 类型检查
npm run check:cms# 校验 admin/config.yml 结构
npm run format   # 格式化
```

提交前必须保证 `npm run build` 与 `npm run check` 都通过。

**只有一个服务、一个端口 4321。** 别再引入第二个后台端口：曾经的 `127.0.0.1:4322` 离线后台脚本已删除，
现在 `server/index.mjs` 额外在 4322 起了一个只会 302 到 `http://localhost:4321` 的兼容监听（`LEGACY_PORT`），
以及把 `127.0.0.1:4321` 归一 302 到 `localhost:4321`——因为会话 cookie 按 host 隔离，混用两个 host 会表现为"登录了又像没登录"。

**登录链路**：`/admin/` → 无会话则返回登录页（`server/login.html`）→ POST `/admin/login` → 校验 scrypt 哈希 → 下发 cookie → 才拿到 Decap 页面。接口 `/api/v1` 同样要求会话，未登录返回 401。

---

## 4. 目录结构

```
content/            ← 内容区，只放 md / yml，不含代码
  books/            ← 一本书 = 一个 md 文件 = 一篇笔记（1:1）
  posts/            ← 跨书笔记 / 书单 / 年度总结
  site.yml          ← 站点配置（站名、皮肤、组件开关、活动位）
admin/              ← 后台 UI（Decap 静态包）+ config.yml，不进 dist
server/
  index.mjs         ← ★ 静态托管 + 登录会话 + /api/v1 + 自动构建
  login.html        ← 登录页
  set-password.mjs  ← 写入 scrypt 哈希
  auth.json         ← 账号哈希与会话密钥（gitignore）
scripts/
  check-cms.mjs     ← 构建前校验 config.yml（prebuild 自动跑）
src/
  content.config.ts ← 内容 Schema，唯一来源
  layouts/          ← Base.astro / Article.astro
  components/       ← ui / content / widgets
  lib/
    content.ts      ← ★ 排序 / 置顶 / 分页 / 活动位取值，唯一实现处
    seo.ts          ← title / OG / JSON-LD
    site.ts         ← 读 content/site.yml
    theme.ts        ← 皮肤与字号本地记忆
  pages/            ← 路由
  styles/global.css ← 设计 token（暖纸 + 全衬线）
```

---

## 5. 七条铁律（违反会导致返工）

1. **内容与展示分离**：`content/` 里不出现代码，`src/` 里不出现内容。
2. **Schema 单一来源**：字段定义只在 `src/content.config.ts`。新增字段先改这里，再同步 `admin/config.yml` 的表单；两处字段名必须逐字一致，否则后台写出的文件过不了 Zod 校验。
3. **写盘只有一个入口**：后台的所有读写都走 `/api/v1`（`server/index.mjs`），且**只允许写 `content/`**（上传目录除外）。不要在别处另开写文件的路径。
4. **排序与置顶只能有一个实现**：全部走 `src/lib/content.ts`。页面里禁止自己写 `.sort()`。
5. **URL 定死**：`/books/{slug}`、`/posts/{slug}` 上线后不改。要改必须加 301。
6. **登录只保护"写"，不保护"读"**：前台任何页面不得出现登录墙；登录只存在于 `/admin/` 与 `/api/v1`。
7. **只有一道登录**：`/admin/` 的账号密码是唯一入口，之后不许再出现第二个登录界面。Decap 自带的登录页由 `admin/index.html` 关掉（`CMS_MANUAL_INIT` + 注册 `proxy-local` 后端），别把 `backend.name` 改回 `proxy`，那样它会重新弹一次登录。

---

## 6. 内容 Schema 约定

命名统一用 **camelCase**（`isPinned`、`publishedAt`），不要混入 snake_case，书单条目的 `book_slug` 是唯一例外（历史约定）。

**书籍 `content/books/{slug}.md`**

| 字段 | 类型 | 必填 | 默认 |
| --- | --- | --- | --- |
| `title` | string | 是 | — |
| `author` | string | 是 | — |
| `category` | string | 否 | — |
| `rating` | number 0–5 | 否 | —（空则不显示） |
| `status` | `want` \| `reading` \| `finished` \| `dropped` | 是 | — |
| `progress` | number 0–100 | 否 | 0 |
| `isPinned` | boolean | 否 | false |
| `isFeatured` | boolean | 否 | false |
| `featuredOrder` | number | 否 | — |
| `publishedAt` | date | 是 | — |
| `excerpt` | string ≤140 | 是 | — |
| `draft` | boolean | 否 | false |

正文 = 这篇读书笔记。

**文章 `content/posts/{slug}.md`**

| 字段 | 类型 | 必填 | 默认 |
| --- | --- | --- | --- |
| `title` | string | 是 | — |
| `type` | `cross` \| `booklist` \| `annual` | 是 | — |
| `relatedBooks` | string[] | 否 | [] |
| `items` | `{ book_slug, blurb }[]` | 仅 booklist | [] |
| `isPinned` | boolean | 否 | false |
| `publishedAt` | date | 是 | — |
| `excerpt` | string ≤140 | 是 | — |
| `draft` | boolean | 否 | false |

---

## 7. 业务规则（最容易写错的地方）

1. **排序只看 `publishedAt`**，不许用文件修改时间、不许用 `updatedAt`。
2. **编辑已发布内容不得修改 `publishedAt`**——改了它，旧笔记会跳到首页最前，属于 bug。
3. **首屏置顶位只渲染 1 条**，多条置顶时取 `publishedAt` 最新者；其余置顶不占主位，按时间流正常排序。
4. **置顶库存上限随内容量**：总内容 <10 → 1 条；10–29 → 2 条；≥30 → 3 条。
5. **首屏时间流条数固定**：移动 3 条、桌面 4 条；不用无限滚动。
6. **一本书 = 一篇笔记，是 1:1**。不存在"一本书下挂多篇笔记"的结构。
7. **书单 `items` 的顺序就是渲染顺序**，调整顺序即调整展示，不额外排序。
8. **无评分的书不显示 0 分**，整块评分区域不渲染。
9. **进度只在 `status = reading` 时显示**；`want` 显示 0%，`finished` 显示 100%。
10. **活动位没有内容时整块不渲染**，不留空框。
11. **`admin/config.yml` 里 collection 的 `slug` 只能是字符串**（如 `'{{slug}}'`）。中文文件名靠顶层 `slug: { encoding: unicode }`；写进 collection 会让 `/admin/` 整页变成「Error loading the CMS configuration」。
12. **「关于」页已按需求删除**，不要再加回来：导航、页脚、路由、`site.yml` 都没有它。
13. **保存即重建**：`persistEntry` / `deleteFile` 会触发 `astro build`（去抖 900ms）。构建期间前台仍按上一次产物提供服务。

---

## 8. 路由

| 路径 | 说明 | 渲染 |
| --- | --- | --- |
| `/` | 首页：置顶 1 + 时间流 3/4 + 活动位 | 静态 |
| `/notes`、`/notes/[page]` | 全量列表，每页 8 条（单列，日期/标题/分类三栏） | 静态分页 |
| `/books` | 书库，6 本推荐置顶 | 静态 |
| `/books/[slug]` | 书详情（书目信息 + 正文） | 静态 |
| `/posts/[slug]` | 文章 | 静态 |
| `/search` | `/search-index.json` 前端检索 | 静态 |
| `/rss.xml`、`/sitemap-index.xml` | 订阅与站点地图 | 静态 |
| `/admin/` | 后台 UI（Decap），需登录，`noindex` | Node |
| `/api/v1` | 内容读写（Decap proxy 协议），需登录 | Node |
| `/admin/logout` | 退出登录 | Node |

分页用路径 `/notes/2`，**不要用 `?page=2`**。

---

## 9. 编码规范

- 文件名 kebab-case，Astro 组件 PascalCase。
- 样式只用 Tailwind 类；只有动态数值（如阅读进度宽度）允许内联 `style`。
- 设计 token 放 `src/styles/global.css` 的 CSS 变量，不在组件里写死颜色。
- 类型从 Zod schema 推导（`z.infer`），不手写重复的 interface。
- 新增依赖前先说明理由；能用一个函数解决的不装包（服务端保持零依赖）。
- 中文文案直接写在模板里，不做 i18n 抽离（单语言站）。

---

## 10. 设计规范（暖纸 · 全衬线）

- 底色暖纸 `#faf7f0`，文字近墨 `#241f1a`，分隔线 `#e3dac9`，点缀朱红 `#8c2f27`（只用在小标签、引用线、选区）。
- 全站衬线字体：`Songti SC / Source Han Serif SC / Noto Serif SC / SimSun`。
- 大标题、大留白、字距略开（标题 0.02em、站点名 0.18em）；无 emoji、无厚重阴影、无高饱和色块。
- 正文首行缩进两字，行高 1.95；引用用左侧细朱红线，不用灰底块。
- 圆角克制（卡片 3px），不用大圆角卡片。
- 断点：375 / 768 / 1280。移动端单列，桌面端正文限宽 720px。
- 所有动效必须尊重 `prefers-reduced-motion`。

---

## 11. 明确不做（别自作主张加回来）

| 不做 | 原因 |
| --- | --- |
| 数据库 / ORM / 迁移脚本 | 架构是文件即内容 |
| GitHub OAuth / 第三方登录 | 已有自建账号密码 + 会话，够用且不依赖第三方 |
| 读者注册 / 评论 / 会员 | 前台必须保持零登录，且没有存读者数据的必要 |
| 「关于」页 | 已按需求删除 |
| 小说式翻页阅读 | 这是读书博客，滚动阅读为主 |
| 正文图片上传与管理 | 以文字与观点为主，不依赖配图 |
| 站内实时仪表盘 | 用第三方统计 |
| 无限滚动、相关推荐流 | 会滑向平台化信息流 |
| AI 问答 / AI 生成正文 | 本期不做，见 PRD 第 8 章 |

---

## 12. 交付前自检

- [ ] `npm run build` 通过（schema 校验无报错）
- [ ] `npm run check` 通过
- [ ] 未登录访问 `/admin/` 只看到登录页；错误密码返回 401
- [ ] 保存一条内容后，前台对应页面出现；删除后变 404
- [ ] 375px 与 1440px 视口下无横向滚动、无元素重叠
- [ ] 首页顺序符合"置顶 1 条 + `publishedAt` 倒序"
- [ ] 编辑旧内容后，其前台位置未变
- [ ] 草稿未进入构建产物
