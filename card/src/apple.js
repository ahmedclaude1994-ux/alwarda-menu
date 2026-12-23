// بطاقة الآيفون: ملف pkpass موقّع بشهادة المطعم، وإشعار التحديث
export const BRANCHES = 'الكرادة خارج\nالكرادة، تقاطع الشروق\nشارع فلسطين، تقاطع النخيل';

const enc = new TextEncoder();
const bytes = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0; for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

/* ---- DER ---- */
const der = (tag, ...parts) => {
  const body = bytes(...parts), n = body.length;
  const len = n < 128 ? [n] : n < 256 ? [0x81, n] : n < 65536 ? [0x82, n >> 8, n & 255] : [0x83, n >> 16, (n >> 8) & 255, n & 255];
  return bytes([tag, ...len], body);
};
const read = (b, at) => { // عنصر DER يبدي من at
  let n = b[at + 1], h = 2;
  if (n > 127) { const k = n & 127; n = 0; for (let i = 0; i < k; i++) n = n * 256 + b[at + 2 + i]; h += k; }
  return { start: at, body: at + h, end: at + h + n };
};
const issuerAndSerial = cert => {
  const tbs = read(cert, read(cert, 0).body);
  let el = read(cert, tbs.body);
  if (cert[el.start] === 0xa0) el = read(cert, el.end);        // version
  const serial = el, issuer = read(cert, read(cert, serial.end).end); // بعد signature
  return der(0x30, cert.slice(issuer.start, issuer.end), cert.slice(serial.start, serial.end));
};
const OID = {
  data: [6, 9, 42, 134, 72, 134, 247, 13, 1, 7, 1], signed: [6, 9, 42, 134, 72, 134, 247, 13, 1, 7, 2],
  type: [6, 9, 42, 134, 72, 134, 247, 13, 1, 9, 3], digest: [6, 9, 42, 134, 72, 134, 247, 13, 1, 9, 4], time: [6, 9, 42, 134, 72, 134, 247, 13, 1, 9, 5],
  sha256: [6, 9, 96, 134, 72, 1, 101, 3, 4, 2, 1], rsa: [6, 9, 42, 134, 72, 134, 247, 13, 1, 1, 1],
};
const NULL = [5, 0], INT1 = [2, 1, 1];
const pem = s => Uint8Array.from(atob(s.replace(/-----[^-]+-----|\s/g, '')), c => c.charCodeAt(0));
export const importKey = s => crypto.subtle.importKey('pkcs8', pem(s), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);

// PKCS #7 منفصل، مثل ما تطلبه آبل
async function sign(data, env, now) {
  const cert = pem(env.APPLE_CERT), wwdr = pem(env.APPLE_WWDR), alg = der(0x30, OID.sha256, NULL);
  const stamp = new Date(now).toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z';
  const attrs = bytes(
    der(0x30, OID.type, der(0x31, OID.data)),
    der(0x30, OID.time, der(0x31, der(0x17, enc.encode(stamp)))),
    der(0x30, OID.digest, der(0x31, der(0x04, new Uint8Array(await crypto.subtle.digest('SHA-256', data))))));
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', await importKey(env.APPLE_KEY), der(0x31, attrs)));
  const signer = der(0x30, INT1, issuerAndSerial(cert), alg, der(0xa0, attrs), der(0x30, OID.rsa, NULL), der(0x04, sig));
  const signedData = der(0x30, INT1, der(0x31, alg), der(0x30, OID.data), der(0xa0, cert, wwdr), der(0x31, signer));
  return der(0x30, OID.signed, der(0xa0, signedData));
}

