# Documentation Index

## Agent & Maintainer Guides

- [Agent Instructions](../AGENTS.md) — Core rules, non-negotiable invariants, repo map, and verification gates
- [Agent Maintenance Recipes](AGENT-MAINTENANCE.md) — Safe step-by-step checklists for API, DB, MCP, UI, and Android changes

## Architecture & Core Flows

- [Backend Architecture](backend.md) — API routes, database schema, migrations, and local vs Cloudflare runtimes
- [Authentication](auth.md) — Better Auth, Google sign-in, app passwords, and OAuth setup
- [Inbox](inbox.md) — Transaction staging, matching, and review workflow
- [Agent Imports & MCP](agent-import.md) — `/api/agent/mcp` tools, OAuth scopes, and Hermes integration
- [Client Portal](client-portal.md) — Read-only client statement portal and access tokens
- [Client Portal Design](client-portal-design.md) — UI and layout notes for client statements

## Deployment & Operations

- [Local Deployment](deployment.md) — Local SQLite setup and development servers
- [Cloudflare Hosting](cloudflare.md) — Workers, D1, Durable Objects, cron, and production bindings
- [GitHub & Releases](github.md) — CI/CD and release pipeline
- [Operations & Unresolved Tasks](operations.md) — Production cutover log, recovery artifacts, and open operational tasks
- [Startup & Releases](startup-and-releases.md) — Performance budgets, startup checks, and release verification

## Architecture Decision Records (ADRs)

- [ADR-0001: Direct Ingest and Prefilter](adr/adr-0001-direct-ingest-and-prefilter.md)
- [ADR-0002: Hermes Live Classification](adr/adr-0002-hermes-live-classification.md)
- [Live Classification Goal](live-classification-goal.md)

## Performance Evidence

- [Baseline Metrics](performance-baseline.json)
- `performance/loading-and-ledger/` — Cold/repeat load snapshots and bundle comparisons
