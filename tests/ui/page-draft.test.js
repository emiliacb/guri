/** A draft of the page that has only the files that it changes. */
import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { contrast } from "../../src/palette.js";
import { createBrowser } from "../browser.js";
import { ROOT, client, createGateway, until } from "../setup.js";

const guri = createGateway();
const page = createBrowser(guri);

setDefaultTimeout(60_000);
afterAll(() => page.close());

test("a draft of the page with one file changes only that, and the messages are read by day and by night", async () => {
  const mine = join(guri.dir, "drafts", "wui");
  mkdirSync(mine, { recursive: true });
  for (const file of ["plugin.json", "wui.js"]) copyFileSync(join(ROOT, "plugins", "wui", file), join(mine, file));
  writeFileSync(join(mine, "thread.css"), `${readFileSync(join(ROOT, "plugins", "wui", "thread.css"), "utf8")}\n.message .text { font-size: 19px; }`);
  guri.create("sales", "emilia");
  await page.open();
  await page.login();
  await page.write("#sales");
  await page.opens("sales");
  await page.write("it can be read");
  await page.has(".message .text", "it can be read");
  await page.value("globalThis.isBefore = true");
  const emilia = await client(guri).login("emilia");
  const { sections: [{ groups }] } = await emilia.ask("GET /settings?section=plugins");
  await emilia.ask("PUT /drafts/wui", { version: groups.flatMap(({ options }) => options).find(({ name }) => name === "draft.wui").change.input.version });
  await until(() => page.value("!globalThis.isBefore"), "the page opens again", 20_000);
  await until(() => page.value('document.querySelector(".message .text")?.textContent.includes("it can be read")'), "the message is there", 20_000);
  expect(await page.value('getComputedStyle(document.querySelector(".message .text")).fontSize')).toBe("19px");
  for (const theme of ["light", "dark"]) {
    await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
    const [text, fill] = await page.value(`(() => {
      const [one, body] = [document.querySelector(".message .text"), document.querySelector("#conversation")];
      return [getComputedStyle(one).color, getComputedStyle(body).backgroundColor].map((color) => "#" + color.match(/\\d+/g).slice(0, 3).map((part) => Number(part).toString(16).padStart(2, "0")).join(""));
    })()`);
    expect(contrast(text, fill), theme).toBeGreaterThan(4.5);
  }
  expect(page.errors).toEqual([]);
});
