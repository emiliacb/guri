/** A gateway whose port another program has. */
import { afterAll, expect, spyOn, test } from "bun:test";
import { join } from "node:path";
import { connect } from "../../src/client.js";
import { serve } from "../../src/server.js";
import { close, createGuri, newPort, until } from "../setup.js";

const port = newPort();
const guri = createGuri();
guri.saveConfig(guri.config = { ...guri.config, server: { listen: `127.0.0.1:${port}` } });
const other = Bun.serve({ hostname: "127.0.0.1", port, fetch: () => new Response("another program") });
const said = [];
const spies = ["log", "error"].map((way) => spyOn(console, way).mockImplementation((line) => said.push(line)));
let stop;
afterAll(() => {
  for (const spy of spies) spy.mockRestore();
  stop?.();
  close(guri);
});
const onFile = () => connect({ unix: join(guri.dir, "guri.sock") }).call("GET /health");
const answered = () => fetch(`http://127.0.0.1:${port}/health`).then((response) => response.text(), () => "");

test("with its port taken it answers on its file, and on the port once that is left", async () => {
  stop = serve(guri);
  await onFile();
  await Bun.sleep(2_200); // more than one try
  expect(await answered()).toBe("another program");
  other.stop(true);
  await until(async () => (await answered()).startsWith("{"), "it listens", 3_000);
  expect(guri.url).toBe(`http://127.0.0.1:${port}`);
  expect(said).toEqual([expect.stringContaining("does not listen on"), `The gateway listens on 127.0.0.1:${port} now.`]);
  stop();
  stop = undefined;
  await expect(onFile()).rejects.toThrow("not running");
});

test("one that was closed while it waited does not take the port afterwards", async () => {
  const again = Bun.serve({ hostname: "127.0.0.1", port, fetch: () => new Response("another program") });
  stop = serve(guri);
  stop();
  stop = undefined;
  await expect(onFile()).rejects.toThrow("not running");
  again.stop(true);
  await Bun.sleep(1_500);
  expect(await answered()).toBe("");
});
