/**
 * Draws a message with the page or the terminal of a plugin, where nobody sees it, and looks if a person could read it. Nothing here knows
 * how a screen is made: it logs in, moves to the conversation when the gateway says it, and shows the words, or it does not.
 */
import { existsSync } from "node:fs";
import { SELF } from "./programs.js";

const WORDS = "Can you read this";
const TEXT = `${WORDS}?\n\n- **one** and \`two\`\n\n\`\`\`js\nconst three = 3;\n\`\`\``; // what is not only words goes through more of the code
const DRAW_MS = 15_000;
const SETTLE_MS = 500; // for what changes its color little by little
const START_MS = 30_000; // of a browser, in a slow computer
const LEAST = 4.5; // the contrast that a text needs to be read, by WCAG
const BROWSERS = ["google-chrome-stable", "google-chrome", "chromium-browser", "chromium", "brave-browser", "microsoft-edge"];
const ON_MAC = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
export const NOT_LOOKED = "How it looks was not checked, because this computer has no browser.";

/** The browser of this computer, as Bun.WebView takes it. With its path it is another one, and never the one that the person has open. */
export function browserHere() {
  const path = BROWSERS.map((name) => Bun.which(name)).find(Boolean) ?? [ON_MAC].find(existsSync);
  if (path) return { type: "chrome", path };
  return process.platform === "darwin" ? "webkit" : undefined;
}

async function until(check, problem) {
  for (const end = Date.now() + DRAW_MS; ; await Bun.sleep(100)) {
    const found = await check();
    if (found) return found;
    if (Date.now() > end) throw new Error(problem());
  }
}

/** Leaves a message of each one in a conversation of the owner with `person`, and moves there the screens that they open. */
function converse(guri, person) {
  const channel = guri.enter(`@${guri.owner()}`, person);
  for (const author of [person, guri.owner()]) guri.dispatch({ channel, author, person: author, content: { text: TEXT } });
  const isThere = () => guri.screens(person).some(({ looking }) => looking === channel);
  return () => {
    if (isThere()) return true;
    for (const screen of guri.screens(person, null)) screen.join(channel);
  };
}

/** Where the words are in a page, the ones of each message. */
const PLACES = `(() => {
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const found = [];
  while (texts.nextNode()) if (texts.currentNode.data.includes(${JSON.stringify(WORDS)})) {
    const range = document.createRange();
    range.selectNodeContents(texts.currentNode);
    const { x, y, width, height } = range.getBoundingClientRect();
    found.push([x, y, width, height].map(Math.round));
  }
  return found;
})()`;

/** How much the lightest and the darkest point of each place of a picture differ: 1 is that nothing is seen there, whatever the reason. */
const contrasts = (picture, places) => `(async () => {
  const image = await createImageBitmap(await (await fetch("data:image/png;base64,${picture}")).blob());
  const canvas = new OffscreenCanvas(image.width, image.height).getContext("2d");
  canvas.drawImage(image, 0, 0);
  const scale = image.width / innerWidth;
  const light = (part) => part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  return ${JSON.stringify(places)}.map((place) => {
    const [x, y, width, height] = place.map((side) => side * scale);
    if (width < 1 || height < 1) return 1;
    const { data } = canvas.getImageData(x, y, width, height);
    const lights = [];
    for (let i = 0; i < data.length; i += 4) lights.push(0.2126 * light(data[i] / 255) + 0.7152 * light(data[i + 1] / 255) + 0.0722 * light(data[i + 2] / 255));
    return (Math.max(...lights) + 0.05) / (Math.min(...lights) + 0.05);
  });
})()`;

/** @returns {Promise<string>} why it was not looked at, or nothing. It throws if a person could not read it */
export async function drawPage(guri, person) {
  const backend = browserHere();
  if (!backend) return NOT_LOOKED;
  const said = [];
  const view = new Bun.WebView({ width: 1200, height: 800, backend, console: (type, ...parts) => { if (type === "error") said.push(parts.map((one) => one?.description ?? one).join(" ")); } });
  const why = (problem) => [problem, ...said].join("\n");
  try {
    if (!await Promise.race([view.navigate("about:blank").then(() => true, () => false), Bun.sleep(START_MS)])) return NOT_LOOKED;
    if (backend !== "webkit") {
      view.addEventListener("Runtime.exceptionThrown", ({ data: { exceptionDetails: { exception, text } } }) => { said.push(exception?.description ?? text); });
      await view.cdp("Runtime.enable");
    }
    await view.navigate(guri.url);
    await until(() => view.evaluate('document.activeElement?.matches("input")'), () => why("the page does not ask who the person is"));
    for (const text of [person, person]) { // the password is the name
      await view.type(text);
      await view.press("Enter");
    }
    await until(converse(guri, person), () => why("nobody can log in with the page and open a conversation"));
    await until(async () => (await view.evaluate(PLACES)).length >= 2, () => why("the page does not show the messages of a conversation"));
    const looks = [];
    for (const [mode, when] of backend === "webkit" ? [[undefined, ""]] : [["light", " by day"], ["dark", " by night"]]) { // only Chrome can be asked for both
      if (mode) await view.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: mode }] });
      await Bun.sleep(SETTLE_MS);
      looks.push({ when, places: await view.evaluate(PLACES), picture: Buffer.from(await (await view.screenshot()).arrayBuffer()).toString("base64") });
    }
    if (said.length) throw new Error(why("the page fails when it draws a conversation"));
    await view.navigate("about:blank"); // the policy of the page would not let it read its own picture
    for (const { when, places, picture } of looks) {
      const least = Math.min(...await view.evaluate(contrasts(picture, places)));
      if (least < LEAST) throw new Error(`the text of a message cannot be read${when}: its contrast with what is behind it is ${least.toFixed(2)}, and it needs ${LEAST}`);
    }
  } finally { view.close(); }
}

/** It throws if the terminal of a plugin does not show a message. */
export async function drawTerminal(guri, person, name) {
  const { token } = await guri.call("POST /sessions", { name: person, password: person }, { address: "this computer" });
  const decoder = new TextDecoder();
  let shown = "";
  const screen = Bun.spawn([...SELF, "run-screen", name, "--dir", guri.dir], {
    env: { ...process.env, TERM: "xterm-256color", GURI_TOKEN: token },
    terminal: { cols: 160, rows: 50, data(_, part) { shown += decoder.decode(part, { stream: true }); } },
  });
  const text = () => shown.replace(/\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07]*\x07/g, "");
  const moved = converse(guri, person);
  try {
    await until(() => moved() && text().includes(WORDS), () => `guri ${name} does not show the messages of a conversation${screen.exitCode === null ? "" : ", because it ended"}\n${text().trim().slice(-2_000)}`);
  } finally { screen.kill("SIGKILL"); }
}
