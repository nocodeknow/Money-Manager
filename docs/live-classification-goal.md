# Live Classification — Goal

## End Goal

Achieve a **reliable, near-instantaneous live classification workflow** where incoming transaction alerts (SMS, Gmail, and webhooks) are classified and staged into the Money Manager Inbox within a few minutes of arrival—while preserving the proven `raw_ingest_events` → `AgentImport` / MCP integrity guarantees.

We will design and build this step by step, starting from a clean slate on top of the existing ingestion staging and Inbox review pipeline.

- **Active Design:** [ADR-0002: Hermes Live Classification Workflow](adr/adr-0002-hermes-live-classification.md)
