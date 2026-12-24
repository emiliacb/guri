/** The password that opens the accounts, written in a terminal exactly as it is. */
import { afterAll, expect, test } from "bun:test";
import { createGateway, provider } from "../setup.js";
import { createTerminal } from "../terminal.js";

const guri = createGateway();
const terminal = createTerminal(guri);
afterAll(() => {
  terminal.screen.kill();
  guri.close();
});

test("a password keeps its spaces, typed or pasted, also the ones at its ends", async () => {
  const password = " a pass  word ";
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  guri.config.channels["/"].bots = ["guri", "helper"];
  guri.saveConfig(guri.config);
  guri.create("sales", "emilia");
  await terminal.open();
  guri.saveAgent({ name: "emilia", model: null, password: await Bun.password.hash(password, { algorithm: "bcrypt", cost: 4 }) });
  await guri.rekey("emilia", password);
  await guri.connect("emilia", "mine", "token-SECRET");
  await terminal.press("#terminal\r");
  for (const [i, keys] of [[...password], [`\x1b[200~${password}\x1b[201~`]].entries()) {
    guri.unlocked.clear(); // as when the gateway opens again, for a session that began without the password
    guri.sql("UPDATE sessions SET key = ''");
    provider.answers = [`answer ${i}`];
    await terminal.press(`@helper hello ${i}\r`);
    await terminal.sees("Write your password");
    await terminal.press(...keys, "\r");
    await terminal.sees(`answer ${i}`);
  }
  expect(terminal.output).not.toContain(password);
}, 30_000);
