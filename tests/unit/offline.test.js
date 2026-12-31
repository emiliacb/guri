/** The words for what cannot be reached: the network of this computer, or the gateway. */
import { afterEach, expect, test } from "bun:test";
import { connect, isOffline, linkText, problemAt } from "../../src/client.js";

const network = (onLine) => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => onLine });
afterEach(() => { delete navigator.onLine; });
const failure = (url) => connect({ url }).call("GET /health").then(() => undefined, (error) => error);

test("without a network it is the internet, but for the gateway of this computer", async () => {
  network(false);
  expect(["https://guri.example.com", "http://127.0.0.1:4821", "http://localhost:4821", "/data/guri.sock"].map(isOffline)).toEqual([true, false, false, false]);
  expect(problemAt("Office", await failure("https://nobody.invalid"))).toBe("You have no internet connection");
  expect(problemAt("This computer", await failure("http://127.0.0.1:1"))).toBe("guri on this computer does not answer");
  expect(linkText({ link: "again", isOffline: () => true }, "Office")).toBe("You have no internet connection");
});

test("with one, or when nobody knows, it is the gateway, also behind a proxy that has none", async () => {
  using proxy = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("<h1>Bad gateway</h1>", { status: 502 }) });
  for (const known of [true, undefined]) {
    network(known);
    expect(problemAt("Office", await failure("https://nobody.invalid"))).toBe("Office does not answer");
    expect(problemAt("Office", await failure(proxy.url.origin))).toBe("Office does not answer");
  }
  expect(["", "again", "lost"].map((link) => linkText({ link, isOffline: () => false }, "Office"))).toEqual(["", "Connecting again…", "Office does not answer"]);
});

test("an error that guri answers is said as it is, also in a screen that waits for it", async () => {
  let given = { error: "something broke here" };
  using gateway = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => Response.json(given, { status: 500 }) });
  const broke = await failure(gateway.url.origin);
  expect([broke.away, problemAt("Office", broke), problemAt("Office", Object.assign(broke, { away: true }))]).toEqual([false, "something broke here", "something broke here"]);
  given = { code: 502, message: "Application failed to respond" }; // of the platform, and not of guri
  expect(problemAt("Office", await failure(gateway.url.origin))).toBe("Office does not answer");
});
