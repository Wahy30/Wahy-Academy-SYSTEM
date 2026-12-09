"""Run with the pinned Odoo shell on a disposable database with the web addon installed."""
import hashlib
import json
import os
import shutil
import subprocess
from pathlib import Path
from urllib.parse import urlsplit

import odoo.release

PIN = "fc67ef99bcb976458629c24727af7bba8279d62b"
source = Path(odoo.release.__file__).resolve().parent.parent
revision = subprocess.check_output(["git", "-C", str(source), "rev-parse", "HEAD"], text=True).strip()
if revision != PIN:
    raise RuntimeError(f"Expected Odoo {PIN}, got {revision}")
if env.ref("base.module_web").state != "installed":
    raise RuntimeError("Install web on a disposable database before exporting assets")

output = Path(os.environ["WAHY_ODOO_ASSET_DIR"]).resolve()
output.mkdir(parents=True, exist_ok=False)
qweb = env["ir.qweb"].with_context(lang="en_US")

def export_attachment(attachment):
    url = urlsplit(attachment.url)
    parts = url.path.lstrip("/").split("/")
    if url.netloc or parts[:2] != ["web", "assets"] or any(part in ("", ".", "..") for part in parts):
        raise RuntimeError(f"Unexpected Odoo asset URL: {attachment.url}")
    target = output.joinpath(*parts)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(attachment.raw)
    return {"url": url.path, "sha256": hashlib.sha256(attachment.raw).hexdigest()}

bundles = {}
for name in ("web.assets_web", "web.assets_web_dark", "web.assets_backend_lazy", "web.assets_backend_lazy_dark"):
    bundle = qweb._get_asset_bundle(name)
    if bundle.external_assets:
        raise RuntimeError(f"Bundle {name} contains external assets: {bundle.external_assets}")
    css = bundle.css() if bundle.stylesheets else []
    if bundle.css_errors:
        raise RuntimeError(f"SCSS compilation failed for {name}: {bundle.css_errors}")
    bundles[name] = {
        "css": [export_attachment(attachment) for attachment in css],
        "js": [export_attachment(bundle.js())] if bundle.javascripts else [],
    }

installed_modules = env["ir.module.module"].search([("state", "=", "installed")], order="name")
for module in installed_modules:
    static = Path(odoo.modules.module.get_module_path(module.name)) / "static"
    if static.is_dir():
        shutil.copytree(static, output / module.name / "static", ignore=shutil.ignore_patterns("tests"))

for filename in ("LICENSE", "COPYRIGHT"):
    shutil.copyfile(source / filename, output / filename)

http = env["ir.http"].with_context(lang="en_US")
modules = http._get_web_translations_modules()
translations, language = http._get_translations_for_webclient(modules, "en_US")
(output / "translations.json").write_text(json.dumps({
    "modules": translations,
    "lang_parameters": language,
    "multi_lang": False,
    "hash": PIN,
}, default=dict), encoding="utf-8")
(output / "manifest.json").write_text(json.dumps({
    "upstream": PIN,
    "bundles": bundles,
    "modules": installed_modules.mapped("name"),
    "view_info": env["ir.ui.view"].get_view_info(),
}, indent=2, default=dict), encoding="utf-8")
print(f"Exported native Odoo WebClient assets to {output}")
