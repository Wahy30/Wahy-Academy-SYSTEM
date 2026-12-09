// Experimental Wahy-to-Odoo contract bridge. Not imported by the deployed app.
export const MODEL = "wahy.teacher";
const EDITABLE = new Set(["name", "max_weekly_minutes"]);
const PUBLIC = ["name", "gender", "max_weekly_minutes", "active", "display_name"];
export class BridgeError extends Error {
    constructor(message, status = 400) { super(message); this.status = status; }
}
function checked(profile, id) {
    const t = profile?.teacher;
    if (!t || t.id !== id || typeof t.name !== "string" || !t.name.trim()
        || typeof t.gender !== "string" || !Array.isArray(t.subjects) || !Array.isArray(t.languages)
        || !Number.isInteger(t.max_weekly_minutes) || t.max_weekly_minutes < 1 || t.max_weekly_minutes > 10080
        || typeof t.active !== "boolean" || !(t.user_id === null || typeof t.user_id === "string")
        || typeof t.updated_at !== "string" || !Number.isFinite(Date.parse(t.updated_at))
        || new Date(t.updated_at).toISOString() !== t.updated_at) {
        throw new BridgeError("Malformed or mismatched teacher acknowledgement", 502);
    }
    return structuredClone(t);
}
function project(t, id, specification) {
    const values = {...t, display_name: t.name};
    const result = { id };
    for (const field of Object.keys(specification ?? {})) {
        if (field === "id") continue;
        if (!PUBLIC.includes(field)) throw new BridgeError("Unsupported field: " + field);
        result[field] = values[field];
    }
    return result;
}
export function teacherBridge({ ids, request }) {
    // IDs are deliberately explicit in this spike. Production requires a durable
    // mapping scoped to the authenticated user, not integer hashes of Wahy IDs.
    const snapshots = new Map(), pending = new Set();
    function target(args) {
        const rows = args?.[0];
        if (!Array.isArray(rows) || rows.length !== 1 || !Number.isSafeInteger(rows[0]) || !ids.has(rows[0])) {
            throw new BridgeError("Only one mapped existing teacher is supported", 404);
        }
        return [rows[0], ids.get(rows[0])];
    }
    return async function call({ model, method, args, kwargs = {} }) {
        if (model !== MODEL || !["web_read","web_save"].includes(method)) {
            throw new BridgeError("Unsupported ORM operation");
        }
        const [resId, id] = target(args);
        const path = "/api/teachers/" + encodeURIComponent(id);
        if (pending.has(resId)) throw new BridgeError("Record request pending", 409);
        if (method === "web_read") {
            pending.add(resId);
            try {
                const record = checked(await request("GET", path), id);
                const result = project(record, resId, kwargs.specification);
                snapshots.set(resId, record);
                return [result];
            } finally { pending.delete(resId); }
        }
        const snapshot = snapshots.get(resId), changes = args[1];
        if (!snapshot) throw new BridgeError("Load the record before saving", 409);
        if (!changes || typeof changes !== "object" || Array.isArray(changes)
            || Object.keys(changes).some(k => !EDITABLE.has(k))) throw new BridgeError("Unsupported or sensitive change");
        const name = Object.hasOwn(changes,"name") ? changes.name : snapshot.name;
        const minutes = Object.hasOwn(changes,"max_weekly_minutes") ? changes.max_weekly_minutes : snapshot.max_weekly_minutes;
        if (typeof name !== "string" || !name.trim() || name.trim().length > 120
            || !Number.isInteger(minutes) || minutes < 1 || minutes > 10080) throw new BridgeError("Invalid teacher fields");
        const normalizedName = name.trim();
        // The Worker validates the patch and performs its own compare-and-swap.
        const body = { expected_updated_at: snapshot.updated_at };
        if (Object.hasOwn(changes, "name")) body.name = normalizedName;
        if (Object.hasOwn(changes, "max_weekly_minutes")) body.max_weekly_minutes = minutes;
        const changed = normalizedName !== snapshot.name || minutes !== snapshot.max_weekly_minutes;
        project(snapshot,resId,kwargs.specification); // fail closed before a write on unsupported projection
        pending.add(resId);
        try {
            const saved = checked(await request("PATCH",path,body),id);
            if (saved.name !== normalizedName || saved.max_weekly_minutes !== minutes
                || (changed && saved.updated_at <= snapshot.updated_at) || saved.gender !== snapshot.gender
                || saved.active !== snapshot.active || saved.user_id !== snapshot.user_id
                || JSON.stringify([...saved.subjects].sort()) !== JSON.stringify([...snapshot.subjects].sort())
                || JSON.stringify([...saved.languages].sort()) !== JSON.stringify([...snapshot.languages].sort())) {
                throw new BridgeError("Write acknowledgement differs; review the record",502);
            }
            snapshots.set(resId,saved);
            return [project(saved,resId,kwargs.specification)];
        } finally { pending.delete(resId); }
    };
}
