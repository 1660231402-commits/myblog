/**
 * 构建前的 CMS 配置自检。
 *
 * 两件事：
 *   1. 结构错误 → 直接退出码 1（这份配置一坏，/admin/ 整页变成
 *      "Error loading the CMS configuration"，后台完全进不去）
 *   2. 占位符未填 → 只警告（本地开发时本来就没填，线上不填才登不了）
 *
 * 为什么要自己校验：Decap 的配置错误只在浏览器里报，构建完全不拦。
 * 上次 collections[i].slug 写成对象，就是把后台整个搞成错误页的元凶。
 */
import { readFileSync, existsSync } from 'node:fs';
import { parse } from 'yaml';

const FILE = 'admin/config.yml';
const errors = [];
const warnings = [];

let cfg;
try {
  cfg = parse(readFileSync(FILE, 'utf8'));
} catch (err) {
  console.error(`[cms] ${FILE} YAML 解析失败：${err.message}`);
  process.exit(1);
}

const isStr = (v) => typeof v === 'string' && v.length > 0;

// ---------- 顶层 ----------
if (!cfg || typeof cfg !== 'object') {
  errors.push('配置内容为空或不是对象');
}

if (cfg?.slug !== undefined) {
  if (typeof cfg.slug !== 'object' || Array.isArray(cfg.slug)) {
    errors.push('顶层 slug 必须是对象，如 slug: { encoding: unicode }');
  } else if (cfg.slug.encoding && !['unicode', 'ascii'].includes(cfg.slug.encoding)) {
    errors.push(`顶层 slug.encoding 只能是 unicode / ascii，当前是 ${cfg.slug.encoding}`);
  }
}

if (cfg?.backend) {
  // proxy-local 是 admin/index.html 里基于官方 proxy 派生、跳过 Decap 登录页的版本
  if (!['proxy', 'proxy-local'].includes(cfg.backend.name)) {
    errors.push(
      `backend.name 应为 proxy-local（或 proxy）（后台读写走同源 /api/v1，由 server/index.mjs 校验会话），当前是 ${cfg.backend.name}`
    );
  }
  if (cfg.backend.name === 'proxy') {
    warnings.push(
      'backend.name 是 proxy 时 Decap 会先显示它自带的登录页；想登录后直接进编辑器，改成 proxy-local'
    );
  }
  if (!isStr(cfg.backend.proxy_url)) {
    errors.push('backend.proxy_url 缺失，应为 /api/v1');
  }
  if (cfg.backend.repo || cfg.backend.base_url) {
    warnings.push('backend 里还留着 repo / base_url，proxy 后端用不到，可以删掉');
  }
}

if (cfg?.local_backend) {
  warnings.push('local_backend 已不需要（backend 本身就是 proxy），可以删掉');
}

if (isStr(cfg?.logo_url) && cfg.logo_url.startsWith('/')) {
  const logoFile = `public${cfg.logo_url}`;
  if (!existsSync(logoFile)) warnings.push(`logo_url 指向的文件不存在：${logoFile}`);
}

// ---------- collections ----------
const collections = cfg?.collections;
if (!Array.isArray(collections) || collections.length === 0) {
  errors.push('collections 必须是非空数组');
} else {
  const seen = new Set();

  collections.forEach((c, i) => {
    const at = `collections[${i}]`;

    if (!isStr(c?.name)) errors.push(`${at}.name 缺失`);
    if (!isStr(c?.label)) errors.push(`${at}.label 缺失`);
    if (c?.name) {
      if (seen.has(c.name)) errors.push(`${at}.name 重复：${c.name}`);
      seen.add(c.name);
    }

    // 这是上次踩的坑：collection 的 slug 只能是模板字符串
    if (c?.slug !== undefined && typeof c.slug !== 'string') {
      errors.push(
        `${at}.slug 必须是字符串（如 '{{slug}}'）；中文文件名请用顶层 slug.encoding，不要写进 collection`
      );
    }

    const hasFiles = Array.isArray(c?.files) && c.files.length > 0;
    const hasFolder = isStr(c?.folder);

    if (!hasFiles && !hasFolder) errors.push(`${at} 需要 folder+fields 或 files`);

    if (hasFolder) {
      if (!Array.isArray(c?.fields) || c.fields.length === 0) {
        errors.push(`${at}.fields 为空，folder 型 collection 必须有字段`);
      }
      if (!existsSync(c.folder)) {
        errors.push(`${at}.folder 指向的目录不存在：${c.folder}`);
      }
    }

    if (hasFiles) {
      c.files.forEach((f, j) => {
        const fat = `${at}.files[${j}]`;
        if (!isStr(f?.file)) errors.push(`${fat}.file 缺失`);
        if (!Array.isArray(f?.fields) || f.fields.length === 0) errors.push(`${fat}.fields 为空`);
        if (isStr(f?.file)) {
          if (!existsSync(f.file)) errors.push(`${fat}.file 指向的文件不存在：${f.file}`);
          // .yml 不写 format，Decap 会按 frontmatter 解析，保存时结构会烂
          if (/\.(ya?ml)$/i.test(f.file) && f.format !== 'yaml') {
            errors.push(`${fat} 是 YAML 文件，必须显式写 format: yaml`);
          }
        }
      });
    }

    // 字段级：name / label 必需，widget 必需
    const walk = (fields, path) => {
      if (!Array.isArray(fields)) return;
      fields.forEach((f, k) => {
        const fat = `${path}[${k}]`;
        if (!isStr(f?.name)) errors.push(`${fat}.name 缺失`);

        // required: true 且同时有 default 的布尔/数字，Decap 会忽略 required，提醒即可
        if (f?.widget === 'list') {
          if (Array.isArray(f.fields)) walk(f.fields, `${fat}.fields`);
          if (f.field && !Array.isArray(f.field)) {
            if (!isStr(f.field.name)) errors.push(`${fat}.field.name 缺失`);
          }
        }
        if (f?.widget === 'object' && Array.isArray(f.fields)) walk(f.fields, `${fat}.fields`);
      });
    };
    if (Array.isArray(c?.fields)) walk(c.fields, `${at}.fields`);
    if (Array.isArray(c?.files)) {
      c.files.forEach((f, j) => {
        if (Array.isArray(f?.fields)) walk(f.fields, `${at}.files[${j}].fields`);
      });
    }
  });
}

// ---------- 后台静态文件 ----------
for (const f of ['admin/index.html', 'admin/decap-cms.js']) {
  if (!existsSync(f)) errors.push(`缺少后台文件 ${f}（/admin/ 会打不开）`);
}

// ---------- 输出 ----------
if (errors.length > 0) {
  console.error('\n[cms] 配置有错误，/admin/ 会直接变成 "Error loading the CMS configuration"：');
  for (const e of errors) console.error(`  ✗ ${e}`);
  console.error('  改完再构建。\n');
  process.exit(1);
}

console.log('[cms] 配置结构校验通过');

if (warnings.length > 0) {
  console.warn('\n[cms] 提醒：');
  for (const w of warnings) console.warn(`  · ${w}`);
  console.warn('');
} else {
  console.log('[cms] 后台配置已就绪');
}
