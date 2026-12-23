# بطاقة الوردة والإشعارات

الزبون يمسح الكود، يضغط ضغطة وحدة، وتنحفظ البطاقة بمحفظة الآيفون أو Google. صاحب المطعم يكتب إشعار من `/owner/` ويوصل لكل من حفظها. بدون أسماء ولا أرقام.

Cloudflare Worker + D1، منفصل عن المنيو. **بعده ما منشور.**

- `src/worker.js`: الحفظ، الدخول، الإرسال على دفعات، وخدمة التحديث اللي يطلبها الآيفون.
- `src/apple.js`: ملف pkpass وتوقيعه وإشعار آبل. `src/google.js`: رابط الحفظ والرسالة.
- `npm install && npm test`: فحص كامل ويا آبل وGoogle وهميين. **ما انجرب بعد على المحافظ الحقيقية**، يحتاج الحسابات.

## الحسابات (كلها باسم المطعم)
1. **آبل:** [Apple Developer Program](https://developer.apple.com/programs/enroll/) كمؤسسة، 99 دولار بالسنة. يحتاج شركة مسجلة، رقم D-U-N-S، موقع وإيميل على دومين الشركة.
2. **Google:** [Google Pay & Wallet Console](https://pay.google.com/business/console)، حساب Issuer، بعدين طلب Publishing access. قبل الموافقة تشتغل بس لحسابات التجربة.
3. **Cloudflare:** حساب مجاني.

## التشغيل
1. `npx wrangler login`، بعدين `npx wrangler d1 create alwarda-card`، وحط الـ id بـ `wrangler.jsonc`.
2. آبل: سوي Pass Type ID وشهادته (مفتاح RSA 2048)، وحط `APPLE_TEAM` و`APPLE_PASS_TYPE` بـ `vars`. الأسرار:
   `npx wrangler secret put APPLE_CERT` (PEM)، `APPLE_KEY` (PKCS8 PEM)، `APPLE_WWDR` (شهادة آبل الوسيطة اللي وقّعت شهادتك، PEM).
3. إشعارات الآيفون: `npx wrangler mtls-certificate upload --cert cert.pem --key key.pem --name apple-pass`، وحط الـ id بـ `mtls_certificates` بـ `wrangler.jsonc`.
4. Google: حساب خدمة مضاف للـ Issuer، وحط `GOOGLE_ISSUER` بـ `vars` و`npx wrangler secret put GOOGLE_SA` (ملف JSON كامل).
5. `npx wrangler secret put OWNER_CODE`: رمز عشوائي 16 حرف أو أكثر.
6. `npm run deploy`، وبعدها الدومين (مثلاً `card.alwardamenu.com`) والكود المطبوع.

شهادة آبل تنتهي كل سنة: جددها وكرر 2 و3، وإلا توقف الإشعارات.

## حدود
- 3 إشعارات كل 24 ساعة (حد Google، ومطبق على الاثنين).
- العدد: الآيفون دقيق. الأندرويد يحسب من ضغط الحفظ، لأن Google ما تبلغنا إذا كمّل.
- يفحص بالتشغيل الأول: إشعار آبل عن طريق mTLS من Cloudflare، ووقت التوقيع ضمن حد 10ms بالخطة المجانية (إذا ما كفى، الخطة المدفوعة 5 دولار بالشهر).
