// منيو الوردة: المنيو العام (قراءة) + لوحة التحكم (بكلمة سر)
import { cleanMenu, publicMenu } from './menu.js';

const DAY = 864e5, SESSION = 30 * DAY, KEEP = 100;
const MAX_IMG = 1_500_000;

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers } });
class Fail extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } }

const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const sha = async s => hex(await crypto.subtle.digest('SHA-256', typeof s === 'string' ? new TextEncoder().encode(s) : s));
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));

async function current(env) {
  const row = await env.DB.prepare('SELECT id, data FROM versions ORDER BY id DESC LIMIT 1').first();
  if (row) return { version: row.id, cats: JSON.parse(row.data) };
  const seed = await env.ASSETS.fetch('https://assets.local/menu.json');
  return { version: 0, cats: (await seed.json()).cats };
}

/* ---- الدخول ----
   المتصفح يمدد كلمة السر بـ PBKDF2 ويرسل الناتج (key)، والسيرفر يخزن SHA-256 مالته بس.
   التمديد بالمتصفح لأن الخطة المجانية تسمح بـ 10ms معالجة لكل طلب. */
const cookieOf = req => /(?:^|;\s*)__Host-warda=([a-f0-9]{64})/.exec(req.headers.get('cookie') || '')?.[1];
const setCookie = (v, age) => ({ 'set-cookie': `__Host-warda=${v}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}` });

async function loggedIn(req, env) {
  const c = cookieOf(req);
  return !!c && !!(await env.DB.prepare('SELECT 1 FROM sessions WHERE hash = ? AND expires > ?').bind(await sha(c), Date.now()).first());
}
async function startSession(env) {
  const token = random();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires < ?').bind(Date.now()),
    env.DB.prepare('INSERT INTO sessions VALUES (?, ?)').bind(await sha(token), Date.now() + SESSION),
  ]);
  return setCookie(token, SESSION / 1000);
}
// 8 محاولات غلط كل ربع ساعة لكل جهاز، و300 بالمجموع
async function throttle(req, env) {
  let ip = req.headers.get('cf-connecting-ip') || 'local';
  if (ip.includes(':')) ip = ip.split(':').slice(0, 4).join(':');
  const now = Date.now(), since = now - 15 * 60e3;
  const [, , mine, all] = await env.DB.batch([
    env.DB.prepare('DELETE FROM attempts WHERE at < ?').bind(since),
    env.DB.prepare('INSERT INTO attempts VALUES (?, ?)').bind(ip, now),
    env.DB.prepare('SELECT COUNT(*) c FROM attempts WHERE ip = ?').bind(ip),
    env.DB.prepare('SELECT COUNT(*) c FROM attempts'),
  ]);
  if (mine.results[0].c > 8 || all.results[0].c > 300) throw new Fail(429, 'slow', 'محاولات هواية. جرب بعد ربع ساعة.');
  return () => env.DB.prepare('DELETE FROM attempts WHERE ip = ?').bind(ip).run();
}
const isKey = k => typeof k === 'string' && /^[a-f0-9]{64}$/.test(k);
async function checkKey(env, key) {
  const row = await env.DB.prepare('SELECT hash FROM auth WHERE id = 1').first();
  return !!row && isKey(key) && (await sha(key)) === row.hash;
}
async function setPassword(env, { salt, key }) {
  if (!isKey(key) || typeof salt !== 'string' || !/^[a-f0-9]{32}$/.test(salt)) throw new Fail(400, 'bad', 'كلمة السر مو صحيحة.');
  // تغيير كلمة السر يطلع كل الأجهزة
  await env.DB.batch([
    env.DB.prepare('INSERT INTO auth VALUES (1, ?1, ?2) ON CONFLICT (id) DO UPDATE SET salt = ?1, hash = ?2').bind(salt, await sha(key)),
    env.DB.prepare('DELETE FROM sessions'),
  ]);
}

async function save(env, base, cats, note) {
  const data = JSON.stringify(cats);
  // رقم النسخة مفتاح أساسي: إذا جهاز ثاني حفظ قبلك، الإضافة تفشل وما يضيع شغله
  const res = await env.DB.prepare(
    'INSERT INTO versions SELECT ?1, ?2, ?3, ?4 WHERE COALESCE((SELECT MAX(id) FROM versions), 0) = ?5')
    .bind(base + 1, data, note, Date.now(), base).run();
  if (!res.meta.changes) throw new Fail(409, 'conflict', 'أكو شخص ثاني عدل المنيو قبلك.');
  await env.DB.prepare('DELETE FROM versions WHERE id <= ?').bind(base + 1 - KEEP).run();
  return { version: base + 1, cats };
}

const imageType = b =>
  b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 ? 'image/png'
  : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg'
  : String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP' ? 'image/webp' : null;

async function body(req) {
  if (+req.headers.get('content-length') > 600_000) throw new Fail(413, 'big', 'البيانات كبيرة.');
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== 'object') throw new Fail(400, 'bad', 'الطلب مو صحيح.');
  return b;
}

