# 读书笔记

个人读书笔记站：前台是构建期生成的静态页，后台是一个自带账号密码的 Node 服务，内容就是仓库里的 Markdown 文件，没有数据库。

需求见 [PRD.md](./PRD.md)，技术方案见 [memory-bank/plan.md](./memory-bank/plan.md)，编码约定见 [CLAUDE.md](./CLAUDE.md)。

---

## 快速开始

```bash
npm install

npm run set-password -- 你的密码   # 设置后台密码（用户名默认 admin）
npm start                          # 构建 + 起服务
```

打开：

| 入口 | 地址 | 说明 |
| --- | --- | --- |
| 前台 | <http://localhost:4321/> | 公开，不需要登录 |
| 后台 | <http://localhost:4321/admin/> | 要账号密码，登录后进编辑界面 |

> 只有这一个服务、一个端口。以前那个 `127.0.0.1:4322` 的离线后台已经删掉了，
> 现在访问它会自动 302 到 `http://localhost:4321/`，当书签用也不会 404。
> 登录态存在 cookie 里且按 host 隔离，所以统一用 `localhost`，别一会儿 `127.0.0.1` 一会儿 `localhost`。

改完密码或改了 `admin/config.yml`，重启 `npm start` 生效。

> 只有前台需要频繁改样式时，才用 `npm run dev`（它只跑前台，后台不可用）。

---

## 后台怎么工作

```
浏览器 /admin/ ──登录──> server/index.mjs（scrypt 校验，下发会话 cookie）
                    │
                    └─> 返回 Decap 界面（admin/ 里的静态包，只当 UI）
                              │
                              └─ 读写 /api/v1 ──> server/index.mjs 写 content/*.md
                                                        │
                                                        └─ 自动 astro build ──> 前台更新
```

- 只有**一道**登录：服务端那道。输完账号密码直接进内容列表，不会再蹦出 Decap 自带的登录页
  （`admin/index.html` 把它按掉了，`backend.name` 因此是 `proxy-local`）。
- 登录在服务端校验（用户名 + 密码 → scrypt 哈希），过期时间 7 天；重启服务后需要重新登录。
- 内容读写只允许落在 `content/`，未登录访问 `/api/v1` 直接 401。
- 保存后约 10 秒内前台就会重新生成，不需要手动 `npm run build`。
- 账号数据在 `server/auth.json`（哈希 + 会话密钥），**不进 Git**。

---

## 常用命令

```bash
npm start          # 构建 + 起服务（日常就用这个）
npm run serve      # 只起服务，dist 已存在时用
npm run dev        # 只跑前台 dev，改样式时用
npm run build      # 只构建静态站
npm run check      # 类型与 Astro 检查
npm run check:cms  # 校验 admin/config.yml 结构
npm run set-password -- 新密码
```

---

## 写一篇笔记

优先用后台（<http://localhost:4321/admin/>）。确实要手改文件时：

**新增一本书** → 在 `content/books/` 建一个 md 文件，文件名就是 URL 的 slug：

```md
---
title: 书名
author: 作者
category: 分类（可空）
rating: 4.5
status: reading        # want / reading / finished / dropped
progress: 60           # 仅 reading 时有意义
isPinned: false
isFeatured: false
featuredOrder: 1       # 推荐位排序（配合 isFeatured）
publishedAt: 2026-11-20
excerpt: 一句话摘要，不超过 140 字
draft: false
---

正文从这里开始……
```

> 一本书 = 一个文件 = 一篇笔记，是 1:1 关系。

**新增一篇文章** → 在 `content/posts/` 建 md：

```md
---
title: 标题
type: booklist        # cross 跨书笔记 / booklist 书单 / annual 年度总结
relatedBooks: [sapiens]
items:                # 仅 booklist 使用
  - book_slug: sapiens
    blurb: 一句话推荐语
isPinned: false
publishedAt: 2026-11-15
excerpt: 摘要
draft: false
---
```

**改站点信息** → 编辑 `content/site.yml`，或在后台点「站点设置」。

**草稿** → frontmatter 加 `draft: true`，不进正式构建产物。

---

## 几条不能改错的地方

| 规则 | 说明 |
| --- | --- |
| 排序看 `publishedAt` | 改正文不刷新这个时间，所以旧笔记不会跳到首页最前 |
| 置顶只占 1 个位置 | 多条置顶时取最新的那条进主位，其余按时间流排 |
| 置顶数量随内容量变 | <10 条最多 1 个，10–29 条 2 个，≥30 条 3 个 |
| 首屏条数固定 | 移动 3 条、桌面 4 条，不做无限滚动 |
| 活动位没内容就不渲染 | 不留空框 |
| 一本书一篇笔记 | 不存在"一本书下挂多篇笔记" |

---

## 目录结构

```
content/            内容（books / posts / site.yml）
admin/              后台 UI（Decap 静态包 + config.yml），不进 dist
server/             后台服务（登录、会话、内容 API、触发构建）
scripts/            构建前校验
src/
  content.config.ts 内容 Schema（唯一来源）
  layouts/          Base / Article
  components/       ui / content / widgets
  lib/              content.ts（排序置顶）、seo.ts、site.ts、theme.ts、format.ts
  pages/            路由
  styles/           global.css（暖纸 + 全衬线 token）
```

---

## 路由

| 路径 | 页面 |
| --- | --- |
| `/` | 首页（置顶主位 + 时间流 + 活动位） |
| `/notes`、`/notes/2` | 全部笔记，每页 8 条（单列目录，一屏内看完） |
| `/books` | 书库（6 本推荐置顶） |
| `/books/{slug}` | 书详情（书目 + 笔记正文） |
| `/posts/{slug}` | 文章（跨书笔记 / 书单 / 年度总结） |
| `/search` | 站内检索 |
| `/rss.xml` | RSS |
| `/sitemap-index.xml` | 站点地图 |
| `/admin/` | 后台（需登录，noindex，不进 sitemap） |

---

## 部署

需要一台能跑 Node 的机器（VPS / Render / Railway 都行），不再依赖纯静态托管：

```bash
npm ci
npm run build
npm run set-password -- 你要用的密码
PORT=4321 node server/index.mjs
```

| 项 | 说明 |
| --- | --- |
| 端口 | `PORT` 环境变量，默认 4321 |
| HTTPS | 放在 Nginx / Caddy 后面；上线后设置 `COOKIE_SECURE=1` |
| 数据 | `content/` 与 `server/auth.json`，备份这两个就够（auth 可不备份，重设即可） |
| 构建 | 保存内容时服务会自动跑 `astro build`，机器要有构建所需的内存 |

上线前记得改 `content/site.yml` 的 `title` / `description` / `author` 和 `public/og-default.png`；`astro.config.mjs` 的 `site` 换成真实域名。

---

## 当前状态

已完成：六类页面与检索、四类内容模型、排序与置顶规则、SEO/OG/sitemap/RSS、阅读器（字号/背景/位置记忆）、皮肤切换、移动端抽屉导航、账号密码后台（Decap UI + 自建服务 + 自动重建）、暖纸全衬线视觉。

已移除：「关于」页（导航、页脚、路由、CMS 字段一并去掉）、GitHub OAuth 与本地代理后台。

未做（见 PRD 第 8 章）：AI 问答、互动数据持久化、标签系统。
