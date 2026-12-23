// بطاقة الأندرويد: رابط حفظ موقّع، وإشعارات عن طريق Google Wallet API
import { BRANCHES, importKey } from './apple.js';

const b64 = x => btoa(typeof x === 'string' ? unescape(encodeURIComponent(x)) : String.fromCharCode(...x)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const account = env => JSON.parse(env.GOOGLE_SA);
async function jwt(claims, sa) {
  const text = b64('{"alg":"RS256","typ":"JWT"}') + '.' + b64(JSON.stringify(claims));
  return text + '.' + b64(new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', await importKey(sa.private_key), new TextEncoder().encode(text))));
}
export const googleReady = env => !!(env.GOOGLE_SA && env.GOOGLE_ISSUER);

let cached = { until: 0 };
async function access(env) {
  if (cached.until > Date.now()) return cached.token;
  const sa = account(env), iat = Math.floor(Date.now() / 1000);
  const assertion = await jwt({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/wallet_object.issuer', aud: sa.token_uri, iat, exp: iat + 3600 }, sa);
  const r = await fetch(sa.token_uri, { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) });
  if (!r.ok) throw new Error('google token ' + r.status);
  const j = await r.json();
  cached = { token: j.access_token, until: Date.now() + (j.expires_in - 300) * 1000 };
  return cached.token;
}
async function call(env, method, path, body) {
  return fetch(`${env.GOOGLE_API || 'https://walletobjects.googleapis.com'}/walletobjects/v1/${path}`, {
    method, headers: { authorization: 'Bearer ' + await access(env), 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
}
const classId = env => env.GOOGLE_ISSUER + '.warda_card';
const image = url => ({ sourceUri: { uri: url } });
const text = value => ({ defaultValue: { language: 'ar', value } });

export function objectJson(card, env, origin) {
  return {
    id: `${env.GOOGLE_ISSUER}.${card.id}`, classId: classId(env), state: 'ACTIVE',
    cardTitle: text('الوردة'), header: text('بطاقة الوردة'), hexBackgroundColor: '#293983',
    logo: image(origin + '/img/w/logo-square.png'), heroImage: image(origin + '/img/w/hero.png'),
    textModulesData: [{ id: 'phone', header: 'اتصل بنا', body: '6044' }, { id: 'branches', header: 'فروعنا', body: BRANCHES }],
    linksModuleData: { uris: [{ id: 'menu', uri: 'https://alwardamenu.com/', description: 'المنيو' }] },
  };
}
export async function saveLink(card, env, origin) {
  const sa = account(env);
  return 'https://pay.google.com/gp/v/save/' + await jwt({
    iss: sa.client_email, aud: 'google', typ: 'savetowallet', iat: Math.floor(Date.now() / 1000), origins: [origin],
    payload: { genericClasses: [{ id: classId(env) }], genericObjects: [objectJson(card, env, origin)] } }, sa);
}

// رسالة وحدة على الصنف توصل لكل من حفظ البطاقة. الصنف يشيل 10 رسائل كحد أعلى
export async function googleMessage(env, body, id) {
  const path = 'genericClass/' + classId(env);
  const now = await call(env, 'GET', path);
  if (now.status === 404) return 'ok'; // بعد محد حفظ البطاقة
  if (now.ok) {
    const { messages = [] } = await now.json();
    if (messages.length > 8) await call(env, 'PATCH', path, { messages: messages.slice(-4) });
  }
  const r = await call(env, 'POST', path + '/addMessage', { message: { header: 'الوردة', body, id, messageType: 'TEXT_AND_NOTIFY' } });
  if (r.ok) return 'ok';
  const why = await r.text();
  console.error('google message', r.status, why);
  return /quota/i.test(why) ? 'ok' : 'retry';
}
