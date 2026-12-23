const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const pic = img => `../img/${img}.webp`;
const money = v => v.toLocaleString('en-US') + ' د.ع';
const copy = v => JSON.parse(JSON.stringify(v));

let version = 0, cats = [], cat = 0, editing = null, photo = null;

/* ---- السيرفر ---- */
async function api(path, method = 'GET', data) {
  const raw = data instanceof Blob;
  let res;
  try {
    res = await fetch('/api/' + path, { method, headers: data && !raw ? { 'content-type': 'application/json' } : {}, body: data && !raw ? JSON.stringify(data) : data });
  } catch { throw Object.assign(new Error('ماكو اتصال. تأكد من الانترنت وجرب مرة ثانية.'), { code: 'net' }); }
  const out = await res.json().catch(() => ({ message: 'صار خلل. جرب بعد شوية.' }));
  if (!res.ok) {
    if (out.error === 'login') { document.querySelectorAll('dialog[open]').forEach(d => d.close()); gate('login'); }
    throw Object.assign(new Error(out.message || 'صار خلل. جرب بعد شوية.'), { code: out.error });
  }
  return out;
}
async function busy(btn, err, fn) {
  btn.disabled = true; if (err) err.textContent = '';
  try { await fn(); } catch (e) { if (err) err.textContent = e.message; else toast(e.message); }
  btn.disabled = false;
}
const take = r => { version = r.version; cats = r.cats; cat = Math.max(0, Math.min(cat, cats.length - 1)); draw(); };

// كل تعديل ينحفظ مباشرة، وإذا جهاز ثاني سبقك نجيب الجديد بدل ما نمسح شغله
async function change(note, fn) {
  const next = copy(cats);
  fn(next);
  const before = version;
  try { take(await api('admin/menu', 'PUT', { version, cats: next, note })); }
  catch (e) {
    if (e.code !== 'conflict') throw e;
    take(await api('admin/menu'));
    document.querySelectorAll('dialog[open]').forEach(d => d.close());
    toast('أكو شخص ثاني عدل المنيو قبلك. جبنا آخر نسخة، سوي تعديلك مرة ثانية.');
    return false;
  }
  toast('انحفظ وطلع بالمنيو', async () => { take(await api('admin/restore', 'POST', { id: before, version })); toast('رجع مثل ما كان'); });
  return true;
}

let toastTimer;
function toast(msg, undo) {
  const [span, btn] = $('toast').children;
  // النافذة المفتوحة تغطي كل شي، فالرسالة لازم تكون داخلها
  ([...document.querySelectorAll('dialog[open]')].pop() || document.body).append($('toast'));
  span.textContent = msg; btn.hidden = !undo;
  btn.onclick = () => busy(btn, null, undo);
  $('toast').classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('on'), undo ? 8000 : 5000);
}

/* ---- الدخول ---- */
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function stretch(pass, salt) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 600000 }, k, 256));
}
const newSalt = () => hex(crypto.getRandomValues(new Uint8Array(16)));
function checkNew(a, b) {
  if (a.length < 10) throw new Error('كلمة السر لازم 10 أحرف أو أكثر.');
  if (a !== b) throw new Error('الكلمتين مو نفس الشي.');
}
let mode = 'login', salt = null;
function gate(m) {
  mode = m;
  const first = !salt, setup = m === 'setup';
  $('app').hidden = true; $('gate').hidden = false;
  $('gateTitle').textContent = !setup ? 'لوحة تحكم المنيو' : first ? 'أول تشغيل' : 'كلمة سر جديدة';
  $('gateHint').textContent = !setup ? 'اكتب كلمة السر حتى تعدل المنيو.' : 'اكتب رمز التفعيل الموجود بورقة التسليم، واختار كلمة سر.';
  $('codeRow').hidden = $('pass2Row').hidden = !setup;
  $('pass').autocomplete = setup ? 'new-password' : 'current-password';
  $('gateGo').textContent = setup ? 'حفظ ودخول' : 'دخول';
  $('gateSwap').hidden = first; $('gateSwap').textContent = setup ? 'رجوع للدخول' : 'نسيت كلمة السر';
  $('gateErr').textContent = ''; $('pass').value = $('pass2').value = $('code').value = '';
}
$('gateSwap').onclick = () => gate(mode === 'login' ? 'setup' : 'login');
$('gateForm').onsubmit = e => {
  e.preventDefault();
  busy($('gateGo'), $('gateErr'), async () => {
    const pass = $('pass').value;
    if (mode === 'setup') {
      checkNew(pass, $('pass2').value);
      const s = newSalt();
      await api('setup', 'POST', { code: $('code').value, salt: s, key: await stretch(pass, s) });
      salt = s;
    } else {
      salt = (await api('auth')).salt;
      if (!salt) return gate('setup');
      await api('login', 'POST', { key: await stretch(pass, salt) });
    }
    await enter();
  });
};
async function enter() {
  take(await api('admin/menu'));
  $('gate').hidden = true; $('app').hidden = false; $('pass').value = $('pass2').value = $('code').value = '';
}

