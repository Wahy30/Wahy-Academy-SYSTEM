// Isolated loopback WebClient host for exported Community assets.
import { createHash } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const PIN = "fc67ef99bcb976458629c24727af7bba8279d62b";
const types = {
    ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml",
    ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf",
    ".png": "image/png", ".ico": "image/x-icon", ".jpeg": "image/jpeg", ".jpg": "image/jpeg",
    ".gif": "image/gif", ".webp": "image/webp",
};
const policy = "default-src 'self'; script-src 'self' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; " +
    "img-src 'self' data: blob:; font-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'";

export async function createWebClientHost(directory) {
    const root = await realpath(directory);
    const manifest = JSON.parse(await readFile(resolve(root, "manifest.json"), "utf8"));
    if (manifest.upstream !== PIN) throw new Error("Unexpected upstream Odoo revision");
    const translations = await readFile(resolve(root, "translations.json"));
    for (const bundle of Object.values(manifest.bundles)) {
        for (const asset of [...bundle.css, ...bundle.js]) {
            if (!/^\/web\/assets\/[\w./-]+\.(css|js)$/.test(asset.url) || asset.url.split("/").includes("..")) {
                throw new Error("Unexpected bundle path");
            }
            const content = await readFile(resolve(root, "." + asset.url));
            if (createHash("sha256").update(content).digest("hex") !== asset.sha256) {
                throw new Error(`Asset checksum mismatch: ${asset.url}`);
            }
        }
    }

    const entry = manifest.bundles["web.assets_web"];
    const metadata = {
        server_version: "19.0", server_version_info: [19, 0, 0, "final", 0, ""],
        is_internal_user: true, uid: 9, name: "Wahy local experiment", username: "local-fixture",
        user_settings: {}, user_context: { lang: "en_US", tz: "UTC", uid: 9 },
        user_companies: { current_company: 1, allowed_companies: { 1: { id: 1, name: "Wahy fixture", child_ids: [] } },
            disallowed_ancestor_companies: {} },
        registry_hash: PIN, translation_hash: PIN, bundle_params: { lang: "en_US" }, view_info: manifest.view_info,
        currencies: {}, groups: {}, db: "wahy_static",
    };
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Wahy native WebClient</title>
${entry.css.map(({ url }) => `<link rel="stylesheet" href="${url}">`).join("\n")}
<script defer src="/wahy-bootstrap.js"></script>
${entry.js.map(({ url }) => `<script defer src="${url}"></script>`).join("\n")}
</head><body class="o_web_client"></body></html>`;

    return createServer(async (request, response) => {
        const send = (status, type, body) => response.writeHead(status, {
            "Content-Type": type, "Content-Security-Policy": policy,
            "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store",
        }).end(body);
        try {
            const path = new URL(request.url, "http://localhost").pathname;
            if (request.method !== "GET") return send(405, "text/plain", "Method not implemented");
            if (path === "/" || path === "/odoo") return send(200, "text/html; charset=utf-8", html);
            if (path === "/wahy-bootstrap.js") {
                return send(200, "text/javascript", `globalThis.odoo = {debug: "", __session_info__: ${JSON.stringify(metadata)}};`);
            }
            if (path === "/web/webclient/translations") return send(200, "application/json", translations);
            if (path === "/web/webclient/load_menus") {
                return send(200, "application/json", JSON.stringify({ root: { id: "root", name: "root", children: [] } }));
            }
            if (path.startsWith("/web/bundle/")) {
                const bundle = manifest.bundles[path.slice("/web/bundle/".length)];
                if (!bundle) return send(404, "text/plain", "Unknown Odoo bundle");
                return send(200, "application/json", JSON.stringify([
                    ...bundle.css.map(({ url }) => ({ type: "link", src: url })),
                    ...bundle.js.map(({ url }) => ({ type: "script", src: url })),
                ]));
            }
            if (/^\/(?:web\/assets|[a-z_]+\/static)\//.test(path)) {
                const target = resolve(root, "." + path);
                const type = types[extname(path)];
                if (type && target.startsWith(root + sep) && (await stat(target)).isFile()) {
                    return send(200, type, await readFile(target));
                }
            }
            return send(404, "text/plain", "Route not implemented");
        } catch (error) {
            if (error.code !== "ENOENT") console.error(error);
            return send(404, "text/plain", "Asset unavailable");
        }
    });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    const server = await createWebClientHost(process.argv[2]);
    server.listen(Number(process.env.PORT || 3000), "127.0.0.1", () => {
        console.log(`Native WebClient at http://127.0.0.1:${server.address().port}/odoo`);
    });
}
