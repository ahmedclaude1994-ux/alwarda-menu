// يبني dist من الموقع الحالي (index.html بجذر المستودع) + لوحة التحكم
import { readFileSync, writeFileSync, cpSync, rmSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { cleanMenu } from './src/menu.js';

const here = fileURLToPath(new URL('.', import.meta.url)), root = here + '../', dist = here + 'dist/';
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
for (const d of ['img', 'fonts']) cpSync(root + d, dist + d, { recursive: true });
cpSync(here + 'site', dist, { recursive: true });

const src = readFileSync(root + 'index.html', 'utf8');
const m = src.match(/const CATS=(\[[\s\S]*?\n\])\.filter\(c=>c\.items\.length\);[^\n]*\n/);
if (!m) throw new Error('ما لگيت قائمة الأكلات بـ index.html');
const cats = cleanMenu(vm.runInNewContext('(' + m[1] + ')'));
writeFileSync(dist + 'menu.json', JSON.stringify({ cats }));

// المنيو ينقرأ من لوحة التحكم؛ إذا ما ردت: آخر منيو شافه هذا الموبايل، وإذا ماكو: النسخة المدموجة بالصفحة
const loader = `const BUILT_IN=${JSON.stringify(cats).replace(/</g, '\\u003c')};
const usable=c=>Array.isArray(c)&&c.length&&c.every(x=>x.items&&x.items.length);
async function loadMenu(){
  try{
    const r=await fetch('/api/menu',{signal:AbortSignal.timeout(4000)});
    const {cats}=await r.json();
    if(r.ok&&usable(cats)){try{localStorage.setItem('warda-menu',JSON.stringify(cats))}catch{}return cats}
  }catch{}
  try{const c=JSON.parse(localStorage.getItem('warda-menu'));if(usable(c))return c}catch{}
  return BUILT_IN.map(c=>({...c,items:c.items.filter(i=>!i.hide)})).filter(c=>c.items.length);
}
const CATS=await loadMenu();
`;
let page = src.replace(m[0], () => loader);
const swap = (a, b) => { if (page.split(a).length !== 2) throw new Error('index.html تغير: ' + a); page = page.replace(a, () => b); };
swap('<script>\n{\n', '<script>\n(async()=>{\n');
swap('\n}\n</script>', '\n})();\n</script>');
writeFileSync(dist + 'index.html', page);
console.log(`dist جاهز: ${cats.length} أقسام، ${cats.reduce((a, c) => a + c.items.length, 0)} أكلة`);
