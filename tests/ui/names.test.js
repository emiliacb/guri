/** A place is seen with the name that somebody wrote, and with other capitals it is the same one: in the page, on a phone, in the window and in the terminal. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { findProgram } from "../../plugins/desktop/window.js";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const guri = createGateway();
const { cdp, click, close, errors, has, login, open, still, value, write } = createBrowser(guri);
const terminal = createTerminal(guri);
const draws = process.env.SHOTS && findProgram(); // the window without a screen
const desktop = createDesktop(guri, undefined, draws ? ["1300", "700"] : undefined);
const NAME = "Sales & Co. v1.2";
const INSIDE = "Tom's plan ✈️";
const PAGE = "iPhone, Q&A";

setDefaultTimeout(60_000);
const title = () => value("document.title");
const isAt = (text) => until(async () => (await title()).includes(text), () => `the page is at ${text}`);
async function shots(name) {
  for (const theme of process.env.SHOTS ? ["dark", "light"] : []) {
    await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
    await still();
    await Bun.write(`${process.env.SHOTS}/names-${name}-${theme}.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64"));
  }
}

beforeAll(async () => {
  guri.create("sales", "emilia");
  await open();
  await login();
}, 60_000);
afterAll(() => {
  terminal.screen?.kill();
  desktop.stop?.();
  return close();
});

test("in the page a channel and a page are made with any name, and its address opens it again", async () => {
  await write(`#'${NAME}'`);
  await isAt(NAME);
  await write(`#'${NAME.toUpperCase()}'/"${INSIDE}"`);
  await isAt(INSIDE);
  expect(guri.channels()).toContain(`${NAME}/${INSIDE}`);
  await cdp("Page.reload");
  await isAt(INSIDE);
  const { join } = await guri.call("POST /wiki/pages", { name: PAGE, text: `Ask [[${PAGE.toUpperCase()}]]` }, { person: "emilia" });
  await shots("page");
  await write(`#wiki/'${PAGE.toLowerCase()}'`);
  await isAt(PAGE);
  expect(guri.channelPath(join)).toBe(`wiki/${PAGE}`);
  await shots("wiki");
  expect(errors).toEqual([]);
});

test("on a phone it is seen the same", async () => {
  await click("#left .row .open", NAME);
  await isAt(NAME);
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await still();
  await has("#header", NAME);
  await shots("phone");
});

test("in the window too", async () => {
  await desktop.open();
  await desktop.login();
  await desktop.press(`#${NAME}`);
  await desktop.sees(INSIDE);
  for (const theme of draws ? ["dark", "light"] : []) {
    await desktop.ask({ do: theme });
    await Bun.sleep(500); // what it opens comes little by little
    await desktop.ask({ picture: `${process.env.SHOTS}/names-window-${theme}.png` });
  }
});

test("in the terminal too, and what is wrong with a name is said there", async () => {
  await terminal.open();
  await terminal.press(`#'${NAME.toLowerCase()}'\r`);
  await terminal.sees(`#${NAME}`);
  expect(guri.channels().filter((path) => path.toLowerCase() === NAME.toLowerCase())).toEqual([NAME]);
  if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/names-terminal.txt`, terminal.shown());
  await terminal.press("#sаles\r");
  await terminal.sees("cannot mix");
});