/* ---- القائمة ---- */
const plain = s => s.toLowerCase().replace(/[\u064b-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
function draw() {
  $('tabs').replaceChildren(...cats.map((c, i) => el('button', { type: 'button', textContent: `${c.name} ${c.items.length}`, ariaPressed: String(i === cat && !$('q').value.trim()), onclick: () => { cat = i; $('q').value = ''; draw(); scrollTo(0, 0); } })));
  const q = plain($('q').value.trim());
  const rows = cats.flatMap((c, ci) => c.items.map((it, i) => ({ it, ci, i }))).filter(r => q ? plain(r.it.n + ' ' + (r.it.en || '')).includes(q) : r.ci === cat);
  $('list').replaceChildren(...(rows.length ? [el('p', { className: 'mute', textContent: 'دوس على الأكلة للتعديل، والزر يخفيها أو يظهرها للزبون.' })] : []), ...rows.map(({ it, ci, i }) => {
    const sw = el('input', { type: 'checkbox', checked: !it.hide, ariaLabel: `${it.n}: ظاهرة للزبون` });
    sw.setAttribute('role', 'switch');
    sw.onchange = async () => {
      const show = sw.checked;
      $('list').inert = true;
      try { await change(`${show ? 'إظهار' : 'إخفاء'} ${it.n}`, m => setHide(m[ci].items[i], !show)); } catch (e) { sw.checked = !show; toast(e.message); }
      $('list').inert = false;
    };
    return el('div', { className: 'it' + (it.hide ? ' hid' : '') },
      el('button', { className: 'open', type: 'button', onclick: () => openDish(ci, i) },
        el('img', { src: pic(it.img), alt: '', loading: 'lazy' }),
        el('div', {}, el('b', { textContent: it.n }), el('span', { textContent: money(it.p) }), ...(it.hide ? [el('span', { className: 'off', textContent: 'مخفية' })] : []))),
      sw);
  }));
  if (!rows.length) $('list').append(el('p', { className: 'empty', textContent: q ? 'ماكو أكلة بهذا الاسم.' : 'هذا القسم فارغ. دوس «إضافة أكلة».' }));
}
const setHide = (it, h) => { if (h) it.hide = true; else delete it.hide; };
$('q').oninput = draw;

/* ---- الأكلة ---- */
// يقبل ٣٠٠٠ و 3,000 و 3000
const price = s => { const t = s.replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, d => d.charCodeAt(0) - 0x6f0).replace(/[\s,،٬.]/g, ''); return /^\d{1,8}$/.test(t) ? +t : NaN; };
function openDish(ci, i) {
  const it = i === undefined ? null : cats[ci].items[i];
  editing = it ? { ci, i } : null; photo = it?.img || null;
  $('dishTitle').textContent = it ? 'تعديل الأكلة' : 'أكلة جديدة';
  $('n').value = it?.n || ''; $('p').value = it ? it.p : ''; $('en').value = it?.en || ''; $('d').value = it?.d || '';
  $('show').checked = !it?.hide; $('dishErr').textContent = '';
  $('sec').replaceChildren(...cats.map((c, k) => el('option', { value: k, textContent: c.name }))); $('sec').value = ci;
  $('orderRow').hidden = $('del').hidden = !it;
  if (it) { $('up').disabled = i === 0; $('down').disabled = i === cats[ci].items.length - 1; }
  calm(); showPhoto(); showPrice();
  $('dish').showModal(); $('dish').scrollTop = 0;
}
const showPhoto = () => { $('dishImg').src = photo ? pic(photo) : '../img/logo-navy.png'; $('pick').textContent = photo ? 'غير الصورة' : 'اختار صورة'; };
const showPrice = () => { const v = price($('p').value); $('pShow').textContent = !$('p').value.trim() ? '' : v ? `يظهر بالمنيو: ${money(v)}` : 'اكتب السعر أرقام بس.'; };
$('p').oninput = showPrice;
$('add').onclick = () => openDish(cat);
$('dishForm').onsubmit = e => {
  e.preventDefault();
  busy($('dishSave'), $('dishErr'), async () => {
    const it = { n: $('n').value.trim(), p: price($('p').value), img: photo };
    if (!it.n) throw new Error('اكتب اسم الأكلة.');
    if (!it.p) throw new Error('السعر لازم أرقام، مثل 3000.');
    if (!photo) throw new Error('اختار صورة للأكلة.');
    if ($('en').value.trim()) it.en = $('en').value.trim();
    if ($('d').value.trim()) it.d = $('d').value.trim();
    setHide(it, !$('show').checked);
    const to = +$('sec').value, from = editing;
    const old = from && cats[from.ci].items[from.i];
    const note = !old ? `إضافة ${it.n}` : old.p !== it.p ? `${it.n}: السعر من ${money(old.p)} إلى ${money(it.p)}` : `تعديل ${it.n}`;
    if (await change(note, m => {
      if (from && from.ci === to) m[to].items[from.i] = it;
      else { if (from) m[from.ci].items.splice(from.i, 1); m[to].items.push(it); }
    })) { closeKeepToast($('dish')); cat = to; draw(); }
  });
};
const closeKeepToast = d => { d.close(); ([...document.querySelectorAll('dialog[open]')].pop() || document.body).append($('toast')); };
const move = (btn, by) => busy(btn, $('dishErr'), async () => {
  const { ci, i } = editing;
  if (await change(`ترتيب ${cats[ci].items[i].n}`, m => { const a = m[ci].items; [a[i], a[i + by]] = [a[i + by], a[i]]; })) editing.i = i + by;
}).then(() => { if (!editing) return; $('up').disabled = editing.i === 0; $('down').disabled = editing.i === cats[editing.ci].items.length - 1; });
$('up').onclick = () => move($('up'), -1);
$('down').onclick = () => move($('down'), 1);
const calm = () => { $('del').classList.remove('sure'); $('del').textContent = 'حذف الأكلة'; };
$('del').onclick = () => {
  if (!$('del').classList.contains('sure')) { $('del').classList.add('sure'); $('del').textContent = 'متأكد؟ دوس مرة ثانية للحذف'; return; }
  busy($('del'), $('dishErr'), async () => {
    const { ci, i } = editing;
    if (await change(`حذف ${cats[ci].items[i].n}`, m => m[ci].items.splice(i, 1))) closeKeepToast($('dish'));
  }).then(calm);
};

/* ---- الصورة ---- */
const cv = $('cv'), g = cv.getContext('2d'), N = cv.width;
let bmp = null, cx = 0, cy = 0;
$('pick').onclick = () => $('file').click();
$('file').onchange = async () => {
  const f = $('file').files[0]; $('file').value = '';
  if (!f) return;
  try {
    const url = URL.createObjectURL(f), im = new Image();
    im.src = url; await im.decode(); URL.revokeObjectURL(url);
    // نصغرها أول حتى الموبايلات القديمة ما تثقل
    const k = Math.min(1, 2000 / Math.max(im.naturalWidth, im.naturalHeight));
    bmp = el('canvas', { width: Math.round(im.naturalWidth * k), height: Math.round(im.naturalHeight * k) });
    const b = bmp.getContext('2d', { willReadFrequently: true });
    b.drawImage(im, 0, 0, bmp.width, bmp.height);
    // صحن مقصوص من قبل (خلفيته شفافة) ما يحتاج قص دائري
    const clear = [[0, 0], [bmp.width - 1, 0], [0, bmp.height - 1], [bmp.width - 1, bmp.height - 1]].every(([x, y]) => b.getImageData(x, y, 1, 1).data[3] < 20);
    $('round').checked = !clear; $('zoom').min = clear ? 0.5 : 1; $('zoom').value = clear ? Math.min(bmp.width, bmp.height) / Math.max(bmp.width, bmp.height) : 1;
    cx = bmp.width / 2; cy = bmp.height / 2; $('cropErr').textContent = '';
    paint(); $('crop').showModal();
  } catch { $('dishErr').textContent = 'ما كدرنا نفتح الصورة. جرب صورة JPG أو PNG.'; }
};
const scale = () => N / Math.min(bmp.width, bmp.height) * $('zoom').value;
function paint(final) {
  const s = scale(), h = N / 2 / s, lim = (v, max) => max < 2 * h ? max / 2 : Math.max(h, Math.min(max - h, v));
  cx = lim(cx, bmp.width); cy = lim(cy, bmp.height);
  g.clearRect(0, 0, N, N);
  g.save();
  const circle = () => { g.beginPath(); g.arc(N / 2, N / 2, N / 2 - 2, 0, 7); };
  if (final && $('round').checked) { circle(); g.clip(); }
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, N / 2 - cx * s, N / 2 - cy * s, bmp.width * s, bmp.height * s);
  g.restore();
  if (!final && $('round').checked) { circle(); g.rect(N, 0, -N, N); g.fillStyle = 'rgba(41,57,131,.72)'; g.fill('evenodd'); circle(); g.strokeStyle = '#f9b00f'; g.lineWidth = 5; g.stroke(); }
}
$('zoom').oninput = $('round').onchange = () => paint();
const fingers = new Map(); let pinch = 0;
cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); fingers.set(e.pointerId, e); pinch = 0; };
cv.onpointermove = e => {
  const was = fingers.get(e.pointerId); if (!was) return;
  fingers.set(e.pointerId, e);
  if (fingers.size > 1) {
    const [a, b] = [...fingers.values()], dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    if (pinch) $('zoom').value = $('zoom').value * dist / pinch;
    pinch = dist;
  } else { const k = N / cv.clientWidth / scale(); cx -= (e.clientX - was.clientX) * k; cy -= (e.clientY - was.clientY) * k; }
  paint();
};
cv.onpointerup = cv.onpointercancel = e => { fingers.delete(e.pointerId); pinch = 0; };
const blobOf = t => new Promise(r => cv.toBlob(r, t, .86));
$('cropGo').onclick = () => busy($('cropGo'), $('cropErr'), async () => {
  paint(true);
  const blob = await blobOf('image/webp'); // سفاري القديم يرجع PNG، والسيرفر يقبله
  paint();
  photo = (await api('admin/image', 'POST', blob)).img;
  showPhoto(); $('crop').close();
});

