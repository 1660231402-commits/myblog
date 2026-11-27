/**
 * 读书博客的后台服务（零依赖）。
 *
 * 一个端口干三件事：
 *   1. 托管 dist/ 里的静态前台（构建产物，SEO 不变）
 *   2. /admin/ 账号密码登录 + 会话门禁（未登录只看得到登录页）
 *   3. /api/v1 内容读写（Decap 的 proxy 协议），保存后自动重新构建前台
 *
 * 为什么不再用 GitHub OAuth：静态站没有服务端，登录只能靠第三方；
 * 现在有服务端了，账号密码 + 会话就能自己管，不再依赖 GitHub。
 *
 * 启动：npm start（= 构建 + 起服务），默认 http://localhost:4321
 */
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

const ROOT = process.cwd();
const DIST = path.join(ROOT, 'dist');
const ADMIN_DIR = path.join(ROOT, 'admin');
const AUTH_FILE = path.join(ROOT, 'server', 'auth.json');
const LOGIN_TEMPLATE = path.join(ROOT, 'server', 'login.html');

const PORT = Number(process.env.PORT || 4321);
const LEGACY_PORT = Number(process.env.LEGACY_PORT || 4322);
const HOST = process.env.HOST || '0.0.0.0';
const SESSION_DAYS = 7;

// ---------------------------------------------------------------- 认证

function loadAuth() {
  try {
    return JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8'));
  } catch {
    return null;
  }
}

const auth = loadAuth();
if (!auth?.auth?.hash || !auth?.secret) {
  console.error(
    [
      '',
      '后台还没有账号密码，先设置一个：',
      '',
      '  npm run set-password -- 你的密码',
      '',
      '然后重新 npm start。',
      '',
    ].join('\n')
  );
  // 前台仍然可以起，只是 /admin/ 不可用
}

const sessions = new Map(); // id -> 过期时间戳

function sign(id) {
  return crypto.createHmac('sha256', auth.secret).update(id).digest('base64url');
}

function createSession() {
  const id = crypto.randomBytes(24).toString('base64url');
  sessions.set(id, Date.now() + SESSION_DAYS * 864e5);
  return `${id}.${sign(id)}`;
}

function readSession(req) {
  if (!auth?.secret) return null;
  const raw = parseCookies(req.headers.cookie || '')['blog_session'];
  if (!raw) return null;
  const [id, mac] = raw.split('.');
  if (!id || !mac) return null;
  const expected = sign(id);
  if (mac.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  const exp = sessions.get(id);
  if (!exp || exp < Date.now()) {
    sessions.delete(id);
    return null;
  }
  return id;
}

function verifyPassword(username, password) {
  if (!auth?.auth) return false;
  if (username !== auth.auth.username) return false;
  const hash = crypto.scryptSync(password, auth.auth.salt, 64);
  const known = Buffer.from(auth.auth.hash, 'hex');
  return hash.length === known.length && crypto.timingSafeEqual(hash, known);
}

function parseCookies(header) {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function sessionCookie(value, maxAgeSec) {
  const secure = process.env.COOKIE_SECURE === '1' ? '; Secure' : '';
  return `blog_session=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`;
}

// ---------------------------------------------------------------- 工具

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.yml': 'text/yaml; charset=utf-8',
  '.yaml': 'text/yaml; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, headers);
  res.end(body);
}

function sendJson(res, status, data) {
  send(res, status, JSON.stringify(data), { 'content-type': 'application/json; charset=utf-8' });
}

/** 把 URL 路径映射到磁盘文件，禁止越界；找不到返回 null */
function resolveFile(base, pathname) {
  const clean = decodeURIComponent(pathname);
  if (clean.includes('\0')) return null;
  const rel = path.posix.normalize(clean).replace(/^\/+/, '');
  if (rel.startsWith('..')) return null;
  const target = path.resolve(base, rel);
  if (!target.startsWith(path.resolve(base))) return null;

  const stat = fs.existsSync(target) ? fs.statSync(target) : null;
  if (stat?.isFile()) return target;
  if (stat?.isDirectory()) {
    const idx = path.join(target, 'index.html');
    if (fs.existsSync(idx)) return idx;
  }
  if (fs.existsSync(`${target}.html`)) return `${target}.html`;
  return null;
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 32 * 1024 * 1024) throw new Error('请求体过大');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // 同源导航 / curl
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- 内容读写

const CONTENT_ROOT = path.join(ROOT, 'content');

function inside(root, p) {
  const abs = path.resolve(root, p);
  return abs === root || abs.startsWith(root + path.sep);
}

async function listFiles(dir, extension, depth) {
  if (depth <= 0) return [];
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await listFiles(full, extension, depth - 1)));
    } else if (!extension || entry.name.endsWith(extension)) {
      out.push(full);
    }
  }
  return out;
}

