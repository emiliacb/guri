/** The window as an app: it opens guri, and speaks with it by its stdin and its stdout. */
import { expect, setDefaultTimeout, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { connect } from "../../src/client.js";
import { newFolder } from "../folders.js";
import { ROOT, createData, createGateway, newPort, turnOffMachine, until } from "../setup.js";

setDefaultTimeout(60_000);

const isOpen = (dir) => connect({ unix: join(dir, "guri.sock") }).call("GET /health").then(() => true, () => false);

/** What app.rs does. */
function openApp(dir) {
  const guri = Bun.spawn([process.execPath, join(ROOT, "src", "main.js"), "desktop", "--gateway", "--dir", dir], { stdin: "pipe", stdout: "pipe", stderr: "ignore", env: { ...process.env, GURI_WINDOW: "1", GURI_LISTEN: `127.0.0.1:${newPort()}` } });
  let said = "";
  void (async () => { for await (const chunk of guri.stdout) said += new TextDecoder().decode(chunk); })();
  return {
    sees: (text) => until(() => said.includes(text), () => `${text} in:\n${said.slice(-2_000)}`, 40_000),
    hear(line) {
      guri.stdin.write(`${JSON.stringify(line)}\n`);
      guri.stdin.flush();
    },
    close: () => { guri.stdin.end(); return guri.exited; },
  };
}

test("the app opens a gateway where there is none, with the door of its first person, and closes it", async () => {
  const dir = newFolder();
  turnOffMachine(dir);
  const app = openApp(dir);
  await app.sees("You are the first one here");
  app.hear({ typed: "name", text: "emilia", before: 6, n: 1 });
  app.hear({ typed: "password", text: "a new password", before: 14, n: 1 });
  app.hear({ act: ["login"] });
  await app.sees("What are we working on?");
  expect(await isOpen(dir)).toBe(true);
  await app.close();
  await until(async () => !await isOpen(dir), "the gateway closes", 20_000);
});

test("the app uses the gateway that is open, and leaves it open", async () => {
  const guri = createGateway(createData());
  const app = openApp(guri.dir);
  await app.sees("Log in to");
  await app.close();
  expect(await isOpen(guri.dir)).toBe(true);
  guri.close();
});

test("the app opens the one of here for who has it and was in a server the last time, and not for who only has a server", async () => {
  const dir = newFolder();
  turnOffMachine(dir);
  const address = `http://127.0.0.1:${newPort()}`;
  const keep = (list) => writeFileSync(join(dir, "workspaces.json"), JSON.stringify({ list, front: { desktop: address } }));
  keep([{ name: "Office", address }]);
  const app = openApp(dir);
  await app.sees("Office does not answer");
  expect(await isOpen(dir)).toBe(false);
  await app.close();
  keep([{ name: "Office", address }, { name: "Home", address: join(dir, "guri.sock") }]);
  const again = openApp(dir);
  await again.sees("Office does not answer");
  expect(await isOpen(dir)).toBe(true);
  await again.close();
});
