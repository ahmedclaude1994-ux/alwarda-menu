// بطاقة الوردة: الزبون يحفظها من الكود، وصاحب المطعم يرسل إشعار لكل من حفظها
import { appleReady, applePush, pkpass } from './apple.js';
import { googleReady, googleMessage, saveLink } from './google.js';

const DAY = 864e5, SESSION = 90 * DAY, BATCH = 40, A_DAY = 3;
const WELCOME = 'أهلاً بيك بالوردة';

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers } });
class Fail extends Error { constructor(status, message) { super(message); this.status = status; } }

const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const random = n => hex(crypto.getRandomValues(new Uint8Array(n)));

/* ---- الدخول ---- OWNER_CODE سر بالاستضافة، 16 حرف أو أكثر */
const cookieOf = req => /(?:^|;\s*)__Host-card=([a-f0-9]{64})/.exec(req.headers.get('cookie') || '')?.[1];
const setCookie = (v, age) => ({ 'set-cookie': `__Host-card=${v}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}` });
const norm = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
async function loggedIn(req, env) {
  const c = cookieOf(req);
  return !!c && !!(await env.DB.prepare('SELECT 1 FROM sessions WHERE hash = ? AND expires > ?').bind(await sha(c), Date.now()).first());
}
async function throttle(req, env, what, max) {
  let ip = req.headers.get('cf-connecting-ip') || 'local';
  if (ip.includes(':')) ip = ip.split(':').slice(0, 4).join(':');
  const key = what + ip, now = Date.now();
  const res = await env.DB.batch([
    env.DB.prepare('DELETE FROM attempts WHERE at < ?').bind(now - 15 * 60e3),
    env.DB.prepare('INSERT INTO attempts VALUES (?, ?)').bind(key, now),
    env.DB.prepare('SELECT COUNT(*) c FROM attempts WHERE key = ?').bind(key),
  ]);
  if (res[2].results[0].c > max) throw new Fail(429, 'محاولات هواية. جرب بعد ربع ساعة.');
}
async function body(req) {
  const t = await req.text();
  if (t.length > 5_000) throw new Fail(413, 'البيانات كبيرة.');
  let b; try { b = JSON.parse(t); } catch {}
  if (!b || typeof b !== 'object') throw new Fail(400, 'الطلب مو صحيح.');
  return b;
}

/* ---- البطاقات والإشعارات ---- */
const cardById = (env, id) => /^[a-f0-9]{20}$/.test(id) ? env.DB.prepare('SELECT * FROM cards WHERE id = ?').bind(id).first() : null;

// الآيفون يطلع إشعار بس إذا النص تغيّر، فالنص المكرر ينضاف إله حرف ما ينشاف
async function latest(env) {
  const { results: [a, b] } = await env.DB.prepare('SELECT text, at FROM messages ORDER BY id DESC LIMIT 2').all();
  return a ? { text: a.text + (a.text === b?.text ? '\u200c' : ''), at: a.at } : { text: WELCOME, at: 1 };
}

async function send(env, ctx, b) {
  const text = String(b.text || '').trim(), now = Date.now();
  if (!text || text.length > 120) throw new Fail(400, 'اكتب الإشعار بأقل من 120 حرف.');
  const r = await env.DB.batch([
    env.DB.prepare('INSERT INTO messages (text, at) SELECT ?1, ?2 WHERE (SELECT COUNT(*) FROM messages WHERE at > ?3) < ?4 RETURNING id').bind(text, now, now - DAY, A_DAY),
    env.DB.prepare("INSERT INTO outbox (kind, target) SELECT 'google', id FROM messages WHERE at = ?").bind(now),
    env.DB.prepare("INSERT INTO outbox (kind, target) SELECT 'apple', push FROM devices WHERE EXISTS (SELECT 1 FROM messages WHERE at = ?)").bind(now),
  ]);
  if (!r[0].results.length) throw new Fail(429, 'وصلت 3 إشعارات بآخر 24 ساعة، وهذا حد Google.');
  ctx.waitUntil(drain(env));
}

