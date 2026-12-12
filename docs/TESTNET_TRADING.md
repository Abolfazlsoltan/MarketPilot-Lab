# Binance Spot Testnet در MarketPilot

این راهنما فقط برای نسخه اندروید MarketPilot است. اتصال Spot Testnet مستقل از اتصال فقط‌خواندنی حساب اصلی Binance است و از کلید، میزبان API، SharedPreferences و کلید Android Keystore جداگانه استفاده می‌کند.

## ساخت کلید آزمایشی

1. به [پرتال رسمی Spot Testnet](https://testnet.binance.vision/) برو و با حساب GitHub وارد شو.
2. در API Management یک API Key مخصوص Testnet بساز.
3. در تنظیمات همان کلید، اجازه معامله (Trade) را برای Testnet فعال کن. کلید Production را اینجا وارد نکن.
4. در MarketPilot مسیر «اتصال سرویس‌ها» را باز کن و در کارت «Binance Spot Testnet» گزینه اتصال را بزن.
5. API Key و API Secret آزمایشی را وارد کن. برنامه با GET /api/v3/account در میزبان ثابت Testnet اعتبار و دسترسی معامله را بررسی می‌کند. سپس آن‌ها را با AES-GCM و کلید جداگانه Android Keystore ذخیره می‌کند.

## ثبت سفارش

مرحله فعلی فقط سفارش Spot از نوع LIMIT با GTC و جفت‌های دارای مظنه USDT را پشتیبانی می‌کند. نماد به‌صورت فشرده مثل BTCUSDT وارد می‌شود. قبل از ارسال، برنامه:
- دسترسی معامله و موجودی آزاد حساب Testnet را دوباره بررسی می‌کند.
- فیلترهای PRICE_FILTER، LOT_SIZE و حداقل ارزش سفارش را از exchangeInfo می‌خواند.
- سفارش را به POST /api/v3/order/test می‌فرستد تا امضا و پارامترها در صرافی بررسی شوند.
- فقط اگر بررسی موفق بود، همان سفارش را به POST /api/v3/order در میزبان Spot Testnet ارسال می‌کند.

ثبت سفارش نیازمند تأیید جداگانه کاربر در خود MarketPilot است. شناسه برگشتی برای استعلام وضعیت با GET /api/v3/order استفاده می‌شود و سفارش باز با DELETE /api/v3/order قابل لغو است. وضعیت‌های اجرا، اجرای جزئی، لغو و ردشدن از پاسخ خود صرافی نمایش داده می‌شوند.

## مرزهای ایمنی

- مقصد ثابت درخواست‌های خصوصی و سفارش فقط https://testnet.binance.vision است؛ کد سفارش Testnet از URL حساب اصلی استفاده نمی‌کند.
- فقط مسیرهای /api/* استفاده می‌شوند؛ Binance Spot Testnet از /sapi/* پشتیبانی نمی‌کند.
- سفارش Market، Margin، Futures، برداشت، انتقال، پرداخت و سفارش‌گذاری خودکار در این مرحله وجود ندارد.
- کلیدهای Testnet با کلیدهای حساب اصلی مشترک نیستند و فایل SharedPreferences مربوط به آن‌ها از Android backup و device transfer مستثنا است.
- کلیدها را در چت، GitHub، LocalStorage یا مرورگر وارد نکن.
- دارایی‌های Spot Testnet مجازی‌اند و به شبکه اصلی قابل انتقال نیستند. محیط Testnet ممکن است به‌صورت دوره‌ای reset شود و موجودی و سوابق سفارش را پاک کند.

## منابع رسمی Binance

- [ورود به Spot Testnet](https://testnet.binance.vision/)
- [Spot Testnet General Information](https://github.com/binance/binance-spot-api-docs/blob/master/testnet/general-info.md)
- [Spot REST API](https://github.com/binance/binance-spot-api-docs/blob/master/rest-api.md)