function relPath(full) {
  return path.relative(ROOT, full).split(path.sep).join('/');
}

async function readEntry(full, label) {
  const raw = await fsp.readFile(full, 'utf8');
  return {
    data: raw,
    file: {
      path: relPath(full),
      label: label || path.basename(full),
      id: crypto.createHash('sha256').update(raw).digest('hex'),
    },
  };
}

async function writeRaw(relOrAbs, raw) {
  const full = path.isAbsolute(relOrAbs) ? relOrAbs : path.join(ROOT, relOrAbs);
  if (!inside(ROOT, path.relative(ROOT, full))) throw new Error('路径越界');
  await fsp.mkdir(path.dirname(full), { recursive: true });
  await fsp.writeFile(full, raw, 'utf8');
  return full;
}

function scheduleRebuild(reason) {
  state.rebuildPending = true;
  state.rebuildReason = reason;
  clearTimeout(state.rebuildTimer);
  state.rebuildTimer = setTimeout(runBuild, 900);
}

const state = { building: false, rebuildPending: false, rebuildTimer: null, rebuildReason: '' };

/**
 * 构建到 dist-next，再整体换到 dist。
 * 直接 build 到 dist 会在构建开始时清空目录，那十几秒前台会 404/502。
 */
async function swapDist() {
  const next = path.join(ROOT, 'dist-next');
  const prev = path.join(ROOT, 'dist-old');
  if (!fs.existsSync(next)) throw new Error('dist-next 不存在，构建产物没生成');

  await fsp.rm(prev, { recursive: true, force: true });
  if (fs.existsSync(DIST)) await fsp.rename(DIST, prev);
  try {
    await fsp.rename(next, DIST);
  } catch (err) {
    // 换不上去就把旧的挪回来，至少站点还在
    if (fs.existsSync(prev) && !fs.existsSync(DIST)) await fsp.rename(prev, DIST);
    throw err;
  }
  await fsp.rm(prev, { recursive: true, force: true });
}

function runBuild() {
  if (state.building) return;
  state.building = true;
  state.rebuildPending = false;
  const started = Date.now();
  console.log(`[build] 内容有改动（${state.rebuildReason}），重新生成前台…`);

  const child = spawn(process.execPath, [path.join(ROOT, 'node_modules', 'astro', 'astro.js'), 'build'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ASTRO_OUT_DIR: 'dist-next' },
  });
  let output = '';
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  child.on('exit', async (code) => {
    let ok = code === 0;
    if (ok) {
      try {
        await swapDist();
      } catch (err) {
        ok = false;
        console.error('[build] 替换产物失败：' + err.message);
      }
    }
    state.building = false;
    if (ok) {
      console.log(`[build] 完成，用时 ${((Date.now() - started) / 1000).toFixed(1)}s`);
    } else {
      console.error('[build] 失败：\n' + output.split('\n').slice(-12).join('\n'));
    }
    if (state.rebuildPending) runBuild();
  });
}

