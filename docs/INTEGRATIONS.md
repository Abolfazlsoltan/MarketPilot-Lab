# راهنمای اتصال سرویس‌ها در MarketPilot

این راهنما مربوط به شاخه feature/provider-onboarding-hub است. بخش «تنظیمات ← صرافی، بانک و پرداخت» فهرست صفحات رسمی ثبت‌نام و مدیریت API را باز می‌کند. کاربر در مرورگر رسمی ارائه‌دهنده وارد می‌شود، شرایط همان سرویس را می‌خواند و می‌پذیرد و سپس به MarketPilot برمی‌گردد.

**نکته مهم:** بازکردن سایت، ورود به حساب یا پذیرش شرایط توسط کاربر به‌تنهایی به معنای اتصال فنی نیست. برنامه فقط وقتی باید وضعیت «متصل» نشان دهد که جریان OAuth/API کامل شده، مجوزها از ارائه‌دهنده بررسی شده و اتصال در سمت امن برنامه ذخیره شده باشد.

## صرافی‌ها

| سرویس | صفحه حساب/API | راهنمای رسمی | حداقل دسترسی پیشنهادی |
|---|---|---|---|
| Binance | https://www.binance.com/en/my/settings/api-management | https://www.binance.com/en/support/faq/detail/360002502072 | Read فقط؛ بدون Spot/Margin Trade، Transfer یا Withdraw |
| Coinbase Advanced | https://portal.cdp.coinbase.com/ | https://docs.cdp.coinbase.com/advanced-trade/docs/auth | View فقط؛ بدون Trade یا Transfer؛ IP allowlist |
| Kraken Pro | https://pro.kraken.com/ | https://support.kraken.com/articles/how-to-create-an-api-key-on-kraken-pro | فقط Query موردنیاز؛ بدون سفارش‌گذاری، Funding یا برداشت |
| Bitpanda | https://app.bitpanda.com/my-account/apikey | https://docs.public.bitpanda.com/api-key-generation | Balances و Transaction؛ بدون Trade |

### وضعیت فنی فعلی صرافی‌ها

- Binance: تنها اتصال حساب خصوصی که فعلاً پیاده‌سازی شده، در APK اندروید و فقط برای خواندن موجودی Spot است. کلید تازه پیش از ذخیره، مستقیماً با API صرافی بررسی می‌شود؛ مجوزهای معامله، انتقال و برداشت رد می‌شوند. کلید با Android Keystore رمزگذاری می‌شود.
- Binance Spot Testnet: اتصال جداگانه و فقط در APK اندروید اضافه شده است. کلیدهای Testnet در SharedPreferences و Android Keystore مستقل از کلید اصلی ذخیره می‌شوند؛ قبل از ذخیره، حساب در میزبان ثابت testnet.binance.vision تأیید می‌شود. در حال حاضر فقط سفارش‌های LIMIT/GTC با تأیید کاربر، استعلام وضعیت و لغو سفارش در Testnet فعال‌اند. قبل از ثبت، /api/v3/order/test و فیلترهای نماد/موجودی بررسی می‌شوند. این اتصال هرگز به api.binance.com درخواست سفارش نمی‌فرستد و هیچ ارتباطی با موجودی یا معاملات واقعی ندارد.
- Coinbase، Kraken و Bitpanda: پنل‌های رسمی ایجاد کلید و راهنمایشان در دسترس است، اما آداپتور خصوصی، فرم دریافت اعتبارنامه و ذخیره امن این سرویس‌ها هنوز پیاده‌سازی نشده است. در این نسخه کلید این سرویس‌ها را در MarketPilot، مرورگر، گفت‌وگو یا GitHub وارد نکن.
- تغییر EXCHANGE_ID فقط منبع داده عمومی بازار را برای backend انتخاب می‌کند؛ کلید API حساب شخصی را متصل نمی‌کند.

کلیدهای API مانند گذرواژه حساب هستند. برای برنامه شخصی فقط حداقل مجوز لازم را فعال کن؛ برای مشاهده دارایی، مجوز معامله یا انتقال لازم نیست. کلید/Secret را در چت یا مخزن عمومی قرار نده و در صورت افشا فوراً از پنل سرویس لغوش کن.

