import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
mkdirSync('public/icons', { recursive: true });
for (const [name, out] of [['icon-192','public/icons/icon-192.png'],['icon-512','public/icons/icon-512.png'],['icon-maskable-512','public/icons/icon-maskable-512.png'],['apple-touch-icon','public/apple-touch-icon.png']]) {
  const parts = readdirSync('scripts').filter(f => f.startsWith(name + '-') && f.endsWith('.b64'))
    .sort((a, b) => parseInt(a.slice(name.length + 1)) - parseInt(b.slice(name.length + 1)));
  const b64 = parts.map(f => readFileSync(`scripts/${f}`, 'utf8')).join('');
  writeFileSync(out, Buffer.from(b64, 'base64'));
}
console.log('pwa icons written');
