// 生成 dist/THIRD-PARTY-LICENSES.txt：列出生产依赖（含间接依赖）的名称、版本、许可证与许可证全文。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
// 通过 npm run 调用时用 npm 自己的入口脚本，不经过 shell。
const args = ['ls', '--omit=dev', '--all', '--parseable'];
const out = process.env.npm_execpath
  ? execFileSync(process.execPath, [process.env.npm_execpath, ...args], { cwd: root, encoding: 'utf8' })
  : execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, { cwd: root, encoding: 'utf8', shell: process.platform === 'win32' });
const dirs = [...new Set(out.split(/\r?\n/).map(s => s.trim()).filter(Boolean))].filter(d => path.resolve(d) !== root).sort();
const parts = ['屿杉 · 第三方软件许可证', '本站使用下列开源软件。以下为各软件包的名称、版本、许可证及许可证原文。', ''];
const seen = new Set();
for (const dir of dirs) {
  const pkgFile = path.join(dir, 'package.json');
  if (!fs.existsSync(pkgFile)) continue;
  const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
  const id = `${pkg.name}@${pkg.version}`;
  if (seen.has(id)) continue;
  seen.add(id);
  const license = typeof pkg.license === 'string' ? pkg.license : pkg.license?.type || (Array.isArray(pkg.licenses) ? pkg.licenses.map(l => l.type || l).join(' OR ') : '上游 package.json 未声明许可证');
  const file = fs.readdirSync(dir).find(f => /^(licen[cs]e|copying|notice)(\.|$|-)/i.test(f));
  const text = file ? fs.readFileSync(path.join(dir, file), 'utf8').trim() : '（软件包未附许可证全文，许可证类型见上。）';
  parts.push('='.repeat(72), `${id}  ·  ${license}`, pkg.homepage || (typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url) || '', '', text, '');
}
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist', 'THIRD-PARTY-LICENSES.txt'), parts.join('\n'));
console.log(`THIRD-PARTY-LICENSES.txt: ${seen.size} packages`);
