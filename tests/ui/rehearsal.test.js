/** A draft of the page is drawn before guri uses it, and one whose messages cannot be read is never used. */
import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import { copyFileSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newFolder } from "../folders.js";
import { LEAST_OF_WUI, ROOT, createGateway } from "../setup.js";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"; // as browser.js
setDefaultTimeout(180_000);
const guri = createGateway();
afterAll(() => guri.close());
const bin = newFolder();
symlinkSync(CHROME, join(bin, "google-chrome-stable"));

/** A draft of wui with only the files that it changes. */
function pageWith(file, change) {
  const folder = join(newFolder(), "wui");
  mkdirSync(folder);
  for (const one of LEAST_OF_WUI) copyFileSync(join(ROOT, "plugins", "wui", one), join(folder, one));
  if (file) writeFileSync(join(folder, file), change(readFileSync(join(ROOT, "plugins", "wui", file), "utf8")));
  return folder;
}
const css = (rule) => pageWith("thread.css", (before) => `${before}\n${rule}`);

async function check(folder) {
  const { stdout, stderr, exited } = Bun.spawn([process.execPath, join(ROOT, "src", "main.js"), "check", folder, "--run", "--dir", guri.dir], { stdout: "pipe", stderr: "pipe", env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
  const [out, error, code] = await Promise.all([new Response(stdout).text(), new Response(stderr).text(), exited]);
  return { out, error, code };
}

const silent = check(pageWith("page.html", () => "<p>nothing asks who you are</p>")); // it takes its whole minute, so it goes on while the others do

test("one that paints the conversation white is not used, because by night nobody could read it", async () => {
  expect(await check(css("#conversation { background: #ffffff; }"))).toMatchObject({ code: 1, error: expect.stringContaining("cannot be read by night") });
});

test("neither is one that is dark by day, or whose text is not seen", async () => {
  for (const rule of ["#conversation { background: #101418; }", ".message .text { color: transparent; }", ".message .text { display: none; }"]) {
    expect(await check(css(rule)), rule).toMatchObject({ code: 1, error: expect.stringContaining("cannot be read by day") });
  }
});

test("one that fails when it draws a message says in which file and line", async () => {
  const { code, error } = await check(pageWith("markdown.js", (before) => before.replace(/^export function messageNodes.*$/m, '$&\n  throw new Error("no message today");')));
  expect(code).toBe(1);
  expect(error).toMatch(/guri: the page fails: .*no message today[^]*markdown\.js:\d+/);
});

test("one with a script inside of the page is not used, because a browser does not run it", async () => {
  const { code, error } = await check(pageWith("page.html", (before) => before.replace("</body>", "<script>globalThis.mine = true;</script></body>")));
  expect(code).toBe(1);
  expect(error).toMatch(/guri: the page fails: .*inline script/);
});

test("the one of guri passes, whole and with only one file changed", async () => {
  for (const folder of [join(ROOT, "plugins", "wui"), css(".message .text { font-size: 19px; }")]) expect(await check(folder)).toEqual({ code: 0, error: "", out: "This code works.\n" });
});

test("one that never shows the messages is not used when its minute ends", async () => {
  expect(await silent).toMatchObject({ code: 1, error: expect.stringContaining("did not ask who the person is in 60 s. If this computer is busy, try again") });
});
