// نسخة تجريبية بدون سيرفر: اللوحة والمنيو جنب بعض، والبيانات بذاكرة المتصفح بس
// node demo/build.mjs <مجلد الإخراج>   (بعد npm run build)
import { readdirSync, readFileSync, writeFileSync, cpSync, rmSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const dist = fileURLToPath(new URL('../dist/', import.meta.url)), out = process.argv[2].replace(/\/?$/, '/');
rmSync(out, { recursive: true, force: true }); mkdirSync(out + 'admin', { recursive: true });
// صور الأكلات بملف واحد حتى النشر يكون بملفات قليلة
mkdirSync(out + 'img');
for (const f of ['logo-light.png', 'logo-navy.png']) cpSync(dist + 'img/' + f, out + 'img/' + f);
writeFileSync(out + 'photos.json', JSON.stringify(Object.fromEntries(readdirSync(dist + 'img').filter(f => f.endsWith('.webp')).map(f => [f.slice(0, -5), 'data:image/webp;base64,' + readFileSync(dist + 'img/' + f).toString('base64')])), null, 1));
const read = f => readFileSync(dist + f, 'utf8');
const swap = (s, a, b) => { if (s.split(a).length !== 2) throw new Error('تغير: ' + a); return s.replace(a, () => b); };
const font = f => `data:font/woff2;base64,${readFileSync(dist + 'fonts/' + f).toString('base64')}`;
const fonts = s => s.replace(/url\((?:\.\.\/)?fonts\/([\w-]+\.woff2)\)/g, (_, f) => `url(${font(f)})`);

// داخل كل إطار: طلبات /api تروح للصفحة الأم
const shim = `<script>{window.PICS={};let k=0;const wait=new Map();
addEventListener('message',e=>{if(e.source!==parent||!wait.has(e.data?.k))return;Object.assign(PICS,e.data.pics);wait.get(e.data.k)(new Response(JSON.stringify(e.data.body),{status:e.data.status}));wait.delete(e.data.k)});
window.fetch=async(url,o={})=>{const body=o.body instanceof Blob?await new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result);f.readAsDataURL(o.body)}):o.body;
return new Promise(r=>{wait.set(++k,r);parent.postMessage({k,url,method:o.method||'GET',body},'*')})}}</script>`;

let menu = fonts(read('index.html'));
menu = swap(menu, '<script>\n(async', shim + '\n<script>\n(async');
menu = swap(menu, 'src="img/${esc(it.img)}.webp"', 'src="${esc(PICS[it.img]||`img/${it.img}.webp`)}"');
writeFileSync(out + 'menu.html', menu);
writeFileSync(out + 'admin/admin.css', fonts(read('admin/admin.css')));
writeFileSync(out + 'admin/admin.js', swap(read('admin/admin.js'), '=> `../img/${img}.webp`', '=> PICS[img] || `../img/${img}.webp`'));
let admin = swap(read('admin/index.html'), '<script src="admin.js" type="module"></script>', shim + '<script src="admin.js"></script><script>document.getElementById("view").onclick=e=>{e.preventDefault();parent.postMessage({view:1},"*")}</script>');
writeFileSync(out + 'admin/index.html', admin);

const rules = readFileSync(new URL('../src/menu.js', import.meta.url), 'utf8').replace(/^export /gm, '');
writeFileSync(out + 'index.html', `<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>تجربة لوحة تحكم المنيو</title>
<meta name="claude:search" content="نسخة تجريبية للوحة تحكم منيو مطعم الوردة: تعديل أسعار، إضافة أكلة بصورة، إخفاء وحذف وترتيب، ومعاينة منيو الزبون. Restaurant menu admin panel demo in Arabic.">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
${fonts(read('admin/admin.css')).match(/@font-face[^\n]+/g).join('\n')}
:root{color-scheme:light}*{box-sizing:border-box}
body{margin:0;height:100dvh;display:grid;grid-template-rows:auto 1fr;background:#f4f6fb;color:#293983;font:16px/1.4 Warda,system-ui,sans-serif}
nav{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:8px 12px;background:#f9b00f}
nav b{flex:1}
button{font:inherit;font-weight:700;min-height:44px;padding:5px 12px 0;border:0;border-radius:12px;background:#fff;color:#293983;cursor:pointer}
button[aria-pressed=true]{background:#293983;color:#fff}button:focus-visible{outline:3px solid #293983;outline-offset:2px}
main{position:relative;min-height:0}iframe{position:absolute;inset:0;width:100%;height:100%;border:0}[hidden]{display:none}
</style></head><body>
<nav><b>نسخة تجريبية</b><button type="button" id="bAdmin" aria-pressed="true">لوحة التحكم</button><button type="button" id="bMenu" aria-pressed="false">منيو الزبون</button></nav>
<main><iframe id="fAdmin" title="لوحة التحكم"></iframe><iframe id="fMenu" title="منيو الزبون" hidden></iframe></main>
<script>{
${rules}
const $=i=>document.getElementById(i),KEY='warda-demo';
const SEED=${read('menu.json').replace(/</g, '\\u003c')}.cats;
let db={v:[{id:0,note:'النسخة الأصلية',at:0,data:SEED}],pics:{}};
try{const s=JSON.parse(localStorage.getItem(KEY));if(s?.v?.length)db=s}catch{}
const top1=()=>db.v[db.v.length-1],keep=()=>{db.v=db.v.slice(-40);try{localStorage.setItem(KEY,JSON.stringify(db))}catch{}};
const push=(base,data,note)=>{if(base!==top1().id)return[409,{error:'conflict',message:'أكو شخص ثاني عدل.'}];db.v.push({id:base+1,note,at:Date.now(),data});keep();return[200,{version:base+1,cats:data}]};
function answer(method,url,body){
  const r=method+' '+url,b=()=>JSON.parse(body);
  if(r==='GET /api/menu')return[200,{cats:publicMenu(top1().data)}];
  if(r==='GET /api/auth')return[200,{salt:'demo',in:true}];
  if(r==='GET /api/admin/menu')return[200,{version:top1().id,cats:top1().data}];
  if(r==='PUT /api/admin/menu'){const x=b();try{return push(x.version,cleanMenu(x.cats),x.note)}catch(e){return[400,{error:'invalid',message:e.message}]}}
  if(r==='POST /api/admin/image'){const id='u/'+[...crypto.getRandomValues(new Uint8Array(16))].map(x=>x.toString(16).padStart(2,'0')).join('');db.pics[id]=body;return[200,{img:id}]}
  if(r==='GET /api/admin/history')return[200,{items:db.v.filter(x=>x.id).reverse().map(({id,note,at})=>({id,note,at}))}];
  if(r==='POST /api/admin/restore'){const x=b(),o=db.v.find(v=>v.id===x.id);return o||x.id===0?push(x.version,o?o.data:SEED,'ترجيع نسخة قديمة'):[404,{error:'gone',message:'هاي النسخة ما موجودة.'}]}
  return[400,{error:'demo',message:'هذا الزر يشتغل بالنسخة الحقيقية بس.'}];
}
const show=m=>{$('fAdmin').hidden=m;$('fMenu').hidden=!m;$('bAdmin').ariaPressed=String(!m);$('bMenu').ariaPressed=String(m);if(m)$('fMenu').src='menu.html'};
addEventListener('message',e=>{
  if(e.source!==$('fAdmin').contentWindow&&e.source!==$('fMenu').contentWindow)return;
  if(e.data?.view)return show(true);
  if(!e.data?.k)return;
  const[status,out]=answer(e.data.method,e.data.url,e.data.body);
  e.source.postMessage({k:e.data.k,status,body:out,pics:/auth|api\\/menu/.test(e.data.url)?{...photos,...db.pics}:db.pics},'*');
});
$('bAdmin').onclick=()=>show(false);$('bMenu').onclick=()=>show(true);
let photos={};
fetch('photos.json').then(r=>r.json()).then(p=>{photos=p},()=>{}).then(()=>{$('fAdmin').src='admin/index.html'});
}</script></body></html>`);