async function handleApi(body) {
  const { action, params = {} } = body;

  switch (action) {
    case 'info':
      return { repo: 'myblog', publish_modes: ['simple'], type: 'local_fs' };

    case 'entriesByFolder': {
      const folder = String(params.folder || 'content');
      const extension = String(params.extension || 'md');
      const depth = Number(params.depth ?? 1);
      const dir = path.join(ROOT, folder);
      if (!inside(ROOT, folder)) throw Object.assign(new Error('路径越界'), { status: 422 });
      const files = await listFiles(dir, extension, Math.max(depth, 1));
      return Promise.all(files.map((f) => readEntry(f)));
    }

    case 'entriesByFiles': {
      const files = Array.isArray(params.files) ? params.files : [];
      return Promise.all(
        files.map((f) => readEntry(path.join(ROOT, f.path), f.label).catch(() => null))
      );
    }

    case 'getEntry': {
      if (!inside(ROOT, String(params.path))) throw Object.assign(new Error('路径越界'), { status: 422 });
      return readEntry(path.join(ROOT, params.path));
    }

    case 'persistEntry': {
      const entry = params.entry;
      const dataFiles = params.dataFiles?.length ? params.dataFiles : [entry];
      const assets = params.assets || [];

      for (const f of dataFiles.filter(Boolean)) {
        if (!inside(CONTENT_ROOT, String(f.path))) throw Object.assign(new Error('只能写 content/'), { status: 422 });
        const full = await writeRaw(f.path, f.raw ?? '');
        if (f.newPath && f.newPath !== f.path) {
          const next = path.join(ROOT, f.newPath);
          if (!inside(CONTENT_ROOT, String(f.newPath))) throw Object.assign(new Error('只能写 content/'), { status: 422 });
          await fsp.mkdir(path.dirname(next), { recursive: true });
          await fsp.rename(full, next);
        }
      }

      for (const asset of assets) {
        if (String(asset.path).includes('..')) continue;
        const full = path.join(ROOT, asset.path);
        await fsp.mkdir(path.dirname(full), { recursive: true });
        await fsp.writeFile(full, Buffer.from(asset.content, asset.encoding || 'base64'));
      }

      scheduleRebuild(`保存 ${dataFiles[0]?.path || '内容'}`);
      return { message: 'entry persisted' };
    }

    case 'deleteFile': {
      const full = path.join(ROOT, params.path);
      if (!inside(CONTENT_ROOT, String(params.path)) && !String(params.path).startsWith('public/uploads')) {
        throw Object.assign(new Error('只能删 content/ 与上传目录'), { status: 422 });
      }
      await fsp.unlink(full).catch(() => {});
      scheduleRebuild(`删除 ${params.path}`);
      return { message: `deleted file ${params.path}` };
    }

    case 'deleteFiles': {
      for (const p of params.paths || []) {
        if (!inside(CONTENT_ROOT, String(p))) continue;
        await fsp.unlink(path.join(ROOT, p)).catch(() => {});
      }
      scheduleRebuild('批量删除');
      return { message: 'deleted files' };
    }

    case 'getMedia': {
      const folder = String(params.mediaFolder || 'public/uploads');
      const dir = path.join(ROOT, folder);
      const files = await listFiles(dir, '', 1).catch(() => []);
      return Promise.all(
        files.map(async (full) => {
          const buf = await fsp.readFile(full);
          return {
            id: crypto.createHash('sha256').update(buf).digest('hex'),
            content: buf.toString('base64'),
            encoding: 'base64',
            path: relPath(full),
            name: path.basename(full),
          };
        })
      );
    }

    case 'getMediaFile': {
      const full = path.join(ROOT, params.path);
      const buf = await fsp.readFile(full);
      return {
        id: crypto.createHash('sha256').update(buf).digest('hex'),
        content: buf.toString('base64'),
        encoding: 'base64',
        path: params.path,
        name: path.basename(params.path),
      };
    }

    case 'persistMedia': {
      const asset = params.asset;
      if (String(asset.path).includes('..')) throw Object.assign(new Error('路径越界'), { status: 422 });
      const full = path.join(ROOT, asset.path);
      await fsp.mkdir(path.dirname(full), { recursive: true });
      await fsp.writeFile(full, Buffer.from(asset.content, asset.encoding || 'base64'));
      const buf = await fsp.readFile(full);
      return {
        id: crypto.createHash('sha256').update(buf).digest('hex'),
        content: buf.toString('base64'),
        encoding: 'base64',
        path: asset.path,
        name: path.basename(asset.path),
      };
    }

    case 'getDeployPreview':
      return null;

    default:
      throw Object.assign(new Error(`Unknown action ${action}`), { status: 422 });
  }
}

// ---------------------------------------------------------------- 请求入口

