import fs from 'node:fs'; import path from 'node:path';
const dir='scripts/android-icons';
for (const f of fs.readdirSync(dir)) {
  if (!f.endsWith('.b64')) continue;
  const rel=f.slice(0,-4).replace('_','/'); // mipmap-xxx_name.png
  const out=path.join('android/app/src/main/res',rel);
  fs.mkdirSync(path.dirname(out),{recursive:true});
  fs.writeFileSync(out,Buffer.from(fs.readFileSync(path.join(dir,f),'utf8'),'base64'));
}
console.log('android icons applied');
