# Accounting suggestions

Read [the agent instructions](../../integrations/MONEY_MANAGER_ACCOUNTING_AGENT.md) before use.

Run from the repository root, with Python 3 (standard library only):

```bash
python3 scripts/accounting/suggest.py --report > private/accounting-evidence.md
python3 scripts/accounting/suggest.py --input data/imports/money-manager-inbox.json > private/accounting-suggestions.json
python3 -m unittest discover -s scripts/accounting -p 'test_*.py'
```

This is a standalone read-only suggestion tool. It does not post, change the inbox file, or integrate suggestions into the app UI. The input is the existing local inbox envelope. Output includes evidence, candidates, qualitative confidence and, for simple unique exact matches, balanced proposed lines in integer paise.

Personal reports belong under ignored `private/`. The default database is the project's `data/ledger.sqlite`; override with `--db PATH` if the active app uses a different database.

Validation: six focused tests cover bank/journal direction, balanced amounts, conflicting beneficiaries, split abstention, date exclusion, archived targets, generic narration and fuzzy evidence. A retrospective smoke check across historical active-asset lines completed without unbalanced proposals. It uses item descriptions and current corrected labels, so it is not a prospective accuracy benchmark for bank narrations.