/* ---- ZIP بدون ضغط ---- */
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = b => { let c = ~0; for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
function zip(files) {
  const le = (...v) => { const d = new DataView(new ArrayBuffer(v.reduce((n, [s]) => n + s, 0))); let i = 0; for (const [s, x] of v) { s === 2 ? d.setUint16(i, x, true) : d.setUint32(i, x, true); i += s; } return new Uint8Array(d.buffer); };
  const local = [], central = []; let at = 0, size = 0;
  for (const [name, data] of files) {
    const n = enc.encode(name), meta = [[2, 0], [2, 0], [2, 0], [2, 0x21], [4, crc(data)], [4, data.length], [4, data.length], [2, n.length], [2, 0]];
    const head = le([4, 0x04034b50], [2, 20], ...meta);
    const entry = le([4, 0x02014b50], [2, 20], [2, 20], ...meta, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]);
    local.push(head, n, data); central.push(entry, n);
    at += head.length + n.length + data.length; size += entry.length + n.length;
  }
  return bytes(...local, ...central, le([4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, at], [2, 0]));
}

export const appleReady = env => !!(env.APPLE_CERT && env.APPLE_KEY && env.APPLE_WWDR && env.APPLE_TEAM && env.APPLE_PASS_TYPE);

export function passJson(card, text, env, origin) {
  return {
    formatVersion: 1, passTypeIdentifier: env.APPLE_PASS_TYPE, teamIdentifier: env.APPLE_TEAM, serialNumber: card.id,
    organizationName: 'الوردة', description: 'بطاقة الوردة', logoText: '',
    webServiceURL: origin + '/w/', authenticationToken: card.token,
    backgroundColor: 'rgb(41,57,131)', foregroundColor: 'rgb(255,255,255)', labelColor: 'rgb(205,212,240)',
    storeCard: {
      // تغيّر هذا الحقل هو اللي يطلع إشعار على شاشة الآيفون
      secondaryFields: [{ key: 'msg', label: 'آخر رسالة', value: text, changeMessage: '%@' }],
      auxiliaryFields: [{ key: 'tel', label: 'اتصل بنا', value: '6044' }],
      backFields: [
        { key: 'full', label: 'آخر رسالة', value: text },
        { key: 'menu', label: 'المنيو', value: 'https://alwardamenu.com/' },
        { key: 'branches', label: 'فروعنا', value: BRANCHES },
        { key: 'phone', label: 'اتصل بنا', value: '6044' },
      ],
    },
  };
}

export async function pkpass(card, text, env, origin, now) {
  const images = { 'icon.png': 'icon-1', 'icon@2x.png': 'icon-2', 'icon@3x.png': 'icon-3', 'logo@2x.png': 'logo-2', 'logo@3x.png': 'logo-3', 'strip@2x.png': 'strip-2', 'strip@3x.png': 'strip-3' };
  const files = [['pass.json', enc.encode(JSON.stringify(passJson(card, text, env, origin)))],
    ...await Promise.all(Object.entries(images).map(async ([name, f]) => {
      const r = await env.ASSETS.fetch(`https://assets.local/img/w/${f}.png`);
      if (!r.ok) throw new Error('image ' + f);
      return [name, new Uint8Array(await r.arrayBuffer())];
    }))];
  const manifest = {};
  for (const [name, data] of files) manifest[name] = [...new Uint8Array(await crypto.subtle.digest('SHA-1', data))].map(b => b.toString(16).padStart(2, '0')).join('');
  const m = enc.encode(JSON.stringify(manifest));
  return zip([...files, ['manifest.json', m], ['signature', await sign(m, env, now)]]);
}

// يرجع: ok أو gone (الجهاز شال البطاقة) أو retry
export async function applePush(env, push) {
  const net = env.APPLE_MTLS || (env.APNS_URL && { fetch: (u, o) => fetch(u, o) });
  if (!net) return 'ok';
  const r = await net.fetch(`${env.APNS_URL || 'https://api.push.apple.com'}/3/device/${push}`, { method: 'POST', headers: { 'apns-topic': env.APPLE_PASS_TYPE }, body: '{}' });
  if (r.ok) return 'ok';
  const why = await r.text();
  console.error('apns', r.status, why);
  return r.status === 410 || /BadDeviceToken|Unregistered/.test(why) ? 'gone' : 'retry';
}
