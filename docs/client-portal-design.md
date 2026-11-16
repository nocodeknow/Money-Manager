# Client portal design baseline

The current client portal design is approved. Preserve its layout, typography, colors, table, balance card, and header when adding behavior unless a design change is explicitly requested.

- Vertical gaps from the header to the balance card and from the balance card to the statement are 16px.
- The compact search/filter toolbar uses 14px search text, 13px filter text, and 36px controls.
- Filters are All, 15 Days, 30 Days, and Custom. There is no Clear filters action.
- Custom uses the browser's native single-date picker. The chosen start date filters through today and displays as DD-MM-YYYY without a “From” prefix.
- The install icon sits immediately to the left of the theme button. Installed windows hide that icon.

PWA installation uses the browser prompt when available, with manual installation instructions as a fallback. Installation requires HTTPS or localhost; the HTTP LAN preview is for design review. The service worker supplies an offline connection message and does not cache financial data or authenticated pages. The app requires a network connection to load a ledger.
