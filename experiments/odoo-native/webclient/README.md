# Standalone Odoo Community WebClient

This experiment carries the original Community WebClient in its normal Odoo asset bundles. It runs the upstream module loader, services, registries, Owl and QWeb from the pin in the exporter. The exporter uses a disposable Odoo database at build time to resolve manifest order, compile SCSS and collect translations. The runtime serves exported files and a small set of HTTP bootstrap contracts from Node on loopback.

## Export and run

1. Check out Community at [the pinned revision](https://github.com/odoo/odoo/tree/fc67ef99bcb976458629c24727af7bba8279d62b), install its build dependencies, and initialize a disposable PostgreSQL database with the `web,mail` addons. Use `web` alone for the smaller Community web build.
2. Set `WAHY_ODOO_ASSET_DIR` to an absolute output path that does not yet exist. From the Odoo checkout, run `python odoo-bin shell -d <disposable-db> --no-http < /path/to/export_assets.py` with that database's connection options. CI contains a complete example.
3. After stopping the build-time Odoo and PostgreSQL services, run `node experiments/odoo-native/webclient/server.mjs "$WAHY_ODOO_ASSET_DIR"`. It listens at `http://127.0.0.1:3000/odoo` by default. Set `PORT` for a separate loopback port.
4. Run `CHROME_BIN=/path/to/chrome node experiments/odoo-native/webclient/boot.test.mjs "$WAHY_ODOO_ASSET_DIR"`. The test mounts the native shell, renders a native dialog, verifies view registrations and loads Graph and Pivot through the upstream lazy asset service. The `mail` variant additionally verifies Activity and Chatter module registration.

The output includes Odoo LICENSE and COPYRIGHT, original static sources for the installed addons, a pin and asset checksums. Keep the corresponding [pinned upstream source](https://github.com/odoo/odoo/tree/fc67ef99bcb976458629c24727af7bba8279d62b), build instructions and dependency notices available with any redistributed bundle. Generated assets stay outside the application source tree.

## Runtime boundary

This standalone host uses a synthetic bootstrap session and an empty menu, with no access to Wahy records. Its loopback policy permits dynamic Owl compilation. Wahy's Pages policy and production routes are outside this host. The loader registers native views and mail extensions. Opening real actions, loading view metadata, CRUD, permissions, mail data and bus behavior require explicit session and Worker-backed contracts. The existing authenticated Teacher adapter tests cover Worker/D1 separately.
