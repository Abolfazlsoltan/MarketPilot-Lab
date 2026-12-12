# راه‌اندازی ورود واقعی MarketPilot

این نسخهٔ MarketPilot با Project URL و کلید عمومی Publishable پروژهٔ Supabase مالک برنامه از پیش پیکربندی شده است؛ بنابراین در APK و نسخهٔ وبِ ساخته‌شده، نیازی به واردکردن دستی این دو مقدار نیست.

## ۱. مرز امنیتی کلیدها

- Project URL و کلید `sb_publishable_` اطلاعات عمومی کلاینت هستند و در فایل `frontend/auth-config.js` قرار می‌گیرند؛ این فایل همراه برنامه بسته‌بندی می‌شود.
- قابل استخراج بودن این مقادیر از APK طبیعی است و نباید آن‌ها را رمز یا راز امنیتی تلقی کرد.
- **هرگز** کلید `sb_secret_` یا `service_role`، رمز دیتابیس، OAuth Client Secret یا توکن خصوصی را در فایل کلاینت، APK یا GitHub قرار نده.
- امنیت داده‌ها باید با RLS و policyهای محدودکننده در پایگاه داده اعمال شود.

## ۲. تنظیم URL بازگشت

در Supabase → Authentication → URL Configuration:

- Site URL را روی نشانی واقعی نسخه وب قرار بده.
- آدرس‌های مجاز وب را اضافه کن، مثل https://your-domain.example/**.
- این نشانی را هم برای بازگشت APK اندروید اضافه کن:

  com.marketpilot.lab://auth/callback

آدرس‌های مجاز را محدود به دامنه‌ها و URIهایی نگه دار که خودت کنترل می‌کنی.

## ۳. فعال‌کردن ورود با Google

برای ورود Google هنوز باید Provider را در Supabase فعال کنی:

1. در Google Cloud Console یک پروژه بساز و Google Auth Platform را پیکربندی کن.
2. یک OAuth Client ID از نوع Web application ایجاد کن.
3. نشانی وب MarketPilot را در Authorized JavaScript origins اضافه کن.
4. در Authorized redirect URIs، callbackای را که Supabase در صفحه تنظیمات Provider گوگل نمایش می‌دهد اضافه کن. این نشانی معمولاً از دامنه پروژه Supabase و مسیر /auth/v1/callback استفاده می‌کند.
5. Client ID و Client Secret را فقط در تنظیمات Google Provider داخل Supabase وارد کن؛ Client Secret را در GitHub یا APK قرار نده.
6. در Supabase → Authentication → Providers → Google، Provider را فعال و ذخیره کن.

ورود Google در وب از OAuth redirect استفاده می‌کند. در اندروید، برنامه آدرس OAuth را به مرورگر سیستم می‌فرستد و پس از تأیید کاربر، Android با custom scheme برنامه را دوباره باز می‌کند. کد بازگشتی توسط Supabase Auth و PKCE مبادله می‌شود.

## ۴. ایمیل و بازیابی رمز

- در Supabase → Authentication → Providers، Email را فعال کن.
- سیاست تأیید ایمیل را مطابق نیاز خودت تنظیم کن.
- قالب ایمیل تأیید و بازیابی رمز را بازبینی کن.
- دامنه یا URI بازگشت را در allowlist قرار بده.

پس از ثبت‌نام، در صورت روشن بودن Email Confirmation، کاربر باید لینک ایمیل را باز کند و سپس وارد برنامه شود.

## ۵. پشتیبان ابری رمزگذاری‌شده

این قابلیت از Supabase Auth برای شناسایی کاربر و از جدول جداگانه با RLS برای نگهداری یک نسخه پشتیبان رمز‌شده استفاده می‌کند. ابتدا فایل SQL زیر را فقط یک بار در SQL Editor همان پروژه اجرا کن:

`supabase/migrations/202612120001_marketpilot_cloud_backups.sql`

سپس در تنظیمات برنامه با حساب آنلاین وارد شو. گزینه «ذخیره نسخه در ابر» را بزن و یک عبارت عبور طولانی (حداقل ۱۲ نویسه) انتخاب و تأیید کن. عبارت عبور در مرورگر، برنامه و Supabase ذخیره نمی‌شود؛ آن را در password manager امن نگه دار.

- داده قبل از ارسال، روی دستگاه با PBKDF2-SHA-256 و AES-256-GCM رمزگذاری می‌شود.
- جدول فقط یک ردیف برای هر شناسه کاربر دارد؛ RLS فقط خواندن/نوشتن همان ردیف را اجازه می‌دهد.
- این قابلیت دستی است، نه همگام‌سازی خودکار.
- کلیدها و موجودی حساب واقعی صرافی، اطلاعات بانکی و رمز ورود در نسخه پشتیبان قرار نمی‌گیرند.

## ۶. خطاهای رایج

**Google به برنامه برنمی‌گردد:** URI `com.marketpilot.lab://auth/callback` در Supabase Redirect URLs و Android intent-filter را بررسی کن.

**Supabase redirect را نادیده می‌گیرد:** نشانی بازگشت باید دقیقاً در Redirect URLs ثبت شده باشد.

**کاربر ثبت‌نام می‌کند اما وارد نمی‌شود:** تنظیم Email Confirmation و قالب ایمیل را بررسی کن.

**ورود Google خطای redirect_uri_mismatch می‌دهد:** callback نمایش‌داده‌شده در Supabase را در Google Cloud دقیقاً ثبت کن.
