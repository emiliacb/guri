/**
 * Draws a message with the page of a plugin, where nobody sees it, and looks if a person could read it. Nothing here knows how the page is
 * made: it logs in, moves to the conversation when the gateway says it, and shows the words, or it does not.
 */
import { existsSync } from "node:fs";
import { BOT } from "./guri.js";

const WORDS = "Can you read this";
const TEXT = `${WORDS}?\n\n- **one** and \`two\`\n\n\`\`\`js\nconst three = 3;\n\`\`\``; // what is not only words goes through more of the code
const START_MS = 20_000; // of a browser
const MOST_MS = 60_000; // of the whole check, which has a process of its own
const SETTLE_MS = 500; // for what changes its color little by little
const LEAST = 3; // the lowest contrast of a text for WCAG. A picture gives less than what the colors have, so one with a real 4.5 passes
const BROWSERS = ["google-chrome-stable", "google-chrome", "chromium-browser", "chromium", "brave-browser", "microsoft-edge"];
const ON_MAC = ["Google Chrome", "Chromium", "Microsoft Edge", "Brave Browser"].map((name) => `/Applications/${name}.app/Contents/MacOS/${name}`);

const browserHere = () => BROWSERS.map((name) => Bun.which(name, { PATH: process.env.PATH })).find(Boolean) ?? (process.platform === "darwin" ? ON_MAC.find(existsSync) : undefined);

/** What the owner reads before their yes of how a plugin looks. @param {{ path: string, browser?: string }[]} paths */
export function looksOf(paths) {
  if (!paths.some(({ path }) => path.endsWith("/ui/open"))) return "";
  if (!paths.some(({ browser }) => browser)) return "How it looks was not checked.";
  return browserHere() ? "guri first draws a message with it, and uses it only if it can be read by day and by night." : "How it looks was not checked, because this computer has no browser.";
}

/** Leaves a message of a person and one of an agent, which can look different, in a conversation with the owner, and moves there the screens of `person`. Nobody wakes. */
function converse(guri, person) {
  const channel = guri.enter(`@${guri.owner()}`, person);
  const agent = guri.agents().find(({ model }) => model)?.name ?? BOT;
  for (const who of [{ author: person, person }, { author: agent }]) guri.dispatch({ channel, ...who, content: { text: TEXT } });
  return () => {
    if (guri.screens(person).some(({ looking }) => looking === channel)) return true;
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
  const image = await createImageBitmap(new Blob([Uint8Array.from(atob("${picture}"), (one) => one.charCodeAt(0))], { type: "image/png" })); // the policy of the page lets no fetch do it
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

/** @returns {Promise<string>} what was not checked, or nothing. It throws if a person could not read it */
export async function drawPage(guri, person, password) {
  const path = browserHere();
  if (!path) return looksOf([...guri.paths.values()].filter(({ browser }) => browser));
  const said = [];
  const failed = "How it looks was not checked, because the browser of this computer did not open.";
  let view;
  try { view = new Bun.WebView({ width: 1200, height: 800, backend: { type: "chrome", path }, console: (type, ...parts) => { if (type === "error") said.push(parts.map((one) => one?.description ?? one).join(" ")); } }); } catch { return failed; } // with its path it is never the one that the person has open
  // The page goes on after an error in a part of it, and tells it here.
  guri.core["POST /errors"] = { by: "guest", params: ["where", "message", "stack?"], run({ where, message, stack = "" }) { said.push(`${where}: ${stack.includes(message) ? stack : `${message}\n${stack}`}`); } };
  guri.readPaths();
  const fine = () => { if (said.length) throw new Error(`the page fails: ${said.join("\n")}`); };
  const until = async (check, problem) => {
    while (!await check()) {
      fine();
      if (performance.now() > MOST_MS) throw new Error(`${problem} in ${MOST_MS / 1000} s. If this computer is busy, try again`);
      await Bun.sleep(100);
    }
  };
  try {
    if (!await Promise.race([view.navigate("about:blank").then(() => true, () => false), Bun.sleep(START_MS)])) return failed;
    view.addEventListener("Runtime.exceptionThrown", ({ data: { exceptionDetails: { exception, text } } }) => { said.push(exception?.description ?? text); });
    await view.cdp("Runtime.enable");
    view.addEventListener("Log.entryAdded", ({ data: { entry } }) => { if (entry.source === "security" && entry.level === "error") said.push(entry.text); }); // what the policy of the page stops
    await view.cdp("Log.enable");
    await view.navigate(guri.url);
    await until(() => view.evaluate('document.activeElement?.matches("input")'), "the page did not ask who the person is");
    for (const text of [person, password]) {
      await view.type(text);
      await view.press("Enter");
    }
    await until(converse(guri, person), "nobody could log in with the page and open a conversation");
    await until(async () => (await view.evaluate(PLACES)).length >= 2, "the page did not show the messages of a conversation");
    for (const [mode, when] of [["light", "day"], ["dark", "night"]]) {
      await view.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: mode }] });
      if (!await view.evaluate(`matchMedia("(prefers-color-scheme: ${mode})").matches`)) return `By ${when} it was not checked.`;
      await Bun.sleep(SETTLE_MS);
      fine();
      const picture = Buffer.from(await (await view.screenshot()).arrayBuffer()).toString("base64");
      const least = Math.min(...await view.evaluate(contrasts(picture, await view.evaluate(PLACES))));
      if (least < LEAST) throw new Error(`the text of a message cannot be read by ${when}: its contrast with what is behind it is ${least.toFixed(2)}, and it needs ${LEAST}`);
    }
    return "";
  } finally { view.close(); }
}
