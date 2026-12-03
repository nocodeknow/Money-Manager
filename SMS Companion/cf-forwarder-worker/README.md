# SMS webhook migration

SMS ingestion now also runs inside `cloud-mail-personal`, deployed from [the unified inbox project](../../Mail%20Automation/unified-worker/wrangler.jsonc).

New endpoint: https://cloud-mail-personal.sugusuganthan0000.workers.dev/forward

Keep the existing API key. The owner confirmed the installed phone was switched to the new endpoint and its test forward succeeded. The Android source default also uses the new endpoint.

The old `sms-forwarder-webhook` Worker was retired on 16 November 2026. This directory is retained as a recovery/reference source; use `npm run deploy` in `Projects/Mail Automation/unified-worker` for normal server maintenance. No database or stored SMS was moved.
