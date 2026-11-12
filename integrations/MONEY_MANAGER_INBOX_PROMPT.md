# Email Transaction Sync Prompt for Money Manager Inbox

Use the prompt below for automated runs to fetch email transaction alerts via the `personal-mail` MCP server and update the Money Manager import inbox.

---

Read my email transaction alerts through personal-mail MCP and maintain:

`/home/suganthan/Files/Projects/Money Manager/data/imports/money-manager-inbox.json`

Schema:

```json
{
  "version": 1,
  "entries": [
    {
      "id": "...",
      "date": "YYYY-MM-DD",
      "amount": 0.0,
      "account": "...",
      "direction": "debit|credit",
      "narration": "..."
    }
  ]
}
```

Core Rules:

1. Scope & Isolation:
   - Strictly do NOT access or inspect any other file or folder in the "Money Manager" project. Only read and atomically update the inbox JSON.
   - When empty, write {"version": 1, "entries": []}. Max limits: 100 entries, 64 KiB.

2. Date Cutoff:
   - Only import transactions dated from October 22, 2026 onwards (date >= 2026-10-22). All prior transactions have already been imported into the app.

3. Valid Values:
   - Allowed accounts (exact case): HDFC, Kotak, Payzapp, Amazon, Flipkart.
   - Date: YYYY-MM-DD. Amount: Positive INR number with up to 2 decimals. Direction: "debit" or "credit".

4. Deduplication, Pass-Through & Refund Clubbing:
   - Same-day Pass-Through: If money is debited from HDFC to fund a PayZapp payment immediately on the same day, keep ONLY the HDFC debit entry. Discard the PayZapp load (credit) and deduction (debit) legs.
   - Internal Transfers / Wallet Loads: When money moves between accounts (e.g., HDFC -> PayZapp load), do not record both legs as expenses. Keep only one leg to prevent duplicate accounting.
   - Club Multiple Same-Day Refunds: When multiple debit card refund credits arrive on the same date for the same account (e.g., split refunds for one transaction), club them into a single credit entry for that date with the summed amount and stable ID (e.g. "Kotak:refund:YYYY-MM-DD").
   - Filter Noise: Exclude test forwarder alerts, failed/refunded attempts, login/card setting notices, and promotional messages. Capture completed transactions only.

5. Narration Conventions:
   - Use the Merchant Name or Counterparty / VPA (e.g., "RELIANCE RETAIL LIMITED", "Maheswari M", "*00-8@okicici").
   - For generic debit card refunds without merchant name: use "Debit Card refund".
   - For PayZapp wallet debits without a merchant name in the alert: use "Wallet spend".
   - For standalone wallet top-ups: use "Wallet load".

6. Stability & Atomicity:
   - Generate stable IDs across runs (e.g., `Kotak:<rrn>`, `Kotak:refund:<date>`, `HDFC:<ref>`, `Flipkart:<orderId>`, `email-<id>:1`).
   - Do NOT modify or overwrite existing already-imported IDs; append only new entries.
   - Delete entries only upon explicit user confirmation and cleanup request.
   - Always update the file atomically using a temporary file in the same directory before replacing.