/* ---- الخيارات ---- */
$('more').onclick = () => $('opts').showModal();
document.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { $('opts').close(); ({ secs: openSecs, hist: openHist, pw: openPw })[b.dataset.open](); });
document.querySelectorAll('dialog').forEach(d => {
  d.addEventListener('click', e => { if (e.target.closest('[data-close]')) d.close(); });
  d.addEventListener('close', () => { if (d.contains($('toast'))) document.body.append($('toast')); });
});
$('logout').onclick = () => busy($('logout'), null, async () => { await api('logout', 'POST'); $('opts').close(); cats = []; gate('login'); });

let secs = [];
function openSecs() { secs = cats.map((c, from) => ({ id: c.id, name: c.name, n: c.items.length, from })); $('secErr').textContent = ''; $('secNew').value = ''; drawSecs(); $('secs').showModal(); }
function drawSecs() {
  const swap = (i, j) => { [secs[i], secs[j]] = [secs[j], secs[i]]; drawSecs(); };
  $('secList').replaceChildren(...secs.map((s, i) => el('div', { className: 'sec' },
    el('input', { value: s.name, maxLength: 40, ariaLabel: 'اسم القسم', oninput: e => { s.name = e.target.value; } }),
    el('button', { className: 'soft', type: 'button', textContent: '↑', ariaLabel: `صعد ${s.name}`, disabled: !i, onclick: () => swap(i, i - 1) }),
    el('button', { className: 'soft', type: 'button', textContent: '↓', ariaLabel: `نزل ${s.name}`, disabled: i === secs.length - 1, onclick: () => swap(i, i + 1) }),
    el('button', { className: 'soft', type: 'button', textContent: '×', ariaLabel: `حذف ${s.name}`, disabled: s.n > 0, onclick: () => { secs.splice(i, 1); drawSecs(); } }))));
}
const addSec = () => { const name = $('secNew').value.trim(); if (name) { secs.push({ id: 's' + newSalt().slice(0, 10), name, n: 0 }); $('secNew').value = ''; drawSecs(); } };
$('secForm').onsubmit = e => { e.preventDefault(); addSec(); };
$('secSave').onclick = () => busy($('secSave'), $('secErr'), async () => {
  addSec();
  if (secs.some(s => !s.name.trim())) throw new Error('أكو قسم بدون اسم.');
  const open = cats[cat]?.id;
  if (await change('تعديل الأقسام', m => { m.splice(0, m.length, ...secs.map(s => ({ id: s.id, name: s.name.trim(), items: s.from === undefined ? [] : cats[s.from].items }))); })) {
    cat = Math.max(0, cats.findIndex(c => c.id === open)); draw(); closeKeepToast($('secs'));
  }
});

