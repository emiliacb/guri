/** A Graph API of WhatsApp made from what its docs say, which never leaves this computer, and the webhooks that Meta would sign. */
import { createHmac } from "node:crypto";

export const TOKEN = "token_test";
export const SECRET = "secret_test";
export const VERIFY = "verify_test";
export const PHONE = "1000";

export function openGraph() {
  const requests = []; // with the ones that failed
  const sent = []; // the texts and the stickers that would arrive
  const media = new Map(); // bytes, by id
  /** What the next requests get: it returns nothing, or an error like { status, code, message }. */
  const server = { requests, sent, media, fail: () => undefined };
  const failure = ({ status = 400, code, message = "failed" }) => Response.json({ error: { message: `(#${code}) ${message}`, type: "OAuthException", code, error_data: { messaging_product: "whatsapp", details: message }, fbtrace_id: "A1" } }, { status });

  const http = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      const { pathname } = new URL(request.url);
      const body = request.method === "POST" ? request.headers.get("content-type").startsWith("multipart/") ? Object.fromEntries(await request.formData()) : await request.json() : undefined;
      requests.push({ method: request.method, path: pathname, body });
      const failed = server.fail(requests.at(-1));
      if (failed) return failure(failed);
      if (request.headers.get("authorization") !== `Bearer ${TOKEN}`) return failure({ status: 401, code: 190, message: `bad token ${request.headers.get("authorization")}` });

      const [, , id, file] = pathname.split("/");
      if (file === "bytes") return new Response(media.get(id));
      if (!body) return media.has(id) ? Response.json({ messaging_product: "whatsapp", url: `${server.url}/${id}/bytes`, mime_type: "image/png", file_size: media.get(id).length, id }) : failure({ code: 100 });
      if (id === PHONE && file === "media" && body.messaging_product === "whatsapp" && body.type === "image/webp" && body.file.type === "image/webp" && body.file.size <= 100_000) {
        media.set(String(media.size + 500), await body.file.bytes());
        return Response.json({ id: String(media.size + 499) });
      }
      if (id !== PHONE || file !== "messages" || body.messaging_product !== "whatsapp") return failure({ code: 100 });
      if (body.status === "read") return Response.json({ success: true });
      if (body.type === "sticker" && media.has(body.sticker.id)) {
        sent.push({ to: body.recipient, sticker: body.sticker.id });
        return Response.json({ messaging_product: "whatsapp", contacts: [{ user_id: body.recipient }], messages: [{ id: `wamid.out${sent.length}` }] });
      }
      if (!body.recipient || body.type !== "text" || !body.text.body || body.text.body.length > 4096) return failure({ code: 100 });
      sent.push({ to: body.recipient, text: body.text.body });
      return Response.json({ messaging_product: "whatsapp", contacts: [{ user_id: body.recipient }], messages: [{ id: `wamid.out${sent.length}` }] });
    },
  });
  server.url = `http://127.0.0.1:${http.port}/v27.0`;
  server.close = () => http.stop(true);
  return server;
}

let count = 0;
export const now = () => String(Math.floor(Date.now() / 1_000));

/** A message as Meta sends it. By default it has no `from`, as the one of somebody with a username. */
export const messageFrom = (from_user_id, text, more = {}) => ({ from_user_id, id: `wamid.${process.pid}.${++count}`, timestamp: now(), type: "text", text: { body: text }, ...more });

/** What Meta posts. */
export const eventOf = (value, phone = PHONE) => ({
  object: "whatsapp_business_account",
  entry: [{ id: "2000", changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { display_phone_number: "15550001111", phone_number_id: phone }, ...value } }] }],
});

export const sign = (body, secret = SECRET) => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

/** Posts it to the plugin, signed. */
export function deliver(url, event, { signature, secret } = {}) {
  const body = typeof event === "string" ? event : JSON.stringify(event);
  return fetch(url, { method: "POST", body, headers: { "content-type": "application/json", "x-hub-signature-256": signature ?? sign(body, secret) } });
}

/** Delivers messages with the name of who wrote them. */
export const deliverMessages = (url, ...messages) => deliver(url, eventOf({ contacts: messages.map(({ from_user_id }) => ({ profile: { name: "Emilia" }, user_id: from_user_id })), messages }));
