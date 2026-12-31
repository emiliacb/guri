/**
 * A page that a plugin gives to a browser that another service sent, like the end of a login. Nothing runs in it and nothing is loaded.
 * @param {string} title in HTML, as the body: what somebody else wrote goes through Bun.escapeHTML() before
 * @param {string} body
 * @param {{ status?: number, action?: string }} [options] `action` is the origin where its form goes, if it has one
 */
export const page = (title, body, { status = 200, action = "'none'" } = {}) => new Response(`<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title>
<style>:root { color-scheme: light dark } body { max-width: 34rem; margin: 20vh auto; padding: 0 1.5rem; font: 16px/1.5 system-ui } button, input { font: inherit; padding: .4rem 1rem }</style>
<h1>${title}</h1>
${body}
</html>
`, { status, headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": `default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action ${action}; frame-ancestors 'none'`, "referrer-policy": "same-origin" } }); // without it, the browser does not say where a form to the gateway comes from, and web.js refuses it
