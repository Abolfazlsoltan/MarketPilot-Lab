const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("the product shell separates sign-in, workspace and first-run onboarding", () => {
  const html = read("frontend/index.html");
  assert.match(html, /id="authGate"/);
  assert.match(html, /id="applicationShell"/);
  assert.match(html, /id="onboardingOverlay"/);
  assert.match(html, /id="passwordRecoveryDialog"/);
  assert.match(html, /data-page="connections"/);
  assert.match(html, /data-page="settings"/);
});

test("secure auth UI contains email, Google and password recovery flows", () => {
  const auth = read("frontend/auth.js");
  assert.match(auth, /signInWithPassword/);
  assert.match(auth, /signUp/);
  assert.match(auth, /signInWithOAuth/);
  assert.match(auth, /provider:\s*"google"/);
  assert.match(auth, /resetPasswordForEmail/);
  assert.match(auth, /exchangeCodeForSession/);
  assert.match(auth, /GUEST_SESSION_KEY/);
});

test("the visual system and vector identity assets are packaged", () => {
  const icon = read("frontend/icon.svg");
  const icons = read("frontend/ui-icons.svg");
  const illustrations = read("frontend/ui-illustrations.svg");
  const css = read("frontend/style.css");
  assert.match(icon, /viewBox="0 0 512 512"/);
  for (const id of ["home", "chart", "wallet", "automation", "link", "settings"]) {
    assert.match(icons, new RegExp('id="' + id + '"'));
  }
  for (const id of ["market-empty", "portfolio-empty", "connect-empty", "secure-empty"]) {
    assert.match(illustrations, new RegExp('id="' + id + '"'));
  }
  assert.match(css, /\.app-sidebar/);
  assert.match(css, /\.auth-gate/);
  assert.match(css, /\.bottom-nav/);
});

test("mobile build copies auth and visual assets", () => {
  const script = read("scripts/prepare_mobile.py");
  for (const file of ["auth.js", "auth-config.js", "ui-icons.svg", "ui-illustrations.svg"]) {
    assert.ok(script.includes('"' + file + '"'), file + " must be bundled");
  }
});
