// فحص السيرفر كامل على نسخة محلية: node test/run.mjs (بعد npm run build)
import { spawn, execFileSync } from 'node:child_process';
import { rmSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const state = '.wrangler/test', port = 8799, base = `http://localhost:${port}`, CODE = 'TEST-CODE-1234-5678';
rmSync(state, { recursive: true, force: true });
execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', state], { stdio: 'pipe' });
const srv = spawn('npx', ['wrangler', 'dev', '--port', port, '--persist-to', state, '--var', `SETUP_CODE:${CODE}`], { stdio: 'pipe', detached: true });
let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
const stop = () => { try { process.kill(-srv.pid); } catch {} };

let cookie = '';
const call = async (method, path, body, { origin = base, auth = true, raw } = {}) => {
  const r = await fetch(base + path, { method, redirect: 'manual', headers: { ...(method !== 'GET' && { origin }), ...(auth && cookie && { cookie }) }, body: raw || (body && JSON.stringify(body)) });
  const set = r.headers.get('set-cookie'); if (set && auth) cookie = set.split(';')[0];
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch {}
  return { s: r.status, j, t, h: r.headers };
};
const key = s => createHash('sha256').update(s).digest('hex'), salt = 'a'.repeat(32);
let n = 0; const ok = (name) => console.log('ok', ++n, name);

try {
  for (let i = 0; ; i++) { try { await fetch(base + '/api/menu'); break; } catch { if (i > 60) throw new Error(log); await new Promise(r => setTimeout(r, 500)); } }

  let r = await call('GET', '/api/menu'); assert.equal(r.s, 200); assert.equal(r.j.cats.flatMap(c => c.items).length, 104); ok('المنيو الأصلي قبل أي تعديل');
  r = await call('GET', '/'); assert.match(r.t, /await loadMenu\(\)/); r = await call('GET', '/admin/'); assert.match(r.h.get('content-security-policy'), /script-src 'self'/); ok('الصفحات');
  r = await call('GET', '/v2/'); assert.equal(r.s, 302); assert.equal((await call('GET', '/nope')).s, 404); ok('روابط النسخ القديمة تروح للمنيو');

  for (const [m, p] of [['GET', '/api/admin/menu'], ['PUT', '/api/admin/menu'], ['POST', '/api/admin/image'], ['GET', '/api/admin/history'], ['POST', '/api/admin/restore'], ['POST', '/api/password'], ['POST', '/api/logout']])
    assert.equal((await call(m, p, m === 'GET' ? undefined : {})).s, 401, p);
  ok('كلشي بالإدارة مسدود بدون دخول');
  assert.equal((await call('POST', '/api/setup', { code: 'WRONG', salt, key: key('a') })).s, 401);
  assert.equal((await call('POST', '/api/setup', { code: CODE, salt, key: key('a') }, { origin: 'https://evil.example' })).s, 403);
  assert.equal((await call('POST', '/api/setup', { code: CODE.toLowerCase(), salt, key: key('a') })).s, 200); ok('التفعيل بالرمز بس');

  const m = (await call('GET', '/api/admin/menu')).j; assert.equal(m.version, 0);
  m.cats[0].items[0].p = 3500; m.cats[0].items[1].hide = true; m.cats.push({ id: 'new', name: 'فارغ', items: [] });
  r = await call('PUT', '/api/admin/menu', m); assert.equal(r.j.version, 1);
  let pub = (await call('GET', '/api/menu', null, { auth: false })).j.cats;
  assert.equal(pub[0].items[0].p, 3500); assert.equal(pub[0].items.length, 15); assert.equal(pub.length, 6); assert(!JSON.stringify(pub).includes('حمص بغداد')); ok('السعر يتغير والمخفي ما يطلع للزبون');
  assert.equal((await call('PUT', '/api/admin/menu', m)).s, 409); ok('جهازين بنفس الوقت: الثاني ما يمسح شغل الأول');

  const bad = f => { const c = structuredClone(m); c.version = 1; f(c.cats); return call('PUT', '/api/admin/menu', c); };
  for (const f of [c => c[0].items[0].p = -5, c => c[0].items[0].p = '3000', c => c[0].items[0].n = ' ', c => c[0].items[0].img = '../x', c => c[0].items[0].img = 'a" onerror="x', c => c[1].id = c[0].id, c => c.length = 0, c => c.forEach(x => x.items.forEach(i => i.hide = true))])
    assert.equal((await bad(f)).s, 400, String(f));
  assert.equal((await call('GET', '/api/admin/menu')).j.version, 1); ok('التعديل الغلط ما ينحفظ');

  const webp = readFileSync('dist/img/hummus-tahini.webp');
  r = await call('POST', '/api/admin/image', null, { raw: webp }); assert.match(r.j.img, /^u\//);
  const im = await fetch(`${base}/img/${r.j.img}.webp`); assert.equal(im.headers.get('content-type'), 'image/webp'); assert(Buffer.from(await im.arrayBuffer()).equals(webp));
  assert.equal((await call('POST', '/api/admin/image', null, { raw: '<svg onload=alert(1)>' })).s, 400);
  assert.equal((await call('POST', '/api/admin/image', null, { raw: Buffer.concat([webp, Buffer.alloc(1_600_000)]) })).s, 413); ok('الصور');

  r = await call('POST', '/api/admin/restore', { id: 0, version: 1 }); assert.equal(r.j.version, 2);
  assert.equal((await call('GET', '/api/menu')).j.cats[0].items[0].p, 3000);
  r = await call('POST', '/api/admin/restore', { id: 1, version: 2 }); assert.equal(r.j.cats[0].items[0].p, 3500);
  assert.equal((await call('GET', '/api/admin/history')).j.items.length, 3); ok('الترجيع');

  const oldCookie = cookie;
  assert.equal((await call('POST', '/api/password', { old: key('x'), salt, key: key('b') })).s, 403);
  assert.equal((await call('POST', '/api/password', { old: key('a'), salt, key: key('b') })).s, 200);
  assert.equal((await fetch(base + '/api/admin/menu', { headers: { cookie: oldCookie } })).status, 401); ok('تغيير كلمة السر يطلع الأجهزة القديمة');
  await call('POST', '/api/logout', {}); assert.equal((await call('GET', '/api/admin/menu')).s, 401); ok('الخروج');
  assert.equal((await call('POST', '/api/login', { key: key('a') })).s, 401);
  assert.equal((await call('POST', '/api/login', { key: key('b') })).s, 200);
  let last; for (let i = 0; i < 9; i++) last = await call('POST', '/api/login', { key: key('z') }, { auth: false });
  assert.equal(last.s, 429); assert.equal((await call('POST', '/api/login', { key: key('b') }, { auth: false })).s, 429); ok('التخمين ينسد');
  console.log('كل الفحوص نجحت');
} catch (e) { console.error(e, log.slice(-1500)); process.exitCode = 1; } finally { stop(); }
