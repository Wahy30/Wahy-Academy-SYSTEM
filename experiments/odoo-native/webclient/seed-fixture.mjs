// Emits SQL for a fresh local D1 database created only for the browser smoke test.
import { hashPassword } from "../../../src/shared/crypto.ts";

const password = process.env.WAHY_FIXTURE_PASSWORD;
if (!password) throw new Error("Set the throwaway WAHY_FIXTURE_PASSWORD");
const hash = await hashPassword(password);
const stamp = new Date().toISOString();
console.log(`INSERT INTO users (id, name, username, password_hash, role, role_key, created_at, updated_at)
VALUES ('local-webclient-user', 'Fixture coordinator', 'local_webclient_user', '${hash}', 'coordinator', 'coordinator', '${stamp}', '${stamp}');
INSERT INTO teachers (id, name, gender, max_weekly_minutes, created_at, updated_at)
VALUES ('local-webclient-teacher', 'Native Worker teacher fixture', 'male', 660, '${stamp}', '${stamp}');`);
