# Accounting assistant — parked for later

Status: deferred by the owner on 2026-10-29. Do not integrate, schedule, or enable this workflow unless requested.

Everything remains separate from the running app:

- `MONEY_MANAGER_ACCOUNTING_AGENT.md`: agent instructions and accounting rules.
- `../scripts/accounting/README.md`: standalone read-only tool usage and validation notes.
- `../scripts/accounting/suggest.py`: historical evidence retrieval and review suggestions.
- `../private/accounting-evidence.md`: private ledger evidence generated on 2026-10-29.
- `../private/accounting-suggestions.json`: suggestions from the inbox file at that time.

No app routes, database schema, posting behavior, or email ingestion workflow were changed. Nothing runs automatically.

When resuming, refresh the private evidence from the current active database, review the instructions against current accounting policy, and decide whether to use the standalone agent workflow or integrate reviewable suggestions into the app. Existing evidence is a dated reference, not current policy.
