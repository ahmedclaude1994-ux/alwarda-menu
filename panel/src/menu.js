// فحص المنيو قبل الحفظ، حتى ما ينحفظ شي يخرب الصفحة
const text = (v, max, what, need = true) => {
  const s = String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  if (need && !s) throw new Error(`${what} فارغ.`);
  if (s.length > max) throw new Error(`${what} طويل.`);
  return s;
};

export function cleanMenu(cats) {
  if (!Array.isArray(cats) || !cats.length) throw new Error('المنيو فارغ.');
  if (cats.length > 30) throw new Error('الأقسام هواية.');
  const ids = new Set();
  let total = 0;
  const out = cats.map(c => {
    if (!c || typeof c.id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(c.id) || ids.has(c.id)) throw new Error('رمز القسم مو صحيح.');
    ids.add(c.id);
    const name = text(c.name, 40, 'اسم القسم');
    if (!Array.isArray(c.items)) throw new Error(`قسم ${name} مو صحيح.`);
    return {
      id: c.id, name,
      items: c.items.map(i => {
        if (++total > 600) throw new Error('الأكلات هواية.');
        const n = text(i?.n, 80, 'اسم الأكلة'), en = text(i.en, 100, 'الاسم الانكليزي', false), d = text(i.d, 300, 'الوصف', false);
        if (!Number.isInteger(i.p) || i.p < 1 || i.p > 10_000_000) throw new Error(`سعر «${n}» مو صحيح.`);
        if (typeof i.img !== 'string' || !/^(u\/[a-f0-9]{32}|[a-z0-9-]{1,60})$/.test(i.img)) throw new Error(`صورة «${n}» ناقصة.`);
        return { n, ...(en && { en }), ...(d && { d }), p: i.p, img: i.img, ...(i.hide === true && { hide: true }) };
      }),
    };
  });
  if (!publicMenu(out).length) throw new Error('لازم تبقى أكلة وحدة ظاهرة على الأقل.');
  return out;
}

// اللي يشوفه الزبون: بدون المخفي وبدون الأقسام الفارغة
export const publicMenu = cats => cats
  .map(c => ({ id: c.id, name: c.name, items: c.items.filter(i => !i.hide) }))
  .filter(c => c.items.length);
