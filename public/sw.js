/* global self, fetch, Response, URL */
// Keep ledger data and authenticated responses on the network. Nothing is cached.
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.mode !== "navigate" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api")
  )
    return;
  event.respondWith(
    fetch(event.request).catch(
      () =>
        new Response(
          '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Money Manager — Offline</title><body style="font:16px system-ui;max-width:32rem;margin:15vh auto;padding:24px"><h1>You’re offline</h1><p>Connect to the internet to open your ledger. Your financial data is not stored offline.</p><a href="/">Try again</a></body></html>',
          {
            status: 503,
            headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
          },
        ),
    ),
  );
});
