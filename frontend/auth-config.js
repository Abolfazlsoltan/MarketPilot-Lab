(function (root) {
  "use strict";
  // Public client configuration only. Never put a Supabase service-role key here.
  root.MARKETPILOT_AUTH_CONFIG = Object.freeze({
    supabaseUrl: "",
    publishableKey: "",
    nativeRedirectUrl: "com.marketpilot.lab://auth/callback"
  });
})(typeof window !== "undefined" ? window : globalThis);
