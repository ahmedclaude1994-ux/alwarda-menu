// فحص السيرفر كامل على نسخة محلية، ويا آبل وGoogle وهميين: npm test
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createVerify } from 'node:crypto';

const state = '.wrangler/test', T = state + '/keys', port = 8798, mock = 8797, base = `http://localhost:${port}`, OWNER = 'OWNER-TEST-CODE-1234', TYPE = 'pass.test.warda';
rmSync(state, { recursive: true, force: true }); mkdirSync(T, { recursive: true });
const ssl = (...a) => execFileSync('openssl', a, { stdio: 'pipe' });
ssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', T + '/ca.key', '-out', T + '/ca.pem', '-subj', '/CN=Test WWDR', '-days', '9');
ssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', T + '/k.pem', '-out', T + '/c.csr', '-subj', '/CN=Pass Test/O=Warda');
ssl('x509', '-req', '-in', T + '/c.csr', '-CA', T + '/ca.pem', '-CAkey', T + '/ca.key', '-CAcreateserial', '-out', T + '/c.pem', '-days', '9');
const file = f => readFileSync(`${T}/${f}`, 'utf8');

const seen = []; let apns = 200, old = [];
const fake = createServer((q, r) => { let b = ''; q.on('data', d => b += d); q.on('end', () => {
  if (q.url === '/token') return r.end('{"access_token":"tok","expires_in":3600}');
  seen.push({ m: q.method, u: q.url, h: q.headers, b: JSON.parse(b || '{}') });
  r.statusCode = q.url.startsWith('/3/') ? apns : 200; r.end(JSON.stringify({ messages: old }));
}); }).listen(mock);

const vars = { OWNER_CODE: OWNER, APPLE_TEAM: 'TEAM', APPLE_PASS_TYPE: TYPE, APPLE_CERT: file('c.pem'), APPLE_KEY: file('k.pem'), APPLE_WWDR: file('ca.pem'), GOOGLE_ISSUER: '3388',
  GOOGLE_SA: JSON.stringify({ client_email: 'a@b.c', private_key: file('k.pem'), token_uri: `http://localhost:${mock}/token` }), GOOGLE_API: `http://localhost:${mock}`, APNS_URL: `http://localhost:${mock}` };
writeFileSync(T + '/env', Object.entries(vars).map(([k, v]) => `${k}=${k === 'GOOGLE_SA' ? `'${v}'` : JSON.stringify(v)}`).join('\n'));
execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', state], { stdio: 'pipe' });
const sql = q => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--persist-to', state, '--json', '--command', q], { stdio: 'pipe' }).toString())[0].results;
const srv = spawn('npx', ['wrangler', 'dev', '--port', port, '--persist-to', state, '--env-file', T + '/env', '--test-scheduled'], { stdio: 'pipe', detached: true });
let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, what) => { for (let i = 0; i < 50; i++) { const x = f(); if (x) return x; await wait(100); } throw new Error('ما صار: ' + what); };

const jar = {};
const call = async (as, method, path, body, origin = base) => {
  const r = await fetch(base + path, { method, headers: { ...(method !== 'GET' && { origin }), ...(jar[as] && { cookie: jar[as] }) }, body: body && JSON.stringify(body) });
  const c = r.headers.get('set-cookie'); if (c) jar[as] = c.split(';')[0];
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch {} return { s: r.status, j, t };
};
const cron = (c = '* * * * *') => fetch(`${base}/__scheduled?cron=${encodeURIComponent(c)}`).then(r => r.text());
let n = 0; const ok = name => console.log('ok', ++n, name);

