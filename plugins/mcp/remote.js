/**
 * The requests to MCP servers on the network, and to whatever they say that gives their logins. An address can come from somebody who is not
 * the owner, from a server or from a redirect, so each one is checked: only what was added for this computer or its network can reach them.
 */
import { lookup } from "node:dns/promises";
import { BlockList, isIPv6 } from "node:net";
import { Fatal } from "guri";

const MAX_BYTES = 10 * 1024 * 1024; // of one answer
const MAX_JUMPS = 5;
const HARMLESS = ["accept", "mcp-protocol-version"];

const inside = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]]) inside.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::", 96], ["64:ff9b::", 96], ["64:ff9b:1::", 48], ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]]) inside.addSubnet(net, bits, "ipv6");

/** Whether an address is of this computer or of a private network, or a name leads to one. */
export async function isNear(url) {
  const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
  const found = await lookup(host, { all: true }).catch(() => { throw new Fatal(`there is no ${host} on the network`); });
  return found.some(({ address }) => inside.check(address, isIPv6(address) ? "ipv6" : "ipv4"));
}

/** An answer that breaks if it is too long. */
function limited(response) {
  if (!response.body) return response;
  let bytes = 0;
  const count = new TransformStream({
    transform(chunk, controller) {
      bytes += chunk.byteLength;
      if (bytes > MAX_BYTES) controller.error(new Fatal(`it sent more than ${MAX_BYTES / 1024 / 1024} MB at once`));
      else controller.enqueue(chunk);
    },
  });
  return new Response(response.body.pipeThrough(count), { status: response.status, statusText: response.statusText, headers: response.headers });
}

/**
 * What the SDK uses as fetch for a server.
 * @param {boolean} near it was added for this computer or its network
 */
export const fetchFor = (near) => async (address, init = {}) => {
  let url = new URL(address);
  for (let jumps = 0; ; jumps++) {
    if (!near && url.protocol !== "https:") throw new Fatal(`${url.origin} is not https`);
    if (!near && await isNear(url)) throw new Fatal(`${url.host} leads to the network of the gateway`);
    const response = await fetch(url, { ...init, redirect: "manual", timeout: false }); // Bun cuts at five minutes by default
    const next = response.status >= 300 && response.status < 400 && response.headers.get("location");
    if (!next || (init.redirect ?? "follow") !== "follow") return limited(response);
    if ((init.method ?? "GET") !== "GET" || jumps === MAX_JUMPS) throw new Fatal(`${url.origin} sends to another address`);
    const from = url;
    url = new URL(next, from);
    if (url.origin !== from.origin) init = { ...init, headers: [...new Headers(init.headers)].filter(([name]) => HARMLESS.includes(name)) }; // a key can be in a header with any name
  }
};
