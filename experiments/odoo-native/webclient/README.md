# Standalone Odoo Community WebClient

This experiment carries the original Community WebClient in its normal Odoo asset bundles. It runs the upstream module loader, services, registries, Owl and QWeb from the pin in the exporter. The exporter uses a disposable Odoo database at build time to resolve manifest order, compile SCSS and collect translations. The runtime serves exported files and a small set of HTTP bootstrap contracts from Node on loopback.

## Export and run

1. Check out Community at [the pinned revision](https://github.com/odoo/odoo/tree/fc67ef99bcb976458629c24727af7bba8279d62b), install its build dependencies, and initialize a disposable PostgreSQL database with the `web,mail` addons. Use `web` alone for the smaller Community web build.
2. Set `WAHY_ODOO_ASSET_DIR` to an absolute output path that does not yet exist. From the Odoo checkout, run `python odoo-bin shell -d <disposable-db> --no-http < /path/to/export_assets.py` with that database's connection options. CI contains a complete example.
3. After stopping the build-time Odoo and PostgreSQL services, run `node experiments/odoo-native/webclient/server.mjs "$WAHY_ODOO_ASSET_DIR"`. It listens at `http://127.0.0.1:3000/odoo` by default. Set `PORT` for a separate loopback port.
4. Run `CHROME_BIN=/path/to/chrome node experiments/odoo-native/webclient/boot.test.mjs "$WAHY_ODOO_ASSET_DIR"`. The test mounts the native shell, renders a native dialog, verifies view registrations and loads Graph and Pivot through the upstream lazy asset service. The `mail` variant additionally verifies Activity and Chatter module registration.

The output includes Odoo LICENSE and COPYRIGHT, original static sources for the installed addons, a pin and asset checksums. Keep the corresponding [pinned upstream source](https://github.com/odoo/odoo/tree/fc67ef99bcb976458629c24727af7bba8279d62b), build instructions and dependency notices available with any redistributed bundle. Generated assets stay outside the application source tree.

## Runtime boundary

The loopback host permits dynamic Owl compilation for this experiment. Wahy's Pages policy and application routes are outside the host. With no Worker configured, the host uses fixture bootstrap metadata and an empty menu.

## Teachers with local Worker and D1

The optional Teachers gateway maps the native action, list/search views and `web_search_read` to the existing Teacher read endpoint. The Worker remains the authority for the session, permission and visible records. The gateway forwards only the session cookie and supports a read-only projection with name search, pagination and basic sorting over the records returned by the Worker. Its integer IDs belong to this host process. It does not forward arbitrary ORM operations.

For reproduction, use a fresh local D1 persistence directory and run the migration, seeding and Wrangler commands from the CI step. Set `WAHY_LOCAL_WORKER` to the loopback Worker origin and `WAHY_FIXTURE_USER` and `WAHY_FIXTURE_PASSWORD` to the disposable fixture credentials. Run the same browser test. It rejects anonymous menu access, signs in to the real Worker, installs that session cookie in an isolated Chromium profile, and loads and searches the synthetic record through the original list view and ORM service. The seed script uses Wahy's password hashing and only emits SQL. Apply it only to the disposable local DB.

The host has no write adapter, live mail or bus data endpoints, auth UI, or production session bootstrap. Activity and Chatter registration means that their Community frontend code is in the bundle. Functional use still requires those services. The existing authenticated Teacher bridge remains the separate Worker/D1 write proof.
