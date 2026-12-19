// Recreates public/logo-icon.png + public/favicon.png from base64 parts
// (binary files cannot be pushed through the GitHub connector).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
mkdirSync('public', { recursive: true });
for (const name of ['logo-icon', 'favicon']) {
  const b64 = [1, 2, 3].map(i => readFileSync(`scripts/${name}-${i}.b64`, 'utf8')).join('');
  writeFileSync(`public/${name}.png`, Buffer.from(b64, 'base64'));
}
console.log('logo assets written');
