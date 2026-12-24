/** What a terminal tells after it was cut from the gateway. */
import { afterAll, expect, test } from "bun:test";
import { serve } from "../../src/server.js";
import { createGateway, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const guri = createGateway();
const terminal = createTerminal(guri);
afterAll(() => {
  terminal.screen.kill();
  guri.close();
});

test("what a terminal missed is one notification, without the channel that is in front", async () => {
  for (const path of ["sales", "trips"]) {
    guri.create(path, "ana");
    guri.join(path, "emilia");
  }
  const write = (path) => guri.send("@emilia look", { channel: path, author: "ana" });
  await terminal.open();
  await terminal.press("#terminal\r", "\x1b[I");
  await until(() => guri.attention.isLooking("emilia", guri.channelId("terminal")));
  guri.close();
  await terminal.sees("the gateway stopped");
  terminal.output = "";
  for (const path of ["sales", "trips", "sales", "sales", "terminal"]) write(path);
  guri.close = serve(guri);
  await until(() => terminal.output.includes("\x1b]777;"), "it notifies", 10_000);
  await Bun.sleep(500);
  expect(terminal.output.match(/\x1b\]777[^\x07]*/g)).toEqual(["\x1b]777;notify;4 new messages;#sales, #trips"]);

  terminal.output = "";
  guri.attention.fail("guri could not finish: no money", { channel: guri.channelId("sales"), author: "guri" });
  await until(() => terminal.shown().match(/#sales +4!/), () => terminal.shown());
}, 30_000);