function siteTitle() {
  try {
    const yml = fs.readFileSync(path.join(ROOT, 'content', 'site.yml'), 'utf8');
    return (yml.match(/^title:\s*(.+)$/m)?.[1] || '读书笔记').replace(/^["']|["']$/g, '').trim();
  } catch {
    return '读书笔记';
  }
}

function loginPage(message = '') {
  let html = fs.readFileSync(LOGIN_TEMPLATE, 'utf8');
  return html
    .replaceAll('{{SITE}}', siteTitle())
    .replaceAll('{{ERROR}}', message)
    .replaceAll('{{ERROR_CLASS}}', message ? '' : 'hidden');
}

const CANONICAL_HOST = 'localhost';

// 会话 cookie 按 host 隔离，localhost 与 127.0.0.1 视为两台不同的站点。
// 统一把 127.0.0.1 / [::1] 归一到 localhost，避免"登录了又像没登录"。
function normalizeHost(req, res, url) {
  const host = String(req.headers.host || '');
  if (!/^(127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) return false;
  const target = `http://${CANONICAL_HOST}:${PORT}${url.pathname}${url.search}`;
  res.writeHead(302, { location: target, 'cache-control': 'no-store' });
  res.end();
  return true;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;
  if ((req.method === 'GET' || req.method === 'HEAD') && normalizeHost(req, res, url)) return;
  const session = readSession(req);

  // ---- 登录 / 登出
  if (pathname === '/admin/login' && req.method === 'POST') {
    if (!sameOrigin(req)) return send(res, 403, 'forbidden');
    const raw = await readBody(req);
    const params = new URLSearchParams(raw);
    const username = (params.get('username') || '').trim();
    const password = params.get('password') || '';

    if (!auth?.auth) return send(res, 500, '后台未设置密码');
    if (!verifyPassword(username, password)) {
      return send(res, 401, loginPage('账号或密码不对'), { 'content-type': 'text/html; charset=utf-8' });
    }

    const cookie = createSession();
    res.writeHead(303, {
      location: '/admin/',
      'set-cookie': sessionCookie(cookie, SESSION_DAYS * 86400),
    });
    return res.end();
  }

  if (pathname === '/admin/logout' && (req.method === 'POST' || req.method === 'GET')) {
    const id = session;
    if (id) sessions.delete(id);
    res.writeHead(303, {
      location: '/admin/',
      'set-cookie': sessionCookie('', 0),
    });
    return res.end();
  }

  // ---- 后台页面：未登录一律只看登录页
  if (pathname === '/admin' || pathname === '/admin/') {
    if (!auth?.auth) return send(res, 500, '后台未设置密码，先在终端运行 npm run set-password -- 你的密码');
    if (!session) {
      return send(res, 200, loginPage(), {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
      });
    }
    const file = path.join(ADMIN_DIR, 'index.html');
    return send(res, 200, fs.readFileSync(file), {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
    });
  }

  if (pathname.startsWith('/admin/')) {
    if (!session) {
      res.writeHead(303, { location: '/admin/' });
      return res.end();
    }
    const file = resolveFile(ADMIN_DIR, pathname.slice('/admin'.length));
    if (!file) return send(res, 404, 'not found');
    return send(res, 200, fs.readFileSync(file), {
      'content-type': MIME[path.extname(file)] || 'application/octet-stream',
      'cache-control': 'no-store',
    });
  }

  // ---- 内容 API（Decap proxy 协议）
  if (pathname === '/api/v1' && req.method === 'POST') {
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'forbidden' });
    if (!session) return sendJson(res, 401, { error: '未登录' });
    try {
      const body = JSON.parse(await readBody(req));
      const result = await handleApi(body);
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, err.status || 500, { error: err.message || '服务端错误' });
    }
  }

  if (pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, building: state.building });
  }

  // ---- 前台静态站
  if (!fs.existsSync(DIST)) {
    return send(res, 503, '站点还没构建，先运行 npm run build', {
      'content-type': 'text/plain; charset=utf-8',
    });
  }

  const file = resolveFile(DIST, pathname);
  if (!file) {
    const notFound = path.join(DIST, '404.html');
    if (fs.existsSync(notFound)) {
      return send(res, 404, fs.readFileSync(notFound), { 'content-type': MIME['.html'] });
    }
    return send(res, 404, 'not found');
  }

  const ext = path.extname(file);
  const isHtml = ext === '.html';
  send(res, 200, fs.readFileSync(file), {
    'content-type': MIME[ext] || 'application/octet-stream',
    'cache-control': isHtml ? 'no-cache' : 'public, max-age=31536000, immutable',
  });
});

server.listen(PORT, HOST, () => {
  // 上次异常退出可能留下半成品目录
  fsp.rm(path.join(ROOT, 'dist-next'), { recursive: true, force: true }).catch(() => {});
  fsp.rm(path.join(ROOT, 'dist-old'), { recursive: true, force: true }).catch(() => {});

  // 旧地址 127.0.0.1:4322 的肌肉记忆：一律 302 到本服务，端口被占则静默跳过
  const legacy = http.createServer((req, res) => {
    res.writeHead(302, { location: `http://${CANONICAL_HOST}:${PORT}${req.url || '/'}` });
    res.end();
  });
  legacy.on('error', () => {});
  legacy.listen(LEGACY_PORT, HOST, () => console.log(`  旧地址 http://127.0.0.1:${LEGACY_PORT}/ → 自动跳转`));

  console.log('');
  console.log(`  前台  http://${CANONICAL_HOST}:${PORT}/`);
  console.log(`  后台  http://${CANONICAL_HOST}:${PORT}/admin/  （需要账号密码）`);
  console.log('');
});
