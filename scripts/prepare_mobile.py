from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "frontend"
OUTPUT = ROOT / "mobile-web"
CHART_SOURCE = ROOT / "node_modules" / "lightweight-charts" / "dist" / "lightweight-charts.standalone.production.js"

if not CHART_SOURCE.exists():
    raise SystemExit("lightweight-charts dependency missing; run npm install first.")

if OUTPUT.exists():
    shutil.rmtree(OUTPUT)
STATIC = OUTPUT / "static"
VENDOR = STATIC / "vendor"
VENDOR.mkdir(parents=True)

shutil.copy2(SOURCE / "index.html", OUTPUT / "index.html")
for filename in ["app.js", "style.css", "manifest.webmanifest", "icon.svg"]:
    shutil.copy2(SOURCE / filename, STATIC / filename)
shutil.copy2(SOURCE / "sw.js", OUTPUT / "sw.js")
shutil.copy2(CHART_SOURCE, VENDOR / "lightweight-charts.standalone.production.js")

index_file = OUTPUT / "index.html"
html = index_file.read_text(encoding="utf-8")
html = html.replace(
    "https://unpkg.com/lightweight-charts@4.2.2/dist/lightweight-charts.standalone.production.js",
    "/static/vendor/lightweight-charts.standalone.production.js",
)
index_file.write_text(html, encoding="utf-8")

worker = OUTPUT / "sw.js"
worker_text = worker.read_text(encoding="utf-8")
worker_text = worker_text.replace(
    '"/static/icon.svg"',
    '"/static/icon.svg","/static/vendor/lightweight-charts.standalone.production.js"',
)
worker.write_text(worker_text, encoding="utf-8")
print(f"Prepared Capacitor web assets at {OUTPUT}")
