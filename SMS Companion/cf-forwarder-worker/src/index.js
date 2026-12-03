export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // CORS preflight
    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, X-Forwarder-Key, Authorization",
        },
      });
    }

    // Health check
    if (url.pathname === "/health" || url.pathname === "/") {
      return new Response(
        JSON.stringify({
          status: "healthy",
          service: "SMS to Cloud Mail Webhook",
          target: env.TARGET_EMAIL,
        }),
        {
          headers: { "Content-Type": "application/json" },
        }
      );
    }

    // Forwarding endpoint
    if (url.pathname === "/forward" && request.method === "POST") {
      // Authenticate
      const clientKey =
        request.headers.get("X-Forwarder-Key") ||
        request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");

      if (env.WEBHOOK_SECRET && clientKey !== env.WEBHOOK_SECRET) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }

      let payload;
      try {
        payload = await request.json();
      } catch (e) {
        return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }

      const { sender, body, timestamp, matchedRule } = payload;
      if (!body || typeof body !== "string" || !body.trim()) {
        return new Response(JSON.stringify({ error: "Message body is required" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }

      const cleanSender = (sender || "Unknown").trim();
      const cleanBody = body.trim();
      const ruleDesc = matchedRule || "SMS Whitelist";
      const messageDate = timestamp ? new Date(Number(timestamp)) : new Date();
      const formattedDate = messageDate.toISOString().replace("T", " ").substring(0, 19);

      // Subject line
      const firstLine = cleanBody.split("\n")[0].trim();
      const snippet = firstLine.length > 55 ? firstLine.substring(0, 52) + "..." : firstLine;
      const subject = `[SMS] ${cleanSender}: ${snippet}`;

      // Email address representations
      const fromEmail = `${cleanSender.replace(/[^a-zA-Z0-9_-]/g, "")}@sms.mobile`;
      const fromName = `${cleanSender} (SMS)`;
      const targetEmail = env.TARGET_EMAIL || "agent@ai.meegonemad.qzz.io";
      const accountId = Number(env.TARGET_ACCOUNT_ID) || 2;
      const userId = Number(env.TARGET_USER_ID) || 2;
      const messageId = `<sms-${Date.now()}-${Math.random().toString(36).substring(2, 9)}@ai.meegonemad.qzz.io>`;
      const recipientJson = JSON.stringify([{ address: targetEmail, name: "agent" }]);

      // Formatted HTML body
      const htmlContent = `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 620px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff;">
  <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #3b82f6; padding-bottom: 12px; margin-bottom: 16px;">
    <h2 style="margin: 0; font-size: 18px; color: #1e3a8a;">📱 SMS Alert Forwarded</h2>
    <span style="background: #dbeafe; color: #1e40af; font-size: 12px; font-weight: 600; padding: 4px 10px; border-radius: 9999px;">Real-Time Forward</span>
  </div>
  <table style="width: 100%; font-size: 13px; color: #475569; margin-bottom: 16px; border-collapse: collapse;">
    <tr>
      <td style="padding: 4px 0; font-weight: 600; width: 120px; color: #0f172a;">Origin Sender:</td>
      <td style="padding: 4px 0; font-weight: bold; color: #2563eb;">${cleanSender}</td>
    </tr>
    <tr>
      <td style="padding: 4px 0; font-weight: 600; color: #0f172a;">Matched Rule:</td>
      <td style="padding: 4px 0;">${ruleDesc}</td>
    </tr>
    <tr>
      <td style="padding: 4px 0; font-weight: 600; color: #0f172a;">Received At:</td>
      <td style="padding: 4px 0;">${formattedDate} UTC</td>
    </tr>
  </table>
  <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px; font-size: 14px; line-height: 1.5; color: #0f172a; white-space: pre-wrap; word-break: break-word;">${cleanBody.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</div>
  <div style="margin-top: 18px; font-size: 11px; color: #94a3b8; text-align: center; border-top: 1px solid #f1f5f9; padding-top: 10px;">
    Auto-forwarded by Android SMS Forwarder (Pure Carrier SMS Engine)
  </div>
</div>`.trim();

      try {
        // Idempotency / Deduplication check:
        // Check if an identical SMS was already forwarded to this account within the last 7 days
        const existing = await env.DB.prepare(`
          SELECT email_id, subject FROM email
          WHERE account_id = ?
            AND text = ?
            AND create_time >= datetime('now', '-7 days')
            AND is_del = 0
          LIMIT 1
        `).bind(accountId, cleanBody).first();

        if (existing) {
          return new Response(
            JSON.stringify({
              success: true,
              emailId: existing.email_id,
              duplicate: true,
              message: "Duplicate SMS already forwarded to mailbox within 7 days",
            }),
            {
              headers: { "Content-Type": "application/json" },
            }
          );
        }

        // Insert directly into D1 email table
        const insertStmt = env.DB.prepare(`
          INSERT INTO email (
            send_email, name, account_id, user_id, subject, content, text,
            create_time, is_del, type, status, relation, recipient, message_id,
            bcc, in_reply_to, cc, to_email, to_name, unread, code
          ) VALUES (
            ?, ?, ?, ?, ?, ?, ?,
            datetime('now'), 0, 0, 0, '', ?, ?,
            '[]', '', '[]', ?, 'agent', 1, ''
          )
        `);

        const result = await insertStmt
          .bind(
            fromEmail,
            fromName,
            accountId,
            userId,
            subject,
            htmlContent,
            cleanBody,
            recipientJson,
            messageId,
            targetEmail
          )
          .run();

        // Update latest_email_time on target account
        try {
          await env.DB.prepare(
            `UPDATE account SET latest_email_time = datetime('now') WHERE account_id = ?`
          )
            .bind(accountId)
            .run();
        } catch (ignored) {}

        return new Response(
          JSON.stringify({
            success: true,
            emailId: result.meta?.last_row_id,
            messageId,
            subject,
          }),
          {
            headers: { "Content-Type": "application/json" },
          }
        );
      } catch (dbError) {
        return new Response(
          JSON.stringify({
            error: "Failed to persist to Cloud Mail",
            details: dbError.message,
          }),
          {
            status: 500,
            headers: { "Content-Type": "application/json" },
          }
        );
      }
    }

    return new Response(JSON.stringify({ error: "Not Found" }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    });
  },
};
