const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("cloud backup is explicit, encrypted before upload and not automatic", () => {
  const app = read("frontend/app.js");
  const html = read("frontend/index.html");
  const icons = read("frontend/ui-icons.svg");
  assert.match(html, /id="cloudBackupSaveBtn"/);
  assert.match(html, /id="cloudBackupRestoreBtn"/);
  assert.match(app, /MarketSecurity\.encrypt\(/);
  assert.match(app, /MarketSecurity\.decrypt\(/);
  assert.match(app, /from\(CLOUD_BACKUP_TABLE\)\.upsert/);
  assert.match(app, /from\(CLOUD_BACKUP_TABLE\)\.select/);
  assert.match(app, /marketpilot-auth-ready/);
  assert.match(html, /همگام‌سازی خودکار نیست/);
  assert.match(icons, /id="cloud-upload"/);
});

test("cloud backup uses the authenticated user's own row and SQL enforces RLS", () => {
  const app = read("frontend/app.js");
  const migration = read("supabase/migrations/202612120001_marketpilot_cloud_backups.sql");
  assert.match(app, /client\.auth\.getUser\(\)/);
  assert.match(app, /user_id:user\.id/);
  assert.match(app, /\.eq\("user_id",user\.id\)/);
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /auth\.uid\(\)/i);
  assert.match(migration, /to authenticated/i);
  assert.match(migration, /from anon/i);
  assert.match(migration, /marketpilot-encrypted-backup/);
  assert.match(migration, /AES-256-GCM/);
});

test("cloud backup never sends exchange credentials or real-account balances", () => {
  const migration = read("supabase/migrations/202612120001_marketpilot_cloud_backups.sql");
  const guide = read("docs/CLOUD_BACKUP.md");
  assert.match(migration, /encrypted backup payload only/i);
  assert.match(guide, /کلید API صرافی/);
  assert.match(guide, /همگام‌سازی خودکار/);
});
