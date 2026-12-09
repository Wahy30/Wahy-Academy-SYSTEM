// Runs the pinned Odoo FormCompiler and Owl in Chromium with Wahy's Pages CSP.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { build } from "esbuild";
import { JSDOM } from "jsdom";

const execute = promisify(execFile);
const upstream = await realpath(process.argv[2]);
const pin = "fc67ef99bcb976458629c24727af7bba8279d62b";
const { stdout: revision } = await execute("git", ["-C", upstream, "rev-parse", "HEAD"]);
assert.equal(revision.trim(), pin);
const root = join(upstream, "addons/web/static");
const [owl, loader, owlModule, luxon, headers] = await Promise.all([
    readFile(join(root, "lib/owl/owl.js"), "utf8"),
    readFile(join(root, "src/module_loader.js"), "utf8"),
    readFile(join(root, "lib/owl/odoo_module.js"), "utf8"),
    readFile(join(root, "lib/luxon/luxon.js"), "utf8"),
    readFile(new URL("../../public/_headers", import.meta.url), "utf8"),
]);
const policy = headers.match(/^\s*Content-Security-Policy: (.+)$/m)?.[1];
assert.ok(policy);
assert.doesNotMatch(policy, /'unsafe-eval'/);

// Reuse the actual Owl module instance registered by Odoo's loader.
const exportNames = Array.from(owl.matchAll(/^\s*exports\.(\w+) = /gm), match => match[1]);
const compiler = await build({
    stdin: {
        contents: `
            import { FormCompiler } from "@web/views/form/form_compiler";
            import { useViewCompiler } from "@web/views/view_compiler";
            import { parseXML } from "@web/core/utils/xml";
            window.wahyProbe = { FormCompiler, useViewCompiler, parseXML };
        `,
        resolveDir: root,
    },
    alias: { "@web": join(root, "src") },
    bundle: true,
    write: false,
    plugins: [{
        name: "odoo-owl-module-binding",
        setup(build) {
            build.onResolve({ filter: /^@odoo\/owl$/ }, ({ path }) => ({ path, namespace: "odoo-loader" }));
            build.onLoad({ filter: /.*/, namespace: "odoo-loader" }, () => ({
                contents: `export const { ${exportNames.join(",")} } = odoo.loader.modules.get("@odoo/owl");`,
            }));
        },
    }],
});

const form = '<form><div id="rendered">مدرس تجريبي</div></form>';
const prelude = `
    const { FormCompiler, useViewCompiler, parseXML } = wahyProbe;
    const arch = { probe: parseXML(${JSON.stringify(form)}) };
    const report = (value) => fetch("/result?value=" + encodeURIComponent(value));
`;
const page = `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><main></main>
<script src="/loader.js"></script><script src="/owl.js"></script>
<script src="/owl-module.js"></script><script src="/luxon.js"></script><script src="/compiler.js"></script>
<script src="/probe.js"></script></html>`;
let probeScript = prelude + `
    const qweb = new FormCompiler(arch).compile("probe").outerHTML;
    const utf8 = new TextEncoder().encode(qweb);
    report(btoa(String.fromCharCode(...utf8)));
`;
const resources = {
    "/": ["text/html; charset=utf-8", page],
    "/loader.js": ["text/javascript; charset=utf-8", loader],
    "/owl.js": ["text/javascript; charset=utf-8", owl],
    "/owl-module.js": ["text/javascript; charset=utf-8", owlModule],
    "/luxon.js": ["text/javascript; charset=utf-8", luxon],
    "/compiler.js": ["text/javascript; charset=utf-8", compiler.outputFiles[0].text],
};
let reportResult;
const server = createServer((request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    if (url.pathname === "/result") {
        response.writeHead(204).end();
        reportResult(url.searchParams.get("value"));
        return;
    }
    const entry = request.url === "/probe.js"
        ? ["text/javascript; charset=utf-8", probeScript]
        : Object.hasOwn(resources, request.url) && resources[request.url];
    if (!entry) {
        response.writeHead(404).end();
        return;
    }
    const [type, content] = entry;
    response.writeHead(200, {
        "Content-Type": type, "Content-Security-Policy": policy, "Cache-Control": "no-store",
    }).end(content);
});

const profile = await mkdtemp(join(tmpdir(), "wahy-odoo-csp-"));
server.listen(0, "127.0.0.1");
try {
    await once(server, "listening");
    const { port } = server.address();
    const runBrowser = async () => {
        const report = new Promise(resolve => { reportResult = resolve; });
        const browser = spawn(process.env.CHROME_BIN || "chromium", [
            "--headless", "--disable-dev-shm-usage", "--no-proxy-server",
            `--user-data-dir=${profile}`, `http://127.0.0.1:${port}/`,
        ], { stdio: "ignore" });
        const closed = once(browser, "close");
        let deadline;
        try {
            return await Promise.race([
                report,
                closed.then(([code]) => { throw new Error(`Chromium closed before reporting (exit ${code})`); }),
                new Promise((_, reject) => {
                    deadline = setTimeout(() => reject(new Error("Chromium did not report a CSP result")), 15000);
                }),
            ]);
        } finally {
            clearTimeout(deadline);
            browser.kill();
            await closed.catch(() => {});
        }
    };
    const qweb = Buffer.from(await runBrowser(), "base64").toString("utf8");
    assert.match(qweb, /o_form_renderer/);
    assert.match(qweb, /مدرس تجريبي/);

    // Only the trusted probe template is compiled in the build process. The
    // static factory is the same format that Owl accepts via registerTemplate.
    const offline = new JSDOM("", { runScripts: "outside-only", pretendToBeVisual: true });
    let factory;
    try {
        offline.window.eval(owl);
        class BuildComponent extends offline.window.owl.Component {}
        const app = new offline.window.owl.App(BuildComponent);
        factory = app._compileTemplate("wahy.probe", qweb).toString();
    } finally {
        offline.window.close();
    }

    probeScript = prelude + `
        const violation = new Promise(resolve => {
            document.addEventListener("securitypolicyviolation", event => {
                if (event.blockedURI === "eval" && event.disposition === "enforce") resolve(event.effectiveDirective);
            });
        });
        class Dynamic extends owl.Component {
            static template = useViewCompiler(FormCompiler, arch).probe;
        }
        let blocked = false;
        try {
            new owl.App(Dynamic).getTemplate(Dynamic.template);
        } catch (error) {
            blocked = error.cause?.name === "EvalError";
        }

        class Precompiled extends owl.Component {
            static template = "wahy.probe";
            get __comp__() { return this; }
        }
        owl.App.registerTemplate(Precompiled.template, (${factory}));
        const props = { record: { dirty: false, isNew: false, isInEdition: false } };
        const app = new owl.App(Precompiled, { props });
        Promise.all([violation, app.mount(document.querySelector("main"))]).then(([directive]) => {
            const node = document.querySelector(".o_form_renderer #rendered");
            return report(blocked && directive === "script-src" && node?.textContent === "مدرس تجريبي"
                ? "native-dynamic-blocked-precompiled-rendered" : "failed");
        }).catch(error => report(error.cause?.message || error.message));
    `;
    assert.equal(await runBrowser(), "native-dynamic-blocked-precompiled-rendered");
    console.log("Pinned Odoo FormCompiler: runtime Owl compilation blocked; its precompiled form layout rendered under Wahy CSP.");
} finally {
    server.closeAllConnections();
    server.close();
    await rm(profile, { recursive: true, force: true });
}
