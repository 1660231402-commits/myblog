/**
 * 设置后台账号密码。
 *
 *   npm run set-password -- 新密码
 *   ADMIN_USER=tang npm run set-password -- 新密码   # 换账号名
 *
 * 只把 scrypt 哈希写进 server/auth.json（已 gitignore），不存明文。
 * 重复执行会覆盖旧密码，并把已登录的会话全部作废（secret 会重新生成）。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const FILE = path.join(process.cwd(), 'server', 'auth.json');
const username = (process.env.ADMIN_USER || 'admin').trim();
const password = process.argv[2];

if (!password || password.length < 6) {
  console.error('用法：npm run set-password -- 你的密码（至少 6 位）');
  process.exit(1);
}

const salt = crypto.randomBytes(16).toString('hex');
const hash = crypto.scryptSync(password, salt, 64).toString('hex');
const secret = crypto.randomBytes(32).toString('hex');

fs.mkdirSync(path.dirname(FILE), { recursive: true });
fs.writeFileSync(FILE, JSON.stringify({ auth: { username, salt, hash }, secret }, null, 2) + '\n');

console.log(`已设置后台账号：${username}`);
console.log('密码不会回显，也不会存明文。重启服务（npm start）后生效。');
