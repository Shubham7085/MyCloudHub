// Recreates public/logo-icon.png + public/favicon.png from base64 parts
// (binary files cannot be pushed through the GitHub connector).
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
mkdirSync('public', { recursive: true });
for (const name of ['logo-icon', 'favicon']) {
  const parts = readdirSync('scripts').filter(f => f.startsWith(name + '-') && f.endsWith('.b64'))
    .sort((a, b) => parseInt(a.slice(name.length + 1)) - parseInt(b.slice(name.length + 1)));
  const b64 = parts.map(f => readFileSync(`scripts/${f}`, 'utf8')).join('');
  writeFileSync(`public/${name}.png`, Buffer.from(b64, 'base64'));
}
console.log('logo assets written');
