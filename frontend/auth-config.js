(function (root) {
  "use strict";
  // Supabase Publishable keys and project URLs are public client configuration.
  // Never place a service_role or sb_secret key in this file or in the APK.
  root.MARKETPILOT_AUTH_CONFIG = Object.freeze({
    supabaseUrl: "https://zpppzodawvttgvcxlher.supabase.co",
    publishableKey: "sb_publishable_xKo_OFkSXLChcvDppk7qHA_3P2pSOHR",
    nativeRedirectUrl: "com.marketpilot.lab://auth/callback"
  });
})(typeof window !== "undefined" ? window : globalThis);