// كل تشغيلة ترسل 40 بس، لأن الخطة المجانية تسمح بـ 50 اتصال. الباقي بالدقيقة الجاية
async function drain(env) {
  const { results } = await env.DB.prepare('DELETE FROM outbox WHERE id IN (SELECT id FROM outbox WHERE due <= ? ORDER BY id LIMIT ?) RETURNING *').bind(Date.now(), BATCH).all();
  await Promise.all(results.map(async o => {
    let r = 'ok';
    try {
      if (o.kind === 'apple') {
        r = await applePush(env, o.target);
        if (r === 'gone') await env.DB.batch([
          env.DB.prepare('DELETE FROM regs WHERE device IN (SELECT id FROM devices WHERE push = ?)').bind(o.target),
          env.DB.prepare('DELETE FROM devices WHERE push = ?').bind(o.target)]);
      } else if (googleReady(env)) {
        const m = await env.DB.prepare('SELECT text FROM messages WHERE id = ?').bind(+o.target).first();
        r = await googleMessage(env, m.text, 'm' + o.target);
      }
    } catch (e) { console.error(e); r = 'retry'; }
    if (r === 'retry' && o.tries < 4)
      await env.DB.prepare('INSERT INTO outbox (kind, target, tries, due) VALUES (?, ?, ?, ?)').bind(o.kind, o.target, o.tries + 1, Date.now() + 60e3 * 4 ** o.tries).run();
  }));
}

/* ---- خدمة التحديث اللي يطلبها الآيفون ---- */
async function wallet(req, env, path) {
  const none = s => new Response(null, { status: s });
  if (req.method === 'POST' && path === '/w/v1/log') { console.log('apple', (await req.text()).slice(0, 2000)); return none(200); }
  const authed = async id => {
    const c = await cardById(env, id);
    return c && req.headers.get('authorization') === 'ApplePass ' + c.token ? c : null;
  };
  let m = /^\/w\/v1\/devices\/([\w-]{1,100})\/registrations\/([^/]+)(?:\/([a-f0-9]{20}))?$/.exec(path);
  if (m) {
    const [, device, type, id] = m;
    if (decodeURIComponent(type) !== env.APPLE_PASS_TYPE) return none(404);
    if (!id && req.method === 'GET') {
      const since = +new URL(req.url).searchParams.get('passesUpdatedSince') || 0;
      const { at } = await latest(env);
      const { results } = await env.DB.prepare('SELECT card FROM regs WHERE device = ? AND ? < ?').bind(device, since, at).all();
      return results.length ? json({ serialNumbers: results.map(r => r.card), lastUpdated: String(at) }) : none(204);
    }
    if (!id || !(await authed(id))) return none(401);
    if (req.method === 'POST') {
      const token = (await body(req)).pushToken;
      if (typeof token !== 'string' || !/^[\w-]{16,200}$/.test(token)) return none(400);
      const r = await env.DB.batch([
        env.DB.prepare('INSERT INTO devices VALUES (?1, ?2) ON CONFLICT (id) DO UPDATE SET push = ?2').bind(device, token),
        env.DB.prepare('INSERT OR IGNORE INTO regs VALUES (?, ?)').bind(device, id)]);
      return none(r[1].meta.changes ? 201 : 200);
    }
    if (req.method === 'DELETE') {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM regs WHERE device = ? AND card = ?').bind(device, id),
        env.DB.prepare('DELETE FROM devices WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM regs WHERE device = ?1)').bind(device)]);
      return none(200);
    }
  }
  m = /^\/w\/v1\/passes\/([^/]+)\/([a-f0-9]{20})$/.exec(path);
  if (m && req.method === 'GET') {
    const c = decodeURIComponent(m[1]) === env.APPLE_PASS_TYPE && await authed(m[2]);
    return c ? passFile(req, env, c) : none(401);
  }
  return none(404);
}
async function passFile(req, env, c) {
  const { text, at } = await latest(env);
  const data = await pkpass(c, text, env, new URL(req.url).origin, Date.now());
  return new Response(data, { headers: { 'content-type': 'application/vnd.apple.pkpass', 'content-disposition': 'attachment; filename="alwarda.pkpass"', 'cache-control': 'no-store', 'last-modified': new Date(at).toUTCString() } });
}

