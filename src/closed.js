/** What answers in the port of the gateway while the messages do not open with the key of this server: why, to anybody, and nothing of guri. */
import { json, listenAt } from "./web.js";

const WHY = "guri is closed: its messages are encrypted, and neither GURI_KEY nor GURI_CODE of this server opens them. Put the key in GURI_KEY, or the recovery code of the owner in GURI_CODE";
const PAGE = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="10">
<title>guri</title>
<style>:root { color-scheme: light dark; font: 16px/1.5 system-ui, sans-serif; } p { max-width: 32em; margin: 20vh auto 0; padding: 20px; }</style>
<p>${WHY}`;
const HEADERS = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" };

/** The page and /health are a 200: with another one the platform stops the traffic, and nobody could read it. */
export const openClosed = (address) => listenAt(address, async (request) => {
  const { pathname } = new URL(request.url);
  if (pathname === "/") return new Response(PAGE, { headers: HEADERS });
  return pathname === "/health" ? json({ ok: false, closed: WHY }) : json({ error: WHY }, 503);
});
