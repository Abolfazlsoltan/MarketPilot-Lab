from pathlib import Path
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "frontend"
OUTPUT = ROOT / "mobile-web"
CHART_SOURCE = ROOT / "node_modules" / "lightweight-charts" / "dist" / "lightweight-charts.standalone.production.js"
CHART_LICENSE = SOURCE / "licenses" / "LIGHTWEIGHT-CHARTS-LICENSE.txt"

if not CHART_SOURCE.exists():
    raise SystemExit("lightweight-charts dependency missing; run npm install first.")
if not CHART_LICENSE.exists():
    raise SystemExit("The Lightweight Charts license copy is missing.")

if OUTPUT.exists():
    shutil.rmtree(OUTPUT)
STATIC = OUTPUT / "static"
VENDOR = STATIC / "vendor"
VENDOR.mkdir(parents=True)

shutil.copy2(SOURCE / "index.html", OUTPUT / "index.html")
for filename in ["app.js", "market-math.js", "market-cache.js", "market-security.js", "market-mode.js", "paper-pilot.js", "market-stream.js", "integrations.js", "auth-config.js", "auth.js", "ui-icons.svg", "ui-illustrations.svg", "style.css", "manifest.webmanifest", "icon.svg"]:
    shutil.copy2(SOURCE / filename, STATIC / filename)
shutil.copytree(SOURCE / "icons", STATIC / "icons")
shutil.copy2(CHART_SOURCE, VENDOR / "lightweight-charts.standalone.production.js")
shutil.copy2(CHART_LICENSE, VENDOR / "LIGHTWEIGHT-CHARTS-LICENSE.txt")
shutil.copy2(SOURCE / "licenses" / "LUCIDE-LICENSE.txt", VENDOR / "LUCIDE-LICENSE.txt")

notices = ROOT / "THIRD_PARTY_NOTICES.md"
if notices.exists():
    shutil.copy2(notices, VENDOR / "THIRD_PARTY_NOTICES.txt")

bundle = STATIC / "update.js"
subprocess.run(
    [
        "npx", "--no-install", "esbuild",
        str(SOURCE / "update.native.js"),
        "--bundle", "--platform=browser", "--format=iife", "--target=es2020",
        f"--outfile={bundle}",
    ],
    cwd=ROOT,
    check=True,
)

index_file = OUTPUT / "index.html"
html = index_file.read_text(encoding="utf-8")
html = html.replace(
    "https://unpkg.com/lightweight-charts@4.2.2/dist/lightweight-charts.standalone.production.js",
    "/static/vendor/lightweight-charts.standalone.production.js",
)
html = html.replace(
    "</body>",
    '  <script src="/static/update.js" defer></script>\n</body>',
)
index_file.write_text(html, encoding="utf-8")

worker = OUTPUT / "sw.js"
worker_text = (SOURCE / "sw.js").read_text(encoding="utf-8")
if '"/static/update.js"' not in worker_text:
    worker_text = worker_text.replace(
        'const CORE = [',
        'const CORE = ["/static/update.js", ',
        1,
    )
worker.write_text(worker_text, encoding="utf-8")

print(f"Prepared Android web assets at {OUTPUT}")
