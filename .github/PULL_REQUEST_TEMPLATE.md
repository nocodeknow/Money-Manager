## Summary

- What changed and why:

## Safety Checklist

- [ ] `npm run check` passes cleanly on the `.nvmrc` Node version
- [ ] Double-entry / integer-paise / atomic batch invariants preserved (if touching ledger logic)
- [ ] Any DB changes use a new numbered migration (no edits to previously applied SQL files)
- [ ] Auth, Client Portal isolation, and MCP `transactions:read` scope checks verified (if touching server/auth/MCP)
- [ ] No secrets, personal data, or unoptimized assets introduced
