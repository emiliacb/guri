/** A Telegram made from what https://core.telegram.org/bots/api says, which never leaves this computer. */
export function openTelegram({ token = "123:SECRET-token" } = {}) {
  const updates = [];
  const requests = [];
  const files = new Map();
  let last = 100;
  /** What the next requests get: `fail` returns nothing, or an error like { error_code, description, parameters }. */
  const server = { token, requests, files, fail: () => undefined };

  const failure = ({ error_code, description, parameters }) => Response.json({ ok: false, error_code, description, parameters }, { status: error_code });
  const refuse = (description) => ({ error_code: 400, description: `Bad Request: ${description}` });
  const methods = {
    async getUpdates({ offset = 0, timeout }, signal) {
      while (updates[0]?.update_id < offset) updates.shift();
      for (const end = Date.now() + timeout * 1_000; !updates.length && Date.now() < end && !signal.aborted;) await Bun.sleep(5);
      return { result: updates.slice(0, 100) };
    },
    sendMessage({ text, entities = [] }) {
      if (!text.trim() || text.length > 4_096) return refuse("message is too long or empty");
      if (entities.some(({ offset, length }) => length < 1 || offset + length > text.length)) return refuse("wrong entity");
      return { result: { message_id: ++last } };
    },
    async sendSticker({ chat_id, sticker }) {
      if (!chat_id || !(sticker instanceof Blob)) return refuse("there is no sticker in the request");
      const { width, height, format } = await new Bun.Image(await sticker.bytes()).metadata();
      return format === "webp" && Math.max(width, height) === 512 ? { result: { message_id: ++last } } : refuse("STICKER_DIMENSIONS_INVALID");
    },
    sendChatAction: () => ({ result: true }),
    getFile: ({ file_id }) => files.has(file_id) ? { result: { file_id, file_path: `photos/${file_id}` } } : refuse("invalid file_id"),
  };

  server.push = (fields) => {
    const update = { update_id: ++last, ...fields };
    updates.push(update);
    return update;
  };
  /** What a person writes to the bot. */
  server.write = (message, id = 7) => server.push({ message: { message_id: last, from: { id, is_bot: false, first_name: "Emi" }, chat: { id, type: "private" }, date: 1, ...message } });
  server.sent = () => requests.filter(({ method, done }) => method === "sendMessage" && done).map(({ body }) => body);

  const http = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    idleTimeout: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      const file = pathname.split(`/file/bot${token}/photos/`)[1];
      if (file) return new Response(files.get(file));
      const method = pathname.split(`/bot${token}/`)[1];
      const row = { method, body: request.headers.get("content-type").startsWith("multipart/") ? Object.fromEntries(await request.formData()) : await request.json(), at: Date.now() };
      requests.push(row);
      if (!method) return failure({ error_code: 401, description: "Unauthorized" });
      const answer = server.fail(row) ?? await methods[method](row.body, request.signal);
      if (answer.error_code) return failure(answer);
      row.done = true;
      return Response.json({ ok: true, ...answer });
    },
  });
  server.url = `http://127.0.0.1:${http.port}`;
  server.close = () => http.stop(true);
  return server;
}