## بانک و Open Banking در منطقه EEA

### TrueLayer

1. در https://console.truelayer.com/ حساب توسعه‌دهنده و Application بساز.
2. محیط Sandbox را برای آزمایش انتخاب کن.
3. یک Redirect URI ثابت و قابل‌دسترسی HTTPS به تنظیمات برنامه اضافه کن.
4. Client ID و Client Secret را فقط در backend یا مخزن امن اسرار سرور قرار بده؛ هرگز در JavaScript، APK، فایل عمومی یا GitHub قرار نده.
5. برای تجربه تمام‌صفحه از Auth Dialog میزبانی‌شده TrueLayer استفاده کن تا انتخاب بانک و جمع‌آوری رضایت در جریان ارائه‌دهنده انجام شود.
6. کد بازگشتی را در callback سمت سرور با یک state یک‌بارمصرف و اعتبارسنجی‌شده مبادله کن؛ توکن‌ها باید رمزگذاری‌شده و سمت سرور نگهداری شوند.
7. پیش از Production، دامنه، URI بازگشت، صفحه حریم خصوصی، شرایط استفاده، مجوزها و شرایط تأیید TrueLayer را تکمیل کن.

مستندات رسمی:
- https://docs.truelayer.com/docs/connect-an-account
- https://docs.truelayer.com/docs/generate-an-auth-link
- https://docs.truelayer.com/docs/security

**محدودیت مقرراتی:** مسیر Full Flow با Auth Dialog ارائه‌دهنده برای شروع یکپارچه‌سازی مناسب است. جریان Direct Bank Authentication که رابط بانک را مستقیماً باز می‌کند، طبق مستندات TrueLayer به مجوز AISP از نهاد ناظر مربوط نیاز دارد. MarketPilot در حال حاضر مجوز AISP ندارد و نباید این مسیر را فعال کند.

### GoCardless Bank Account Data

GoCardless برای سرویس داده بانکی منطقه EEA نقش ارائه‌دهنده Account Information را دارد، اما دسترسی پورتال توسعه‌دهنده و صلاحیت استفاده از سرویس باید از خود GoCardless گرفته شود. طبق شرایط سرویس ژانویه ۲۰۲۶، برای شروع باید درخواست دسترسی به پورتال Bank Account Data بدهی و واجدشرایط‌بودن تأیید شود.

- https://docs.gocardless.com/docs/bank-account-data
- https://docs.gocardless.com/docs/bank-account-data/quickstart-guide
- https://assets.ctfassets.net/40w0m41bmydz/3NuGGxoeVyKUEHQOZECAMf/4cb997a8f07eb5f8a063095f3a505fe7/Bank_Account_Data_Service_Terms_-_January_2026_.pdf

هیچ رمز عبور بانک، PIN، TAN یا کد یک‌بارمصرف بانکی نباید در MarketPilot وارد شود. احراز هویت باید داخل وب‌سایت یا اپ بانک و پنجره امن ارائه‌دهنده انجام شود.

## پرداخت‌ها

- PayPal Developer: https://developer.paypal.com/dashboard/applications
- Stripe Dashboard: https://dashboard.stripe.com/

این‌ها مسیر ثبت‌نام توسعه‌دهنده/پذیرنده هستند، نه اتصال حساب بانکی شخصی. استفاده زنده ممکن است به حساب Business، بررسی کسب‌وکار، نوع فعالیت مجاز، قرارداد و تأیید ارائه‌دهنده وابسته باشد. از این مسیرها برای دور زدن بررسی‌های مالی یا پذیرش وجه برای معامله‌گری استفاده نکن.

در نسخه فعلی MarketPilot هیچ درگاه پرداخت، برداشت، انتقال بانکی، کارت، SEPA، پرداخت PayPal یا Stripe اجرا نمی‌شود. دفتر واریز/برداشت موجودی صرفاً مجازی است.

## Binance Spot Testnet (محیط معاملات مجازی)

