# إنشاء APK لبوابة طلائع الغد الذكية

هذا المشروع يحتوي خادماً فعلياً بـ Node.js وقاعدة SQLite. لذلك يجب نشر الموقع وخادمه أولاً على استضافة تدعم Node.js وقاعدة بيانات/تخزيناً دائماً. تطبيق Android هنا غلاف Capacitor يفتح الموقع المنشور؛ لا يمكن تشغيل خادم Express وقاعدة SQLite داخل APK بمجرد تغليف ملفات الواجهة.

## إصلاح خطأ setup-node

أزيل تفعيل npm cache من GitHub Actions؛ كان إعداد cache يبحث عن package-lock.json غير الموجود. لذلك لن تتوقف خطوة `actions/setup-node@v4` بسبب ملف القفل.

## إنشاء APK

1. ارفع محتويات هذا المشروع إلى مستودع GitHub في الجذر.
2. انشر المشروع كخدمة Node.js وشغّل `npm install` ثم `npm start`، واضبط متغيرات البيئة من `.env.example` في لوحة الاستضافة. لا ترفع ملف `.env` إلى GitHub.
3. من GitHub افتح: Settings → Secrets and variables → Actions → Variables → New repository variable.
4. الاسم: `PORTAL_URL`، والقيمة: رابط موقعك المنشور كاملاً ويبدأ بـ `https://`.
5. افتح Actions واختر `Build Portal APK` ثم `Run workflow`، أو ادفع commit جديداً إلى main/master.
6. بعد نجاح المهمة افتح تشغيل Workflow ثم Artifacts وحمّل `today-pioneers-portal-apk`، واستخرج `app-debug.apk` وثبّته على هاتف Android.

إذا لم تضف PORTAL_URL، سينجح فحص المشروع لكن سيتخطى إنشاء APK عمداً حتى لا تحصل على تطبيق لا يستطيع الوصول إلى الخادم.

## تشغيل الموقع محلياً

```bash
npm install
npm start
```
ثم افتح `http://localhost:3000`.
