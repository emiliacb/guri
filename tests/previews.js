/** Some sites for the previews: a server of this computer that is taken as one of the internet. */
import { join } from "node:path";
import { isPublic } from "../plugins/previews/open.js";
import { createReader } from "../plugins/previews/previews.js";
import { addPlugin } from "./setup.js";

export const FILES = join(import.meta.dir, "previews");
export const asked = [];
const html = (head, more = {}) => new Response(`<!doctype html><head>${head}</head>`, { headers: { "content-type": "text/html; charset=utf-8" }, ...more });
const og = (name, content) => `<meta property="og:${name}" content="${content}">`;
export const site = Bun.serve({
  port: 0, hostname: "127.0.0.1", idleTimeout: 0,
  async fetch(request) {
    const { pathname, port } = new URL(request.url);
    asked.push({ host: request.headers.get("host"), path: pathname, cookie: request.headers.get("cookie"), referer: request.headers.get("referer") });
    const to = (location) => new Response(null, { status: 302, headers: { location } });
    if (pathname.startsWith("/file/")) return new Response(Bun.file(join(FILES, pathname.slice(6))));
    if (pathname === "/clip") return new Response(Bun.file(join(FILES, "clip.webm")), { headers: { "content-type": "video/webm" } }); // a video that its address does not say
    if (pathname === "/heavy.gif") return new Response(Buffer.concat([await Bun.file(join(FILES, "moving.gif")).bytes(), Buffer.alloc(3.9 * 1024 * 1024)]), { headers: { "content-type": "image/gif" } });
    if (pathname.startsWith("/card/")) return html(og("title", "Tomatoes") + og("description", "in a pot") + og("image", `/file/${pathname.slice(6)}`));
    if (pathname === "/video") return html(og("title", "Grow") + og("image", "/file/16-9.png") + og("video", "/file/clip.mp4"));
    if (pathname === "/inside") return html(og("title", "Tomatoes") + og("image", `http://inside.example:${port}/file/16-9.png`));
    if (pathname === "/moved") return to("/card/16-9.png");
    if (pathname === "/moved-inside") return to(`http://inside.example:${port}/card/16-9.png`);
    if (pathname === "/moved-number") return to(`http://10.0.0.7:${port}/`);
    if (pathname === "/moved-file") return to("file:///etc/hosts");
    if (pathname === "/around") return to("/around");
    if (pathname === "/long") return html(og("title", "Tomatoes") + "x".repeat(3_000_000) + og("description", "too far"));
    if (pathname === "/heavy.png") return new Response(new Uint8Array(11 * 1024 * 1024), { headers: { "content-type": "image/png" } });
    if (pathname === "/slow") return new Response(new ReadableStream({ async pull(out) { await Bun.sleep(100); out.enqueue(new Uint8Array(1)); } }), { headers: { "content-type": "text/html" } });
    if (pathname === "/not-a-picture.png") return new Response("<script>alert(1)</script>", { headers: { "content-type": "image/png" } });
    if (pathname === "/paper") return new Response("%PDF", { headers: { "content-type": "application/pdf" } });
    return new Response("nothing", { status: 404 });
  },
});
/** The names of the tests lead to the server of here, which is taken as one of the internet, but "inside" is not. */
export const network = {
  find: async (name) => name === "gone.example" ? [] : [{ address: name === "inside.example" ? "127.0.0.2" : "127.0.0.1", family: 4 }],
  isPublic: (address) => address === "127.0.0.1" || isPublic(address),
};
export const at = (path, host = "garden.example") => `http://${host}:${site.port}${path}`;

/** The gateway reads them with the plugin that it has, but from here. */
export function addPreviews(guri) {
  globalThis.previewsForTests = createReader(network);
  addPlugin(guri.dir, "previews", "export const read = async ({ of }) => ({ card: await globalThis.previewsForTests(of) });", { "preview/read": { function: "read", previews: true, help: "for the tests" } });
  guri.readPaths();
}