try {
  for (let i = 0; ; i++) { try { await fetch(base + '/api/wallets'); break; } catch { if (i > 60) throw new Error(log); await wait(500); } }

  let r = await call('x', 'GET', '/api/wallets'); assert.deepEqual(r.j, { apple: true, google: true });
  const c = (await call('x', 'POST', '/api/save', { wallet: 'apple' })).j; assert.match(c.id, /^[a-f0-9]{20}$/); assert.equal(c.url, `/p/${c.id}.pkpass`);
  assert.equal((await call('x', 'POST', '/api/save', { wallet: 'apple', id: c.id })).j.id, c.id); assert.equal(sql('SELECT * FROM cards').length, 1); ok('ضغطة وحدة تحفظ البطاقة، والتكرار ما يسوي بطاقة ثانية');

  for (const [m, p] of [['GET', '/api/owner'], ['POST', '/api/send'], ['POST', '/api/logout']]) assert.equal((await call('x', m, p, m === 'GET' ? undefined : { text: 'x' })).s, 401, p);
  assert.equal((await call('o', 'POST', '/api/login', { code: 'WRONG' })).s, 401);
  assert.equal((await call('o', 'POST', '/api/login', { code: OWNER }, 'https://evil.example')).s, 403);
  assert.equal((await call('o', 'POST', '/api/login', { code: OWNER.toLowerCase() })).s, 200); ok('الإرسال لصاحب المطعم بس');

  // آبل: ملف البطاقة والتوقيع
  const pk = Buffer.from(await (await fetch(`${base}/p/${c.id}.pkpass`)).arrayBuffer()); writeFileSync(T + '/x.pkpass', pk);
  execFileSync('unzip', ['-tq', T + '/x.pkpass']); execFileSync('unzip', ['-qo', T + '/x.pkpass', '-d', T + '/x']);
  ssl('cms', '-verify', '-inform', 'DER', '-binary', '-in', T + '/x/signature', '-content', T + '/x/manifest.json', '-CAfile', T + '/ca.pem', '-purpose', 'any', '-out', '/dev/null');
  const man = JSON.parse(file('x/manifest.json')); for (const [f, h] of Object.entries(man)) assert.equal(execFileSync('sha1sum', [`${T}/x/${f}`]).toString().slice(0, 40), h);
  writeFileSync(T + '/bad.json', 'x'); assert.throws(() => ssl('cms', '-verify', '-inform', 'DER', '-binary', '-in', T + '/x/signature', '-content', T + '/bad.json', '-CAfile', T + '/ca.pem', '-purpose', 'any'));
  const pass = JSON.parse(file('x/pass.json')); assert.equal(pass.serialNumber, c.id); ok('بطاقة الآيفون موقّعة صح');

  const dev = `/w/v1/devices/dev1/registrations/${TYPE}`, auth = { authorization: 'ApplePass ' + pass.authenticationToken }, push = '{"pushToken":"aaaabbbbccccddddeeee"}';
  const w = async (m, p, h = {}, body) => fetch(base + p, { method: m, headers: h, body });
  assert.equal((await w('POST', `${dev}/${c.id}`, { authorization: 'ApplePass no' }, push)).status, 401);
  assert.equal((await w('POST', `${dev}/${c.id}`, auth, push)).status, 201); assert.equal((await w('POST', `${dev}/${c.id}`, auth, push)).status, 200);
  assert.equal((await w('GET', `/w/v1/passes/${TYPE}/${c.id}`)).status, 401); ok('تسجيل الآيفون');

  assert.equal((await w('GET', dev)).status, 200); const first = (await (await w('GET', dev)).json()).lastUpdated;

  const a = (await call('y', 'POST', '/api/save', { wallet: 'google' })).j, [h, p, sig] = a.url.split('/save/')[1].split('.');
  assert(createVerify('RSA-SHA256').update(`${h}.${p}`).verify(file('k.pem'), Buffer.from(sig, 'base64url')));
  assert.equal(JSON.parse(Buffer.from(p, 'base64url')).payload.genericObjects[0].cardTitle.defaultValue.value, 'الوردة'); ok('بطاقة الأندرويد موقّعة صح');

  old = Array.from({ length: 9 }, (_, i) => ({ id: 'm' + i }));
  assert.equal((await call('o', 'POST', '/api/send', { text: 'نص ما الوردة' })).s, 200);
  await until(() => seen.find(x => x.u === '/3/device/aaaabbbbccccddddeeee' && x.h['apns-topic'] === TYPE), 'apns');
  await until(() => seen.find(x => x.u.endsWith('/addMessage') && x.b.message.body === 'نص ما الوردة' && x.b.message.messageType === 'TEXT_AND_NOTIFY'), 'google');
  assert.equal(seen.find(x => x.m === 'PATCH').b.messages.length, 4);
  r = await (await w('GET', `${dev}?passesUpdatedSince=${first}`)).json(); assert.deepEqual(r.serialNumbers, [c.id]); assert.equal((await w('GET', `${dev}?passesUpdatedSince=${r.lastUpdated}`)).status, 204);
  const get = async () => Buffer.from(await (await w('GET', `/w/v1/passes/${TYPE}/${c.id}`, auth)).arrayBuffer()).toString();
  assert.match(await get(), /نص ما الوردة"/); ok('الإشعار يوصل للآيفون والأندرويد');

  await call('o', 'POST', '/api/send', { text: 'نص ما الوردة' }); assert.match(await get(), /نص ما الوردة\u200c"/); ok('نفس النص مرتين يطلع إشعار');
  assert.equal((await call('o', 'POST', '/api/send', { text: ' ' })).s, 400); assert.equal((await call('o', 'POST', '/api/send', { text: 'x'.repeat(121) })).s, 400);
  const race = await Promise.all([1, 2, 3].map(i => call('o', 'POST', '/api/send', { text: 'ث' + i }))); assert.deepEqual(race.map(x => x.s).sort(), [200, 429, 429]); ok('3 إشعارات باليوم كحد أعلى');
  r = (await call('o', 'GET', '/api/owner')).j; assert.deepEqual([r.iphone, r.android, r.week, r.sent, r.messages.length], [1, 1, 2, 3, 3]); ok('عدد العملاء');

  // جمهور كبير: ينرسل على دفعات بدون ما يضيع أحد، والمشكلة المؤقتة تنعاد
  await wait(500); sql('DELETE FROM messages'); sql("INSERT INTO devices SELECT 'd' || value, 'token-number-' || (1000 + value) FROM generate_series(1, 90)".replace('generate_series(1, 90)', "json_each('[" + Array.from({ length: 90 }, (_, i) => i + 1) + "]')"));
  await call('o', 'POST', '/api/send', { text: 'للكل' }); await wait(500); await cron(); await wait(500); await cron(); await wait(500);
  assert.equal(new Set(seen.filter(x => x.u.startsWith('/3/device/token-number-')).map(x => x.u)).size, 90); assert.equal((await call('o', 'GET', '/api/owner')).j.waiting, 0); ok('90 جهاز على دفعات');
  apns = 500; await call('o', 'POST', '/api/send', { text: 'تعطل' }); await wait(500); assert((await call('o', 'GET', '/api/owner')).j.waiting > 40); ok('إذا آبل تعطلت ينعاد الإرسال');
  apns = 410; sql('UPDATE outbox SET due = 0'); for (let i = 0; i < 4; i++) { await cron(); await wait(400); } assert.equal(sql('SELECT * FROM devices').length, 0); assert.equal((await call('o', 'GET', '/api/owner')).j.iphone, 0); ok('اللي مسح البطاقة ينشال من العدد');

  for (let i = 0; i < 10; i++) await call('z', 'POST', '/api/login', { code: 'NO' + i }); assert.equal((await call('z', 'POST', '/api/login', { code: OWNER })).s, 429); ok('التخمين مسدود');
  for (const p of ['/', '/owner/']) assert.match((await fetch(base + p)).headers.get('content-security-policy'), /script-src 'self'/); ok('الصفحات');
  if (process.env.KEEP) await wait(+process.env.KEEP);
} catch (e) { console.error(log.slice(-3000)); throw e; } finally { fake.close(); try { process.kill(-srv.pid); } catch {} }