1. از [پرتال رسمی Spot Testnet](https://testnet.binance.vision/) با حساب GitHub وارد شو و کلید API مخصوص Testnet بساز.
2. در مدیریت همان کلید، دسترسی Trade را برای محیط آزمایشی فعال کن. کلید حساب اصلی Binance را در این بخش وارد نکن.
3. در MarketPilot به «اتصال سرویس‌ها» برو و قسمت «Binance Spot Testnet» را باز کن. API Key و Secret آزمایشی را وارد کن؛ برنامه ابتدا حساب را از میزبان Testnet بررسی می‌کند و سپس کلید را با کلید جداگانه Android Keystore رمزگذاری می‌کند.
4. موجودی مجازی Testnet را ببین. ثبت سفارش فعلاً فقط LIMIT/GTC است؛ نماد، مقدار و قیمت باید با exchangeInfo و فیلترهای بازار مطابقت داشته باشند. برنامه سفارش را ابتدا به /api/v3/order/test می‌فرستد و فقط پس از موفقیت preflight، سفارش مجازی را به /api/v3/order در همان میزبان Testnet ارسال می‌کند.
5. شناسه سفارش در برنامه نمایش داده می‌شود. از همان قسمت می‌توان وضعیت سفارش را با /api/v3/order پیگیری و سفارش باز را با DELETE /api/v3/order لغو کرد.

**مرز فنی و امنیتی:** فقط https://testnet.binance.vision و مسیرهای /api/* در این اتصال استفاده می‌شوند؛ /sapi/* روی Spot Testnet پشتیبانی نمی‌شود. کلید Testnet، تنظیمات و Android Keystore alias آن از کلید read-only حساب اصلی جداست و فایل SharedPreferences آن از Android backup/device transfer حذف شده است. هیچ سفارش market، futures، margin، انتقال، برداشت یا سفارش خودکار در این مرحله پیاده‌سازی نشده است.

تمام دارایی‌های Spot Testnet مجازی‌اند و قابل انتقال به بیرون نیستند. محیط Testnet به‌صورت دوره‌ای reset می‌شود و ممکن است موجودی و سوابق سفارش پاک شوند؛ برای آزمایش پایدار، وضعیت سفارش‌ها را صرفاً داخل خود Testnet در نظر بگیر، نه به‌عنوان سوابق مالی دائمی.

مراجع رسمی:
- https://testnet.binance.vision/
- https://github.com/binance/binance-spot-api-docs/blob/master/testnet/general-info.md
- https://github.com/binance/binance-spot-api-docs/blob/master/rest-api.md

## چرا ورود سرویس‌دهنده به‌تنهایی کافی نیست؟

- ورود معمولی به سایت صرافی عموماً به وب‌سایت ثالث اجازه دسترسی API نمی‌دهد. برای حساب شخصی، صرافی معمولاً API Key با دامنه مجوز محدود می‌دهد؛ بعضی محصولات برای اپ‌های چندکاربره OAuth دارند.
- Open Banking نیازمند ثبت Application، callback مشخص، رضایت قابل‌ردیابی، سیاست حریم خصوصی، نگهداری امن توکن و تمدید/لغو رضایت است.
- پرداخت واقعی نیازمند تأیید قرارداد، کسب‌وکار و جریان‌های تسویه/بازپرداخت و رسیدگی به خطاهاست.
- کلیدهای خصوصی، Client Secret و Refresh Token نباید داخل LocalStorage یا کد فرانت‌اند ذخیره شوند.

بنابراین این شاخه تجربه «رفتن به سایت رسمی و بازگشت به برنامه» را برای ارائه‌دهندگان اضافه می‌کند و پیش از ذخیره کلید Binance کنترل مجوز را سخت‌گیرانه‌تر می‌کند؛ اما ادعای اتصال بانکی/پرداخت یا سفارش واقعی نمی‌کند. برای فعال‌کردن آن‌ها باید credentials و callbackهای متعلق به خودت را در پنل رسمی ارائه‌دهنده بسازی و آداپتور امن سمت سرور را با همان دسترسی تأییدشده پیکربندی کنی.
