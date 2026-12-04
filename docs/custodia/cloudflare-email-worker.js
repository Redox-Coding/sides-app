// Cloudflare Email Worker for Dentro ticket custody (catch-all route of the custody subdomain -> this Worker).
// Forwards the RAW message (Dentro verifies DKIM itself) to the custody webhook with the shared secret.
// Worker settings: DENTRO_INBOUND_URL = https://<app>/api/custody-inbound/cloudflare ; secret DENTRO_INBOUND_SECRET.
// Email Routing and Workers Free cost nothing; the domain's DNS must be on Cloudflare.
export default {
  async email(message, env) {
    if (message.rawSize > 4.4e6) { message.setReject("Message too large for Dentro custody (max 4 MB)"); return; } // Vercel body limit
    const raw = await new Response(message.raw).arrayBuffer();
    const r = await fetch(env.DENTRO_INBOUND_URL, {
      method: "POST",
      headers: { "content-type": "application/octet-stream", "x-dentro-secret": env.DENTRO_INBOUND_SECRET, "x-dentro-rcpt": message.to },
      body: raw,
    });
    // 200 = processed (listed, review or unmatched). Anything else: throw so the delivery fails and the sender retries.
    if (!r.ok) throw new Error("dentro custody webhook " + r.status);
  },
};
