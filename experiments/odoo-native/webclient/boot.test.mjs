import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createWebClientHost } from "./server.mjs";

const directory = process.argv[2];
const manifest = JSON.parse(await readFile(join(directory, "manifest.json"), "utf8"));
const server = await createWebClientHost(directory);
const profile = await mkdtemp(join(tmpdir(), "wahy-webclient-"));
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = spawn(process.env.CHROME_BIN || "chromium", [
    "--headless", "--disable-dev-shm-usage", "--no-proxy-server", "--remote-debugging-port=0",
    `--user-data-dir=${profile}`, origin + "/odoo",
], { stdio: "ignore" });
const closed = once(browser, "close");
closed.catch(() => {});
let socket;

async function waitUntil(check) {
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline && browser.exitCode === null) {
        const value = await check();
        if (value) return value;
        await delay(100);
    }
    throw new Error("Chromium did not reach the expected WebClient boot state");
}

try {
    const port = await waitUntil(async () => {
        try {
            return (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0];
        } catch (error) {
            if (error.code !== "ENOENT") throw error;
        }
    });
    const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const page = tabs.find(tab => tab.type === "page");
    assert.ok(page?.webSocketDebuggerUrl);
    socket = new WebSocket(page.webSocketDebuggerUrl);
    await once(socket, "open");
    let id = 0;
    async function evaluate(expression, awaitPromise = false) {
        const call = ++id;
        const pending = new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                socket.removeEventListener("message", receive);
                reject(new Error("Chromium did not respond"));
            }, 3000);
            function receive(event) {
                const message = JSON.parse(event.data);
                if (message.id !== call) return;
                clearTimeout(timer);
                socket.removeEventListener("message", receive);
                resolve(message.result?.result?.value);
            }
            socket.addEventListener("message", receive);
        });
        socket.send(JSON.stringify({ id: call, method: "Runtime.evaluate", params: { expression, returnByValue: true, awaitPromise } }));
        return pending;
    }
    await waitUntil(() => evaluate("globalThis.odoo?.isReady === true && Boolean(document.querySelector('.o_main_navbar'))"));
    assert.equal(await evaluate(`["form", "list", "kanban", "calendar"].every(
        name => odoo.loader.modules.get("@web/core/registry").registry.category("views").contains(name)
    )`), true);
    assert.equal(await evaluate(`Boolean(odoo.loader.modules.get("@web/webclient/actions/action_service")
        && odoo.loader.modules.get("@web/search/control_panel/control_panel"))`), true);
    assert.equal(await evaluate(`(async () => {
        await odoo.loader.modules.get("@web/core/assets").loadBundle("web.assets_backend_lazy");
        return Boolean(odoo.loader.modules.get("@web/views/graph/graph_view")
            && odoo.loader.modules.get("@web/views/pivot/pivot_view"));
    })()`, true), true);
    assert.equal(await evaluate(`(() => {
        const { Component } = odoo.loader.modules.get("@odoo/owl");
        const { ConfirmationDialog } = odoo.loader.modules.get("@web/core/confirmation_dialog/confirmation_dialog");
        Component.env.services.dialog.add(ConfirmationDialog, { body: "Wahy native dialog smoke test" });
        return true;
    })()`), true);
    await waitUntil(() => evaluate(`Array.from(document.querySelectorAll(".modal-body")).some(
        element => element.textContent.includes("Wahy native dialog smoke test")
    )`));
    if (manifest.modules.includes("mail")) {
        assert.equal(await evaluate(`(() => {
            const modules = odoo.loader.modules;
            return modules.get("@web/core/registry").registry.category("views").contains("activity")
                && modules.has("@mail/chatter/web/form_renderer");
        })()`), true);
        console.log("Community mail Activity and Chatter modules registered.");
    }
    console.log("Pinned native WebClient mounted its navbar and registered Form, List, Kanban and Calendar on the standalone host; lazy Graph and Pivot loaded and the native dialog rendered.");
} finally {
    socket?.close();
    browser.kill();
    await closed.catch(() => {});
    server.closeAllConnections();
    server.close();
    await rm(profile, { recursive: true, force: true });
}
