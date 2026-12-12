# راه‌اندازی ورود واقعی MarketPilot

MarketPilot برای ورود آنلاین از Supabase Auth استفاده می‌کند. کد ورود، ثبت‌نام، بازیابی رمز و Google OAuth داخل برنامه وجود دارد؛ اما این سرویس تا زمانی که مالک پروژه، آدرس و کلید عمومی خود را وارد و Provider گوگل را در پنل رسمی فعال نکند، آماده ورود آنلاین نیست.

## ۱. ساخت پروژه Supabase

1. وارد https://supabase.com/dashboard شو و یک پروژه جدید بساز.
2. از Project Settings → API آدرس Project URL و کلید Publishable را بردار. در پروژه‌های قدیمی‌تر می‌توان از anon/public key استفاده کرد.
3. در صفحه ورود MarketPilot، «راه‌اندازی ورود» را بزن و این دو مقدار را وارد کن.
4. **Service Role Key، کلید خصوصی یا رمز دیتابیس را هرگز وارد MarketPilot نکن.** برنامه فقط به کلید عمومی سمت کاربر نیاز دارد.

تنظیمات عمومی در این دستگاه در LocalStorage ذخیره می‌شوند. کلید عمومی به‌تنهایی دسترسی مدیریتی نمی‌دهد؛ امنیت داده‌های پایگاه داده باید با Row Level Security و policyهای درست پیکربندی شود.

## ۲. تنظیم URL بازگشت

در Supabase → Authentication → URL Configuration:

- Site URL را روی نشانی واقعی نسخه وب قرار بده.
- آدرس‌های مجاز وب را اضافه کن، مثل https://your-domain.example/**.
- این نشانی را هم برای بازگشت APK اندروید اضافه کن:

  com.marketpilot.lab://auth/callback

برای نسخه محلی/آزمایشی نیز نشانی توسعه‌ای همان محیط را اضافه کن. آدرس‌های مجاز را محدود به دامنه‌ها و URIهایی نگه دار که خودت کنترل می‌کنی.

## ۳. فعال‌کردن ورود با Google

1. در Google Cloud Console یک پروژه بساز و Google Auth Platform را پیکربندی کن.
2. یک OAuth Client ID از نوع Web application ایجاد کن.
3. نشانی وب MarketPilot را در Authorized JavaScript origins اضافه کن.
4. در Authorized redirect URIs، callbackای را که Supabase در صفحه تنظیمات Provider گوگل نمایش می‌دهد اضافه کن. این نشانی معمولاً از دامنه پروژه Supabase و مسیر /auth/v1/callback استفاده می‌کند.
5. Client ID و Client Secret را فقط در تنظیمات Google Provider داخل Supabase وارد کن.
6. در Supabase → Authentication → Providers → Google، Provider را فعال و ذخیره کن.

ورود Google در وب از OAuth redirect استفاده می‌کند. در اندروید، برنامه آدرس OAuth را به مرورگر سیستم می‌فرستد و پس از تأیید کاربر، Android با custom scheme برنامه را دوباره باز می‌کند. کد بازگشتی توسط Supabase Auth و PKCE مبادله می‌شود.

## ۴. ایمیل و بازیابی رمز

- در Supabase → Authentication → Providers، Email را فعال کن.
- سیاست تأیید ایمیل را مطابق نیاز خودت تنظیم کن.
- قالب ایمیل تأیید و بازیابی رمز را بازبینی کن.
- دامنه یا URI بازگشت را در allowlist قرار بده.

پس از ثبت‌نام، در صورت روشن بودن Email Confirmation، کاربر باید لینک ایمیل را باز کند و سپس وارد برنامه شود. بازیابی رمز نیز با لینک ایمیل انجام می‌شود و برنامه بعد از بازگشت، رمز جدید را دریافت می‌کند.

## ۵. مرز ذخیره اطلاعات در نسخه فعلی

- هویت و نشست ورود توسط Supabase Auth مدیریت می‌شوند.
- حساب تمرینی، تنظیمات و دفتر معاملات فعلاً به‌صورت محلی نگهداری می‌شوند.
- فضای محلی بر اساس شناسه کاربر جدا شده تا حساب‌های مختلف در یک دستگاه با هم قاطی نشوند.
- داده‌ها هنوز در پایگاه داده ابری همگام نمی‌شوند؛ ورود با Google به‌معنی همگام‌سازی خودکار پرتفوی بین گوشی و کامپیوتر نیست.
- برای همگام‌سازی ابری باید طرح دیتابیس، RLS، سیاست‌های دسترسی و API سرور جداگانه اضافه شود.

## ۶. خطاهای رایج

**Google به برنامه برنمی‌گردد:** URI com.marketpilot.lab://auth/callback در Supabase Redirect URLs و Android intent-filter را بررسی کن.

**Supabase redirect را نادیده می‌گیرد:** نشانی بازگشت باید دقیقاً در Redirect URLs ثبت شده باشد. مسیر و scheme باید یکسان باشند.

**کاربر ثبت‌نام می‌کند اما وارد نمی‌شود:** تنظیم Email Confirmation و قالب ایمیل را بررسی کن.

**ورود Google خطای redirect_uri_mismatch می‌دهد:** callback نمایش‌داده‌شده در Supabase را در Google Cloud دقیقاً ثبت کن؛ نشانی callback وب‌سایت برنامه با callback ارائه‌دهنده OAuth یکی نیست.

**ورود آنلاین راه‌اندازی نشده:** Project URL و Publishable/anon key را از پنل پروژه وارد کن. حساب محلی آزمایشی مستقل از Supabase قابل استفاده است.