async function openHist() {
  $('histList').textContent = 'لحظة...'; $('hist').showModal();
  try {
    const { items } = await api('admin/history');
    const when = t => new Date(t).toLocaleString('ar-IQ-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' });
    const all = items.length < 50 && (!items.length || items.at(-1).id === 1) ? [...items, { id: 0, note: 'النسخة الأصلية' }] : items;
    $('histList').replaceChildren(...all.map((v, k) => {
      const b = el('button', { className: 'soft', type: 'button', textContent: k ? 'رجعها' : 'الحالية', disabled: !k });
      b.onclick = () => busy(b, null, async () => {
        const before = version;
        take(await api('admin/restore', 'POST', { id: v.id, version }));
        $('hist').close(); toast('رجعت النسخة القديمة', async () => { take(await api('admin/restore', 'POST', { id: before, version })); toast('رجع مثل ما كان'); });
      });
      return el('div', { className: 'ver' }, el('div', {}, v.note, el('small', { textContent: v.at ? when(v.at) : 'يوم التسليم' })), b);
    }));
  } catch (e) { $('histList').textContent = e.message; }
}

function openPw() { $('pwForm').reset(); $('pwErr').textContent = ''; $('pw').showModal(); }
$('pwForm').onsubmit = e => {
  e.preventDefault();
  busy(e.submitter || $('pwForm').querySelector('.main'), $('pwErr'), async () => {
    checkNew($('new1').value, $('new2').value);
    const s = newSalt();
    await api('password', 'POST', { old: await stretch($('old').value, salt), salt: s, key: await stretch($('new1').value, s) });
    salt = s; $('pw').close(); toast('تغيرت كلمة السر');
  });
};

/* ---- البداية ---- */
async function start() {
  try {
    const a = await api('auth'); salt = a.salt;
    if (a.in) await enter(); else gate(salt ? 'login' : 'setup');
  } catch (e) { gate('login'); $('gateErr').textContent = e.message; }
}
start();
