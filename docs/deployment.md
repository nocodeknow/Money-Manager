# Linux home hosting

Money Manager runs on Node.js with a local SQLite database. The development laptop is the host today; a Linux mini PC can take over later. The hosting machine is the single source of truth. Other devices use its HTTP URL and never open the database file directly. No cloud deployment, tunnel, domain or router port forwarding is needed.

## Current laptop

Open **Money Manager** from the Applications menu, or run:

```bash
npm ci
npm run build
npm start
```

The laptop desktop launcher currently runs Vite hot reload on port 46382 and the watched API on port 46381 in a systemd user service. The standard production launcher builds on a fresh start. Opening the launcher starts the service and a dedicated Brave app window automatically. Native Brave and the `com.brave.Browser` Flatpak are supported. Closing its control window stops the service; closing only the Brave app window does not. Open/Stop controls remain available. It also stops at desktop logout. Keep the laptop awake while other devices use the app.

Copy `.env.example` to `.env` for a new installation. The migrated laptop already has `.env`, including the existing Sheets URL and `HOST=0.0.0.0`. That host setting listens on all IPv4 interfaces, including the home network. Use `HOST=127.0.0.1` for access only on this laptop. `PORT` defaults to 46381. `npm run start:lan` explicitly enables network listening.

Open `http://127.0.0.1:46381` on the host, or `http://<host-home-network-IP>:46381` from another device on the same network. Startup logs print network addresses. Reserve the host's address in your router so the URL stays stable. If the Linux firewall blocks access, allow TCP 46381 only from your trusted home subnet. Do not configure router port forwarding. Listening on all interfaces does not itself limit clients to your home subnet; firewall rules provide that boundary.

There is no app login. Anyone allowed to reach the app can read and change the ledger. This setup assumes trusted home devices. The same-origin write checks remain enabled. Public access or an untrusted shared network requires authentication before use.

## Data and backups

The default database is `data/ledger.sqlite`, outside the source code and ignored by Git. `MONEY_MANAGER_DB` can set an absolute path on another disk. Startup refuses a missing database; initialization/import is explicit. SQL migrations run atomically on startup and applied SQL files have recorded checksums. Existing migrations must not be edited.

Automatic backups run at startup and every 24 hours while the app runs, keeping the latest 30 timestamped snapshots. They use SQLite `VACUUM INTO` and verify database integrity and foreign keys. Backups include committed WAL writes, pending Inbox items, sync receipts and migration history. Set `MONEY_MANAGER_BACKUPS` to another disk or periodically copy backups off the host: same-disk backups do not protect against disk failure. Backup errors appear in the service log.

```bash
npm run db:backup                        # verified full SQLite backup
npm run db:backup -- /path/copy.sqlite    # destination must not already exist
```

Settings > Backup and restore still provides ledger JSON downloads and reviewed restores. JSON excludes pending Inbox entries and receipt history. Full SQLite backups are the preferred way to transfer the whole installation. Do not copy only a live `.sqlite` file: committed changes may still be in its WAL.

## Move to the mini PC

1. Install Linux and Node 24 LTS. Copy/clone the project and run `npm ci` and `npm run build`.
2. Stop the laptop app with `bash scripts/local-app.sh stop`. Take a final full backup with `npm run db:backup`. Keep the laptop stopped until the transfer is verified so new entries cannot diverge.
3. Copy the verified backup and `.env` privately to the mini PC. Adjust any absolute database/backup paths. Leave its `data/ledger.sqlite` absent, then run `npm run db:import -- /absolute/path/backup.sqlite`. Import refuses to overwrite an existing database and verifies the ledger fingerprint.
4. Start with `npm start`; verify the ledger, balances, Inbox and access from your other devices.
5. Install the boot service with `node scripts/install-local-launchers.mjs --boot`. Run `sudo loginctl enable-linger "$USER"` so the systemd user service can run without a login session, then `systemctl --user start money-manager-local.service`. Configure the mini PC to stay awake, reserve its LAN address and restrict the firewall to the home subnet.
6. Verify automatic startup after a reboot. Use the mini PC for daily entries; keep the laptop's development database separate.

The `--boot` service restarts after crashes and is independent of the graphical session. Its desktop controls remain optional. After moving the project or changing the Node installation, rerun the installer. The mini PC can host other apps on their own ports; a local reverse proxy can be added when needed.

## Updates and recovery

Back up before an update. Stop the app, pull/copy the code, run `npm ci`, `npm run check`, then restart. Reuse the existing data path; do not seed or import an older database. New SQL migrations apply at startup. For hot-reload development, use a separate `MONEY_MANAGER_DB` and keep `npm run dev:api` and `npm run dev` running in separate terminals.

For full-database recovery, stop the service and preserve the current database plus WAL/SHM files in a separate recovery folder. Import the selected verified SQLite backup into an absent target database, inspect it, then restart. Never replace a database while a server has it open.

Logs: `journalctl --user -u money-manager-local.service`. Status: `bash scripts/local-app.sh status`.

## Migration completed on 07-10-2026

The local ledger was copied to native SQLite with 751 transactions, 1,585 allocations and 36 ledgers. The imported ledger fingerprint matched the source. The original local-runtime database and prior private backups remain preserved for recovery; they are no longer used by the application.

## Active development launcher

The laptop launcher is installed in development mode with `node scripts/install-local-launchers.mjs --dev`. Start/Open runs Vite on port 46382 with React hot reload and the API on port 46381 with Node watch mode. Open `http://127.0.0.1:46382` locally or `http://<laptop-home-network-IP>:46382` on the home network. Both processes stop together through the existing launcher. Source edits appear without a build; API code edits restart the backend automatically. This mode uses the existing configured ledger database.

`npm run dev:local` starts both development processes in a terminal. The normal installer mode and mini PC `--boot` mode continue to use the built application on port 46381. Development and production modes cannot share that API port simultaneously.
