// صور البطاقة: node tools/images.mjs (يحتاج playwright)
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const out = new URL('../site/img/w/', import.meta.url).pathname; mkdirSync(out, { recursive: true });
const data = (f, type) => `data:image/${type};base64,` + readFileSync(new URL('../../img/' + f, import.meta.url)).toString('base64');
const logo = data('logo-light.png', 'png');
const dishes = ['tabbouleh', 'mixed-grill', 'hummus-tahini'].map(d => data(d + '.webp', 'webp'));
const smile = `<svg viewBox="0 0 60 60" width="100%" height="100%"><path d="M16 26a14 14 0 0 0 28 0" fill="none" stroke="#f9b00f" stroke-width="7" stroke-linecap="round"/></svg>`;
const strip = (w, h) => `<div style="width:${w}px;height:${h}px;background:#1f2c6b;display:flex;justify-content:center;align-items:center;gap:${w * .03}px;overflow:hidden">${dishes.map((d, i) => `<img src="${d}" style="width:${h * (i === 1 ? 1.02 : .8)}px;flex:none">`).join('')}</div>`;
const b = await chromium.launch(), p = await b.newPage();
const shot = async (name, w, h, html, clear) => {
  await p.setViewportSize({ width: w, height: h });
  await p.setContent(`<body style="margin:0">${html}`);
  await p.screenshot({ path: `${out}${name}.png`, omitBackground: !!clear });
};
await shot('strip-2', 750, 288, strip(750, 288)); await shot('strip-3', 1125, 432, strip(1125, 432)); await shot('hero', 1032, 336, strip(1032, 336));
for (const k of [1, 2, 3]) await shot(`icon-${k}`, 29 * k, 29 * k, `<div style="background:#293983;height:100vh">${smile}</div>`);
for (const k of [2, 3]) await shot(`logo-${k}`, 130 * k, 25 * k, `<img src="${logo}" style="width:100%;display:block">`, true);
await shot('logo-square', 660, 660, `<div style="background:#293983;height:100vh;padding:90px;box-sizing:border-box">${smile}</div>`);
await b.close();
// بعدها: صغّر strip وhero لـ 96 لون (مثلاً pngquant 96)، لأن التوقيع يحسبها بكل طلب
