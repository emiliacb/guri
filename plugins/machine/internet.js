/** What the machine of the agents reaches outside, decided where not even its root can change it. machine.swift does the same in a Mac. */
import dns from "node:dns/promises";
import { BlockList, connect, isIPv4 } from "node:net";
import { networkInterfaces } from "node:os";

const MAX_LINE = 300;
const LINE_MS = 10_000; // for the first line: one that says nothing would keep its place from the others
// The networks that are not the internet. The last one is not private, but in Azure it is the computer that has this one.
const CLOSED = ["0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24", "192.168.0.0/16", "198.18.0.0/15", "224.0.0.0/3", "168.63.129.16/32"];

/** Whether an address is one of IPv4 of the internet, and not of this computer or of the networks where it is. */
export function isPublic(address) {
  if (!isIPv4(address)) return false;
  const closed = new BlockList();
  const own = Object.values(networkInterfaces()).flat().filter(({ family }) => family === "IPv4").map(({ cidr }) => cidr);
  for (const [net, size] of [...CLOSED, ...own].map((one) => one.split("/"))) Number(size) ? closed.addSubnet(net, Number(size)) : closed.addAddress(net);
  return !closed.check(address);
}

/** The first line that arrives, or nothing if it ends before or is too long. What comes after it waits to be read. */
export const firstLine = (socket) => new Promise((done) => {
  let said = Buffer.alloc(0);
  const over = (line) => {
    socket.off("data", hear).off("end", none).off("close", none).pause();
    done(line);
  };
  const none = () => over("");
  const hear = (data) => {
    said = Buffer.concat([said, data]);
    const at = said.indexOf(10);
    if (at < 0) return said.length < MAX_LINE ? undefined : none();
    over(said.toString("utf8", 0, at));
    if (at + 1 < said.length) socket.unshift(said.subarray(at + 1));
  };
  socket.on("data", hear).on("end", none).on("close", none).resume(); // it is paused if another line was read before
});

/** Passes what comes from each side to the other. When one ends, the other gets what was left and ends too, also if it says nothing. */
export function pass(one, other) {
  for (const [from, to] of [[one, other], [other, one]]) {
    from.on("close", () => from.errored ? to.destroy() : to.end(() => to.destroy()));
    from.pipe(to);
  }
}

const reach = (host, port) => new Promise((done) => {
  if (!isPublic(host) || !(Number.isInteger(port) && port > 0 && port < 65_536)) return done(undefined);
  const socket = connect({ host, port }, () => done(socket)).on("error", () => done(undefined));
});

/**
 * What the machine asks for, in its first line: `tcp <address> <port>`, answered with `ok` before what goes through, or `name <name>`, with its addresses. A name is
 * never where it connects, so one that changes after it was looked at changes nothing.
 * @param {import("node:net").Socket} socket
 */
export async function answer(socket) {
  socket.setTimeout(LINE_MS, () => socket.destroy());
  const [what, host, port] = (await firstLine(socket)).split(" ");
  socket.setTimeout(0);
  if (what === "name") return socket.resume().end(`${(await dns.lookup(host, { family: 4, all: true }).catch(() => [])).map(({ address }) => address).filter(isPublic).join(" ")}\n`);
  const there = what === "tcp" ? await reach(host, Number(port)) : undefined;
  if (!there || socket.destroyed) {
    there?.destroy();
    return socket.resume().end("no\n"); // what nobody reads would keep it open
  }
  socket.write("ok\n");
  pass(socket, there);
}
