# لوحة تحكم منيو الوردة

المنيو العام + لوحة `/admin` على حساب Cloudflare واحد باسم المطعم. الخطة المجانية تكفي.

- `build.mjs`: يبني `dist` من `../index.html` و`../img` ويا `site/`.
- `src/worker.js`: السيرفر. كل حفظ نسخة جديدة بـ D1، وآخر 100 نسخة تبقى للترجيع.
- إذا السيرفر ما رد، المنيو يعرض آخر نسخة شافها الموبايل، وإذا ماكو يعرض النسخة المدموجة وقت النشر.

## فحص
`npm install && npm test`

نسخة تجريبية بدون سيرفر: `npm run build && node demo/build.mjs <مجلد>`

## التسليم
1. المطعم يفتح حساب Cloudflare بإيميله، ويضيف المسؤول التقني كعضو (Members).
2. `npx wrangler login`، بعدين `npx wrangler d1 create alwarda-menu`، وحط الـ id بـ `wrangler.jsonc`.
3. `npm run deploy`
4. `npx wrangler secret put SETUP_CODE`: رمز عشوائي 16 حرف أو أكثر، ينكتب بورقة التسليم بس، مو بالمستودع.
5. افتح `/admin` على رابط workers.dev، وفعّل اللوحة وجربها.
6. أضف `alwardamenu.com` بنفس حساب Cloudflare، وغير الـ nameservers بـ Namecheap، وبعد ما يتفعل اربط الدومين بالـ worker (Custom Domain) بعد حذف سجلات GitHub القديمة.
7. الدومين ينتقل لحساب المطعم: Namecheap push بأي وقت، أو لـ Cloudflare بعد 60 يوم من الشراء (21-02-2027).

الـ QR يبقى نفسه لأن الرابط ما يتغير. رابط github.io القديم يبقى يحول للدومين ما دام المستودع و`CNAME` موجودين.
بعد التسليم، تعديل `index.html` بالمستودع ما يأثر على المنيو إلا بنشر جديد، وتعديلات اللوحة ما تنمسح بالنشر.

نسيان كلمة السر: من صفحة الدخول «نسيت كلمة السر» ويا رمز التفعيل. إذا ضاع الرمز: `wrangler secret put SETUP_CODE` من جديد.