/* ---- الطلبات ---- */
async function api(req, env, ctx, url) {
  const route = `${req.method} ${url.pathname}`;
  if (req.method !== 'GET' && req.headers.get('origin') !== url.origin) throw new Fail(403, 'الطلب مرفوض.');

  if (route === 'GET /api/wallets') return json({ apple: appleReady(env), google: googleReady(env) });
  // ضغطة وحدة: تنعمل البطاقة ويرجع رابط حفظها. إذا الموبايل عنده بطاقة، يرجع نفسها
  if (route === 'POST /api/save') {
    const b = await body(req), google = b.wallet === 'google';
    if (!(google ? googleReady : appleReady)(env)) throw new Fail(503, 'هاي المحفظة بعدها ما مفعلة.');
    let c = await cardById(env, String(b.id));
    if (!c) {
      await throttle(req, env, 'save:', 60); // زبائن المطعم على نفس الواي فاي
      c = { id: random(10), token: random(16) };
      await env.DB.prepare('INSERT INTO cards (id, token, created) VALUES (?, ?, ?)').bind(c.id, c.token, Date.now()).run();
    }
    if (google) await env.DB.prepare('UPDATE cards SET google = 1 WHERE id = ?').bind(c.id).run();
    return json({ id: c.id, url: google ? await saveLink(c, env, url.origin) : `/p/${c.id}.pkpass` });
  }
  if (route === 'POST /api/login') {
    await throttle(req, env, 'login:', 10);
    const master = norm(env.OWNER_CODE);
    if (master.length < 16 || (await sha(norm((await body(req)).code))) !== (await sha(master))) throw new Fail(401, 'الرمز غلط.');
    const token = random(32);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessions WHERE expires < ?').bind(Date.now()),
      env.DB.prepare('INSERT INTO sessions VALUES (?, ?)').bind(await sha(token), Date.now() + SESSION)]);
    return json({ ok: true }, 200, setCookie(token, SESSION / 1000));
  }

  if (!(await loggedIn(req, env))) throw new Fail(401, 'لازم تسجل دخول.');
  if (route === 'POST /api/logout') {
    await env.DB.prepare('DELETE FROM sessions WHERE hash = ?').bind(await sha(cookieOf(req))).run();
    return json({ ok: true }, 200, setCookie('', 0));
  }
  if (route === 'POST /api/send') { await send(env, ctx, await body(req)); return json({ ok: true }); }
  if (route === 'GET /api/owner') {
    const now = Date.now(), one = async (q, ...a) => (await env.DB.prepare(q).bind(...a).first()).n;
    const HAS = '(google = 1 OR id IN (SELECT card FROM regs))';
    const [iphone, android, week, sent, waiting, list] = await Promise.all([
      one('SELECT COUNT(DISTINCT card) n FROM regs'), one('SELECT COUNT(*) n FROM cards WHERE google = 1'),
      one(`SELECT COUNT(*) n FROM cards WHERE created > ? AND ${HAS}`, now - 7 * DAY),
      one('SELECT COUNT(*) n FROM messages WHERE at > ?', now - DAY), one('SELECT COUNT(*) n FROM outbox'),
      env.DB.prepare('SELECT text, at FROM messages ORDER BY id DESC LIMIT 20').all()]);
    return json({ iphone, android, week, sent, waiting, messages: list.results });
  }
  throw new Fail(404, 'ما موجود.');
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    try {
      if (url.pathname.startsWith('/api/')) return await api(req, env, ctx, url);
      if (url.pathname.startsWith('/w/') && appleReady(env)) return await wallet(req, env, url.pathname);
      const p = /^\/p\/([a-f0-9]{20})\.pkpass$/.exec(url.pathname);
      if (p && req.method === 'GET' && appleReady(env)) {
        const c = await cardById(env, p[1]);
        if (c) return await passFile(req, env, c);
      }
      return new Response('الصفحة ما موجودة', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    } catch (e) {
      if (e instanceof Fail) return json({ message: e.message }, e.status);
      console.error(e);
      return json({ message: 'صار خلل بالسيرفر. جرب بعد شوية.' }, 500);
    }
  },
  async scheduled(event, env) { await drain(env); },
};
