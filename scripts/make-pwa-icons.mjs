import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
mkdirSync('public/icons', { recursive: true });
for (const [name, parts, out] of [['icon-192',1,'public/icons/icon-192.png'],['icon-512',3,'public/icons/icon-512.png'],['icon-maskable-512',2,'public/icons/icon-maskable-512.png'],['apple-touch-icon',1,'public/apple-touch-icon.png']]) {
  const b64 = Array.from({length: parts}, (_,i)=>readFileSync(`scripts/${name}-${i+1}.b64`,'utf8')).join('');
  writeFileSync(out, Buffer.from(b64,'base64'));
}
console.log('pwa icons written');
