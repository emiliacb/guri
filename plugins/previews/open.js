/**
 * Asks for something to the internet, and only there: a text that somebody else wrote says the address, and it could lead to this computer or
 * to its network. Each name is resolved here and the connection goes to the address that was looked at, or the name could be another one
 * the second time. It is looked at again after each redirect.
 */
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import { networkInterfaces } from "node:os";

const JUMPS = 5;
const PRIVATE = new BlockList();
for (const range of ["0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "168.63.129.16/32", "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/3"]) {
  const [address, size] = range.split("/");
  PRIVATE.addSubnet(address, Number(size), "ipv4");
}
// All that is on the internet with IPv6 is in 2000::/3, and in it these can carry an address of IPv4 or are of nobody.
const INTERNET = new BlockList();
INTERNET.addSubnet("2000::", 3, "ipv6");
for (const [address, size] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]]) PRIVATE.addSubnet(address, size, "ipv6");

/** The networks where this computer is, also the ones with addresses of the internet. They can change while the gateway is open. */
function networksOf(interfaces) {
  const near = new BlockList();
  for (const { address, cidr, family } of Object.values(interfaces).flat()) near.addSubnet(address, Number(cidr?.split("/")[1] ?? (family === "IPv4" ? 32 : 128)), family.toLowerCase());
  return near;
}

/** Whether an address is on the internet, and not of this computer nor of its neighbours. */
export function isPublic(address, interfaces = networkInterfaces()) {
  const family = isIP(address);
  if (!family || networksOf(interfaces).check(address, `ipv${family}`)) return false;
  return family === 4 ? !PRIVATE.check(address, "ipv4") : INTERNET.check(address, "ipv6") && !PRIVATE.check(address, "ipv6");
}

export const isHttp = (address) => /^https?:$/.test(URL.parse(address)?.protocol ?? "");

/** @param {{ find: (name: string) => Promise<{ address: string, family: number }[]>, isPublic?: (address: string) => boolean }} network */
export function openWith({ find, isPublic: isOpen = isPublic }) {
  /** As node wants it. One private address among the others is enough to refuse the name. */
  function lookup(name, { all }, done) {
    find(name).then((found) => {
      if (!found.length || !found.every(({ address }) => isOpen(address))) throw new Error(`${name} is not on the internet`);
      if (all) done(null, found);
      else done(null, found[0].address, found[0].family);
    }).catch((error) => done(error));
  }

  function ask(url, { accept, signal }) {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (!isHttp(url.href) || url.username || url.password) throw new Error("it is not an address that can be read");
    if (isIP(host) && !isOpen(host)) throw new Error(`${host} is not on the internet`);
    return new Promise((answered, fail) => {
      const headers = { accept, "accept-encoding": "identity", "user-agent": "Mozilla/5.0 (compatible; guri)" };
      (url.protocol === "https:" ? https : http).get(url, { headers, lookup, signal, agent: false }, answered).on("error", fail);
    });
  }

  /**
   * @param {string} address
   * @param {{ accept: string, limit: number, signal: AbortSignal, cut?: { type: RegExp, at: number }, wants?: RegExp }} options what is
   *   larger than `limit` fails, but one of the type of `cut` is only read up to there. The body of a type that nobody `wants` is not read
   * @returns {Promise<{ address: string, type: string, body: Buffer }>} with the last address
   */
  return async (address, { accept, limit, signal, cut, wants }) => {
    let url = new URL(address);
    for (let jumps = 0; jumps <= JUMPS; jumps++) {
      const answer = await ask(url, { accept, signal });
      const { statusCode, headers } = answer;
      if (statusCode >= 300 && statusCode < 400 && headers.location) {
        answer.destroy();
        url = new URL(headers.location, url);
        continue;
      }
      try {
        if (statusCode !== 200) throw new Error(`it answered ${statusCode}`);
        const type = (headers["content-type"] ?? "").toLowerCase();
        const found = { address: url.href, type, body: Buffer.alloc(0) };
        if (wants && !wants.test(type)) return found;
        if ((headers["content-encoding"] ?? "identity") !== "identity") throw new Error("it was compressed without asking");
        const most = cut?.type.test(type) ? cut.at : limit;
        const parts = [];
        let size = 0;
        for await (const part of answer) {
          signal.throwIfAborted();
          parts.push(part);
          size += part.length;
          if (size > most && most === limit) throw new Error("it is too large");
          if (size > most) break;
        }
        return { ...found, body: Buffer.concat(parts).subarray(0, most) };
      } finally { answer.destroy(); }
    }
    throw new Error("it never stops leading to another address");
  };
}
