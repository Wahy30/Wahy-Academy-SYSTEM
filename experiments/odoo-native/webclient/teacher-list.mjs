// Read-only compatibility boundary for the local WebClient experiment.
const model = "wahy.teacher";
const endpoint = `/web/dataset/call_kw/${model}/`;
const fields = {
    id: { type: "integer", string: "ID", readonly: true },
    name: { type: "char", string: "Name", readonly: true },
    display_name: { type: "char", string: "Display name", readonly: true },
    max_weekly_minutes: { type: "integer", string: "Weekly minutes", readonly: true },
};

export function teacherListGateway(worker) {
    const origin = new URL(worker);
    if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1" ||
        origin.pathname !== "/" || origin.username || origin.password || origin.search || origin.hash) {
        throw new Error("The experiment requires a loopback Worker origin");
    }
    const ids = new Map();
    const read = (path, cookie) => fetch(new URL(path, origin), {
        headers: { cookie: cookie || "" }, redirect: "error",
    });
    const menus = {
        root: { id: "root", name: "root", children: [1] },
        1: { id: 1, appID: 1, actionID: 1, actionModel: "ir.actions.act_window", name: "Teachers", children: [] },
    };
    const views = {
        list: { id: 1, arch: '<list create="0" edit="0" delete="0" import="0" export_xlsx="0"><field name="name"/><field name="max_weekly_minutes"/></list>' },
        search: { id: 2, arch: '<search><field name="name"/></search>' },
    };
    return {
        read, menus,
        async rpc(path, params, cookie) {
            const isAction = path === "/web/action/load" && params?.action_id === 1;
            const isMetadata = path === endpoint + "get_views" && params?.model === model;
            if (isAction || isMetadata) {
                const access = await read("/api/teachers", cookie);
                await access.body.cancel();
                if (!access.ok) throw new Error(`Wahy rejected teacher access (${access.status})`);
            }
            if (isAction) {
                return {
                    id: 1, name: "Teachers", type: "ir.actions.act_window", target: "current",
                    res_model: model, views: [[1, "list"]], context: {}, domain: [],
                };
            }
            if (isMetadata) return { models: { [model]: { fields } }, views };
            if (path !== endpoint + "web_search_read" || params?.model !== model) throw new Error("Unsupported method");
            const { domain = [], offset = 0, limit = 80, order = "", specification = {} } = params.kwargs || {};
            if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 500) {
                throw new Error("Unsupported pagination");
            }
            if (!Array.isArray(domain) || (domain.length && (domain.length !== 1 || domain[0]?.[0] !== "name" ||
                domain[0]?.[1] !== "ilike" || typeof domain[0]?.[2] !== "string"))) {
                throw new Error("Unsupported search domain");
            }
            const query = domain.length ? "?" + new URLSearchParams({ name: domain[0][2] }) : "";
            const data = await read("/api/teachers" + query, cookie);
            if (!data.ok) {
                await data.body.cancel();
                throw new Error(`Wahy rejected teacher search (${data.status})`);
            }
            const { teachers } = await data.json();
            const records = teachers.map(row => {
                if (!ids.has(row.id)) ids.set(row.id, ids.size + 1);
                return { id: ids.get(row.id), name: row.name, display_name: row.name, max_weekly_minutes: row.max_weekly_minutes };
            });
            if (order) {
                const [field, direction] = order.split(" ");
                if (!["name", "max_weekly_minutes"].includes(field) || !["asc", "desc"].includes(direction?.toLowerCase())) {
                    throw new Error("Unsupported teacher sort");
                }
                records.sort((a, b) => (typeof a[field] === "string" ? a[field].localeCompare(b[field]) : a[field] - b[field])
                    * (direction.toLowerCase() === "desc" ? -1 : 1));
            }
            return {
                length: records.length,
                records: records.slice(offset, offset + limit).map(row =>
                    Object.fromEntries(Object.entries(row).filter(([field]) => field === "id" || Object.hasOwn(specification, field)))),
            };
        },
    };
}