async function api(req, env, path) {
  const route = `${req.method} ${path}`;
  if (route === 'GET /api/menu') return json({ cats: publicMenu((await current(env)).cats) });

  if (req.method !== 'GET' && req.headers.get('origin') !== new URL(req.url).origin) throw new Fail(403, 'origin', 'الطلب مرفوض.');

  if (route === 'GET /api/auth') {
    const row = await env.DB.prepare('SELECT salt FROM auth WHERE id = 1').first();
    return json({ salt: row?.salt || null, in: await loggedIn(req, env) });
  }
  if (route === 'POST /api/login') {
    const b = await body(req), ok = await throttle(req, env);
    if (!(await checkKey(env, b.key))) throw new Fail(401, 'wrong', 'كلمة السر غلط.');
    await ok();
    return json({ ok: true }, 200, await startSession(env));
  }
  // أول مرة، أو إذا نسوا كلمة السر: رمز التفعيل محفوظ عند المطعم
  if (route === 'POST /api/setup') {
    const b = await body(req), ok = await throttle(req, env);
    if (!env.SETUP_CODE || env.SETUP_CODE.length < 16) throw new Fail(500, 'config', 'رمز التفعيل بعده ما محطوط بالاستضافة.');
    if (typeof b.code !== 'string' || (await sha(b.code.trim().toUpperCase())) !== (await sha(env.SETUP_CODE.trim().toUpperCase()))) throw new Fail(401, 'wrong', 'رمز التفعيل غلط.');
    await setPassword(env, b);
    await ok();
    return json({ ok: true }, 200, await startSession(env));
  }

  if (!(await loggedIn(req, env))) throw new Fail(401, 'login', 'لازم تسجل دخول.');

  if (route === 'POST /api/logout') {
    await env.DB.prepare('DELETE FROM sessions WHERE hash = ?').bind(await sha(cookieOf(req))).run();
    return json({ ok: true }, 200, setCookie('', 0));
  }
  if (route === 'POST /api/password') {
    const b = await body(req), ok = await throttle(req, env);
    if (!(await checkKey(env, b.old))) throw new Fail(403, 'wrong', 'كلمة السر الحالية غلط.');
    await setPassword(env, b);
    await ok();
    return json({ ok: true }, 200, await startSession(env));
  }
  if (route === 'GET /api/admin/menu') return json(await current(env));
  if (route === 'PUT /api/admin/menu') {
    const b = await body(req);
    if (!Number.isInteger(b.version) || b.version < 0) throw new Fail(400, 'bad', 'الطلب مو صحيح.');
    let cats;
    try { cats = cleanMenu(b.cats); } catch (e) { throw new Fail(400, 'invalid', e.message); }
    return json(await save(env, b.version, cats, String(b.note || 'تعديل').slice(0, 120)));
  }
  if (route === 'POST /api/admin/image') {
    if (+req.headers.get('content-length') > MAX_IMG) throw new Fail(413, 'big', 'الصورة كبيرة.');
    const buf = await req.arrayBuffer(), type = imageType(new Uint8Array(buf, 0, Math.min(12, buf.byteLength)));
    if (buf.byteLength > MAX_IMG) throw new Fail(413, 'big', 'الصورة كبيرة.');
    if (!type) throw new Fail(400, 'type', 'الملف مو صورة.');
    const id = (await sha(buf)).slice(0, 32);
    await env.DB.prepare('INSERT OR IGNORE INTO images VALUES (?, ?, ?, ?)').bind(id, type, buf, Date.now()).run();
    return json({ img: 'u/' + id });
  }
  if (route === 'GET /api/admin/history') {
    const { results } = await env.DB.prepare('SELECT id, note, at FROM versions ORDER BY id DESC LIMIT 50').all();
    return json({ items: results });
  }
  if (route === 'POST /api/admin/restore') {
    const b = await body(req);
    if (!Number.isInteger(b.id) || !Number.isInteger(b.version)) throw new Fail(400, 'bad', 'الطلب مو صحيح.');
    let cats;
    if (b.id === 0) cats = (await (await env.ASSETS.fetch('https://assets.local/menu.json')).json()).cats;
    else {
      const row = await env.DB.prepare('SELECT data FROM versions WHERE id = ?').bind(b.id).first();
      if (!row) throw new Fail(404, 'gone', 'هاي النسخة ما موجودة.');
      cats = JSON.parse(row.data);
    }
    return json(await save(env, b.version, cats, 'ترجيع نسخة قديمة'));
  }
  throw new Fail(404, 'none', 'ما موجود.');
}

export default {
  async fetch(req, env, ctx) {
    const { pathname } = new URL(req.url);
    try {
      const img = /^\/img\/u\/([a-f0-9]{32})\.webp$/.exec(pathname);
      if (img && req.method === 'GET') {
        const hit = await caches.default.match(req);
        if (hit) return hit;
        const row = await env.DB.prepare('SELECT type, data FROM images WHERE id = ?').bind(img[1]).first();
        if (!row) return new Response('', { status: 404 });
        const res = new Response(new Uint8Array(row.data), { headers: { 'content-type': row.type, 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' } });
        ctx.waitUntil(caches.default.put(req, res.clone()));
        return res;
      }
      if (pathname.startsWith('/api/')) return await api(req, env, pathname);
      return new Response('الصفحة ما موجودة', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    } catch (e) {
      if (e instanceof Fail) return json({ error: e.code, message: e.message }, e.status);
      console.error(e);
      return json({ error: 'server', message: 'صار خلل بالسيرفر. جرب بعد شوية.' }, 500);
    }
  },
};
