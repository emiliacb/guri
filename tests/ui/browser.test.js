import { afterAll, beforeAll, expect, test } from "bun:test";
import { MAIN, PORT, URL, createBrowser } from "../browser.js";
import { MARKDOWN, WORDS } from "../markdown.js";
import { PASSWORD, addRoutine, addViews, createGateway, provider, until, views } from "../setup.js";

const guri = createGateway();
const { boxOf, cdp, click, clickOn, close, errors, has, isHome, login, mouse, open, opens, place, press, rows, settled, shows, still, unfold, value, write } = createBrowser(guri);

/** Presses an arrow until it gets there. */
const reaches = (key, isThere) => until(async () => await isThere() || (await press(key), false), () => `${key} gets to ${isThere}`);

beforeAll(async () => {
  for (const path of ["sales", "terminal/trip", "terminal/trip/hotel"]) guri.create(path, "emilia");
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  guri.config.defaults.bots = ["guri", "helper"];
  guri.saveConfig(guri.config);
  await open();
}, 30_000);

afterAll(close);

test("it only answers to its own page", async () => {
  const status = async (path, headers) => (await fetch(URL + path, { headers })).status;
  expect(await status("/", { host: `evil.com:${PORT}` })).toBe(403);
  expect(await status("/health", { origin: "http://evil.com" })).toBe(403);
  expect(await status("/health", { origin: URL })).toBe(200);
  for (const path of ["/guri.js", "/src/guri.js", "/.env", "/plugins/../.env", "/%2e%2e/.env"]) expect(await status(path)).toBe(404);
});

test("it asks for the password", async () => {
  await login();
  expect([await place(), await value('document.querySelector("#field").placeholder')]).toEqual(["Choose a place", "Message…"]);
  await write("#terminal");
  await until(async () => (await place()).includes("#terminal"), "#terminal is open");
});

test("it shows what people write as text, and the answers", async () => {
  provider.answers = ["the answer"];
  await write("@guri <b>a question</b><script>window.broken = true</script>");
  await until(() => value('document.querySelector("#thread").innerText.includes("the answer")'), "the answer");
  expect(await value('document.querySelector("#thread").innerText')).toContain("<b>a question</b>");
  expect(await value("window.broken")).toBeUndefined();
});

test("the arrows open what a row has inside, and close it", async () => {
  await shows("left", "sales,terminal,·trip");
  await press("ArrowLeft");
  await shows("left", "sales,>terminal,·trip");
  await press("ArrowRight");
  await shows("left", "sales,terminal,>·trip");
  await press("ArrowRight");
  await shows("left", "sales,terminal,>·trip,··hotel");
  await press("ArrowRight");
  await shows("left", "sales,terminal,·trip,>··hotel");
  await press("ArrowLeft");
  await press("ArrowLeft");
  await shows("left", "sales,terminal,>·trip");
  await press("ArrowLeft");
  await press("ArrowLeft");
  await shows("left", "sales,>terminal");
  await press("ArrowRight");
  await press("Escape");
  await press("ArrowRight");
  await press("ArrowDown"); // the title of the part is before them
  await until(() => value('document.querySelector("#right .agent.chosen")?.innerText === "All"'), "the agents at the right");
  await press("Escape");
  await cdp("Input.insertText", { text: "x" });
  expect(await value('[document.activeElement.id, document.activeElement.value].join()')).toBe("field,x");
  await press("Backspace");
});

test("a click on the conversation closes the words until the text changes", async () => {
  const words = (is) => until(() => value(`Boolean(document.querySelector("#words .option")) === ${is}`), `words: ${is}`);
  await cdp("Input.insertText", { text: "#" });
  await words(true);
  for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, { x: 600, y: 300 });
  await words(false);
  await cdp("Input.insertText", { text: "s" });
  await words(true);
  await press("Backspace");
  await press("Backspace");
  await words(false);
});

test("the private conversations are under the channels, and Space opens one and stays, without the arrows opening others", async () => {
  await press("ArrowLeft");
  for (let i = 0; i < 3; i++) await press("ArrowDown"); // one is the title
  await shows("direct", ">ana,guri,helper");
  expect(await value('[...document.querySelectorAll("#left :is(.titled, .row)")].map((one) => one.querySelector(".name").textContent).join()')).toBe("Channels,sales,terminal,trip,Direct messages,ana,guri,helper");
  for (let i = 0; i < 4; i++) await press("ArrowUp");
  await shows("left", ">sales,terminal,·trip");
  await press(" ", " ");
  await opens("#sales");
  await press("ArrowDown");
  await Bun.sleep(100);
  await opens("#sales");
  await press(" ", " ");
  await opens("#terminal");
  await shows("left", "sales,>terminal,·trip");
  await press("Escape");
});

test("the way to the conversation on the screen is open, and a click on the arrow closes it", async () => {
  await write("#terminal/trip/hotel");
  await opens("hotel");
  await shows("left", "sales,terminal,·trip,··hotel");
  expect(await value('document.querySelector("#left .current").innerText.trim()')).toBe("hotel");
  await clickOn("#left .channel [aria-expanded]", "");
  await shows("left", "sales,terminal");
  expect(await value('document.querySelector("#left .current").innerText.trim()')).toBe("terminal");
  await clickOn("#left .channel .open", "terminal");
  await opens("#terminal");
  await shows("left", "sales,terminal,·trip");
});

test("two Backspaces with nothing written leave the channel, and holding it down does not", async () => {
  await cdp("Input.insertText", { text: "abc" });
  await value("{ const { now } = Date; let at = now(); Date.now = () => at; window.passes = (ms) => { at += ms; }; window.goesOn = () => { Date.now = now; }; }");
  for (let i = 0; i < 9; i++) { // as often as a key that is held down, however long each one takes here
    await value("passes(30)");
    await press("Backspace");
  }
  await value("goesOn()");
  expect(await place()).toContain("#terminal");
  for (let i = 0; i < 2; i++) { await Bun.sleep(150); await press("Backspace"); }
  await until(isHome, "no channel is open");
  await until(async () => (await rows("left")).startsWith("sales,terminal"), "the channels");
  if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/empty.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64"));
  await write("#terminal");
  await shows("left", "sales,terminal,·trip");
  if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/open.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64"));
});

test("a channel is dragged to another place, without a status that is not seen there", async () => {
  guri.editStatus("doing", {});
  guri.editChannel(guri.channelId("terminal"), { status: "doing" });
  await shows("left", "sales,terminal,·trip");
  await press("ArrowLeft");
  await press("d", "d");
  expect(await value('document.querySelector("#field").value')).toBe("d");
  await press("Backspace");
  const start = await boxOf("sales");
  await mouse("mousePressed", start);
  await mouse("mouseMoved", { ...start, y: start.y + 8 });
  await Bun.sleep(400); // Favorites comes over them
  const end = await boxOf("trip");
  await mouse("mouseMoved", { ...start, y: end.y + 10 });
  await mouse("mouseReleased", { ...start, y: end.y + 10 });
  await shows("left", "terminal,·trip,sales");
  expect(guri.channelRows().filter(({ status }) => status).map(({ path }) => path)).toEqual(["terminal"]);
});

test("the work of a bot moves nothing in the sidebars", async () => {
  const before = [await rows("left"), await rows("direct")];
  let answer;
  provider.answers = [[["bash", { command: "true" }]], new Promise((done) => { answer = done; })];
  await write("@guri slow");
  await until(() => value('Boolean(document.querySelector("#thread .work"))'), "it works");
  expect([await rows("left"), await rows("direct")]).toEqual(before);
  answer("slow answer");
  await until(() => value('document.querySelector("#thread").innerText.includes("slow answer")'), "the answer");
  await write("#sales");
  await opens("#sales");
  await shows("left", "terminal,sales");
});

test("only a button whose sign does not say it has a hint, which goes on while somebody writes", async () => {
  const hint = () => value('document.querySelector(".tooltip[data-open]")?.textContent');
  const over = async (name) => mouse("mouseMoved", await value(`(() => { const { x, y, width, height } = document.querySelector('[aria-label="${name}"]').getBoundingClientRect(); return { x: x + width / 2, y: y + height / 2 }; })()`), "none");
  await value('{ const field = document.querySelector("#field"); field.focus(); }');
  await cdp("Input.insertText", { text: "words" });
  await value('document.querySelector("#field").setSelectionRange(0, 5)'); // the formats have only a sign
  await until(() => value('Boolean(document.querySelector(\'.selected-bar [aria-label="Bold"]\'))'), "the formats");
  await over("Bold");
  await until(async () => (await hint())?.startsWith("Bold"), "the hint of the first one");
  guri.send("hello", { channel: guri.enter("terminal", "emilia"), author: "emilia" });
  await Bun.sleep(150);
  expect(await hint()).toStartWith("Bold");
  await over("Italic");
  await until(async () => (await hint())?.startsWith("Italic"), "the hint of the next one");
  await mouse("mouseMoved", { x: 650, y: 300 }, "none");
  await until(async () => !await hint(), "no hint");
  await value('{ const field = document.querySelector("#field"); field.value = ""; field.dispatchEvent(new Event("input", { bubbles: true })); }');
  for (const sign of ["Add", "What to do with it"]) { // the + and the three dots say it
    await over(sign);
    await Bun.sleep(700); // longer than the hint waits
    expect(await hint()).toBeFalsy();
  }
});

test("a bot that needs an account asks for it in a pop-up, and the message goes after", async () => {
  const popup = (what) => value(`document.querySelector("ui-dialog ${what}")?.textContent`);
  const clickOn = (label) => value(`[...document.querySelectorAll("ui-dialog button")].find((one) => one.textContent === "${label}").click()`);
  await write("@helper do it");
  await until(async () => (await popup("ui-dialog-title"))?.includes("Connect your Mine account"), "the pop-up");
  expect(await popup("code")).toBe("get a token");
  await until(() => value('document.activeElement.type === "password"'), "the keys are in its field");
  await cdp("Browser.grantPermissions", { origin: URL, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });
  await clickOn("Copy");
  await until(() => value('navigator.clipboard.readText().then((text) => text === "get a token")'), "the command is copied");

  await write("hello");
  await until(async () => (await popup(".problem"))?.includes("not a token"), "what is wrong");
  provider.answers = ["with your account"];
  await cdp("Input.insertText", { text: " token- SEC\xa0R\u{200b}ET " });
  expect(await value('document.querySelector("ui-dialog input").value')).toBe("token-SECRET");
  await press("Enter", "\r");
  await until(() => value('document.querySelector("#thread").innerText.includes("with your account")'), "the answer");
  expect(provider.requests.at(-1).account).toBe("token-SECRET");
  await until(() => value('!document.querySelector("ui-dialog")'), "the pop-up is closed");
  await value('dispatchEvent(new Event("pagehide"))');
  expect(await value("JSON.stringify(sessionStorage) + document.body.innerHTML")).not.toContain("SECRET");
});

test("the pop-up gives the message back when it is cancelled", async () => {
  await guri.connect("emilia", "mine", null);
  await settled(); // the page has to know
  await write("@helper wait");
  await until(() => value('Boolean(document.querySelector("ui-dialog"))'), "the pop-up");
  await press("Escape");
  await until(() => value('!document.querySelector("ui-dialog") && document.activeElement.id === "field"'), "it is closed");
  expect(await value('document.querySelector("#field").value')).toBe("@helper wait");
  await value('document.querySelector("#field").value = ""');
});

test("Up takes back the messages that wait, and Escape stops the bot", async () => {
  const thread = (text) => until(() => value(`document.querySelector("#conversation").innerText.includes("${text}")`), text);
  provider.answers = [new Promise(() => {}), "after it"];
  await write("@guri a long one");
  await thread("Thinking");
  await write("@guri another");
  await thread("@Guri another");
  await press("ArrowUp");
  await until(async () => await value('document.querySelector("#field").value') === "@guri another", "the text is back");
  expect(guri.find("m.content ->> '$.text' = '@guri another'")).toHaveLength(0);
  await write(" more");
  await thread("@Guri another more");
  await press("Escape");
  await thread("emilia stopped guri.");
  await thread("after it");
});

test("the private conversations have what is inside below them too", async () => {
  guri.channelId("guri/emilia/plan");
  guri.onChange();
  await write("@guri");
  await shows("direct", "ana,guri,·plan,helper");
  await press("ArrowLeft");
  await press("ArrowDown");
  await press(" ", " ");
  await opens("guri/plan");
  await shows("direct", "ana,guri,>·plan,helper");
  await press("Escape");
  await write("#sales");
  await opens("#sales");
  await shows("direct", "ana,guri,helper");
});

test("the views of the plugins are parts of the left sidebar, with the mouse and with the keys", async () => {
  const shot = async (name) => { if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/${name}.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64")); };
  const titles = () => value('[...document.querySelectorAll("#left .view-link")].map((one) => one.textContent).join()');
  await write("#sales");
  expect(await titles()).not.toContain("Notes");
  const { places } = guri.config.sidebars?.emilia ?? {};
  await guri.call("PATCH /sidebars", { part: "channels", side: "hidden" }, { person: "emilia" });
  await value("window.before = true");
  addViews(guri);
  await until(() => value('!window.before && document.readyState === "complete"'), "the page is loaded again, because there is another plugin", 30_000);
  await until(async () => (await titles()).endsWith("Notes,Empty,A title that does not fit in any sidebar"), "their titles");
  expect(views.asked).toEqual([]);

  await unfold("Notes");
  await shows("left", "▾ doing,milk <b>now</b>\x1b[2J,▾ errands,go to sales");
  expect(await value('document.querySelector("#left .name b")')).toBeNull();
  expect(views.asked).toEqual(["emilia"]);
  await shot("tab");
  await press("ArrowLeft");
  await reaches("ArrowDown", async () => (await rows("left")).includes(">milk"));
  await shot("notes");
  await click('#left .chosen .act[aria-label="What to do with it"]');
  await click(".menu .item", "Throw away");
  await until(() => value('document.querySelector("ui-dialog")?.innerText.includes("Is it")'), "the question");
  await shot("question");
  await still();
  await clickOn("ui-dialog .button", "Cancel");
  await until(() => value('!document.querySelector("ui-dialog")'), "no question");
  expect(views.done).toEqual([]);
  await press("ArrowLeft");
  await reaches("ArrowDown", async () => (await rows("left")).includes(">milk"));
  await press("x", "x");
  await until(() => value('document.querySelector("ui-dialog")?.innerText.includes("Is it")'), "the question");
  await still();
  await clickOn("ui-dialog .button", "Throw away");
  await until(() => views.done.join() === "emilia throw", "it is done");
  await clickOn("#left .channel .open", "milk");
  await until(() => views.done.join() === "emilia throw,emilia taste", "the first action");
  expect(await value("document.activeElement.id")).toBe("field");

  await press("ArrowLeft");
  await reaches("ArrowDown", async () => (await rows("left")).includes(">milk"));
  await press("ArrowRight");
  await shows("left", "▾ doing,>milk <b>now</b>\x1b[2J,·the brand,▾ errands,go to sales");
  await press("ArrowLeft");
  await shows("left", "▾ doing,>milk <b>now</b>\x1b[2J,▾ errands,go to sales");
  await press("Escape");
  await unfold("Empty");
  await has("#left .note", "Nothing here yet");
  await unfold("A title that does not fit");
  await has("#left .note.failed", "no notes");
  await shot("failed");
  await press("Escape");
  await guri.call("PUT /sidebars", places ? { places } : {}, { person: "emilia" });
  await until(async () => (await rows("left")).includes("terminal,sales"), "the channels");
}, 60_000);

test("the routines open in the center from their link, with an address, and are not with the channels", async () => {
  const seesEntries = (text) => until(async () => await value('[...document.querySelectorAll(".column .channel .name")].map((one) => one.textContent).join()') === text, text);
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1500, height: 760, deviceScaleFactor: 1, mobile: false }); // the column has room beside the text
  await addRoutine(guri);
  guri.create("routines/check-mail-1", "emilia");
  expect(await rows("left")).not.toContain("#routines");
  await clickOn(".view-link .open", "Routines");
  await seesEntries("check the mail,check-mail-1");
  expect(await value('[document.querySelector("#view").checkVisibility(), document.querySelector("#header .last").textContent, location.hash].join()')).toBe("false,Routines,#/routines");
  await press("Escape");
  expect(await value('document.querySelector("#view").checkVisibility() + location.hash')).toBe("true#/channels/sales");
  await value("history.back()");
  await seesEntries("check the mail,check-mail-1");
  await clickOn(".column .open", "check-mail-1");
  await opens("#routines/check-mail-1");
  expect(await value('document.querySelector("#view").checkVisibility() + location.hash')).toBe("true#/channels/routines/check-mail-1");
  await press("ArrowLeft"); // to the column, and then to the sidebar
  await press("ArrowLeft");
  await reaches("ArrowUp", () => value('Boolean(document.querySelector(".view-link.chosen")?.textContent.includes("Routines"))'));
  await press("Enter", "\r");
  await seesEntries("check the mail,check-mail-1");
  await reaches("ArrowUp", () => value('document.querySelector(".column .chosen")?.textContent.includes("check the mail")'));
  await press("Enter", "\r");
  await opens("#routines");
  guri.dispatch({ channel: guri.channelId("routines"), author: "emilia", content: { text: "@guri check the mail", asked: 1 } });
  await until(async () => await value('[...document.querySelectorAll(".message.person .who small")].map((one) => one.textContent).join()') === "for later,automatic", "what nobody wrote at that moment");
  await value("history.back()");
  await seesEntries("check the mail,check-mail-1");
  await reaches("ArrowUp", () => value('document.querySelector(".column .chosen")?.textContent.includes("check the mail")'));
  await press("s", "s");
  await until(() => value('document.querySelector("ui-dialog")?.innerText.includes("It will not be written again")'), "the question");
  await still();
  await clickOn("ui-dialog .button", "Stop");
  await seesEntries("check-mail-1");
  await press("Escape"); // out of the column, and then of the view
  await press("Escape");
  await cdp("Emulation.clearDeviceMetricsOverride");
});

test("the list of the names closes while a view covers the text", async () => {
  await press("@", "@");
  await until(() => value('Boolean(document.querySelector("#words .option"))'), "the names");
  await clickOn(".view-link .open", "Routines");
  await until(() => value('!document.querySelector("#words .option")'), "no names over the view");
  await press("Escape");
  await until(() => value('document.querySelector("#view").checkVisibility()'), "the conversation");
  await press("Backspace");
});

test("a narrow page hides the sidebars", async () => {
  const widths = () => value('["left", "right"].map((id) => document.getElementById(id).offsetWidth > 0).join()');
  expect(await widths()).toBe("true,true");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 700, height: 600, deviceScaleFactor: 1, mobile: false });
  await until(async () => await widths() === "false,false", "no sidebars");
  await press("ArrowLeft");
  await until(async () => await widths() === "true,false", "the left one");
});

test("it draws the Markdown of a message, with no HTML in it and without a wider page", async () => {
  const last = (what) => value(`((text) => ${what})([...document.querySelectorAll("#thread .text")].at(-1))`);
  const shot = async (name) => { if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/${name}.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64")); };
  provider.at = { terminal: [MARKDOWN] }; // the routine of before can still ask
  await press("Escape");
  await write("#terminal");
  await write("@guri draw");
  await until(() => last('text.innerText.includes("not closed")'), "the message");
  expect((await last("text.innerText")).replace(/\s+/g, " ")).toBe(WORDS);
  expect(await last('[...text.querySelectorAll("a")].map(({ href, target, rel }) => [href, target, rel].join(" ")).join()')).toBe("https://example.com/a_b _blank noreferrer,https://example.com/x_y _blank noreferrer");
  expect(await last('text.querySelectorAll("img, b, script").length')).toBe(0);

  for (const width of [1300, 380]) {
    await cdp("Emulation.setDeviceMetricsOverride", { width, height: 1000, deviceScaleFactor: 2, mobile: false });
    for (const theme of ["light", "dark"]) {
      await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
      if (process.env.SHOTS) await Bun.sleep(200);
      await shot(`markdown-${width}-${theme}`);
    }
  }
  expect(await value('document.querySelector("#scroll").scrollWidth === document.querySelector("#scroll").clientWidth')).toBe(true);
  expect(await last('text.querySelector("pre").scrollWidth > text.querySelector("pre").clientWidth + 100')).toBe(true);
  await last('text.querySelector("pre").scrollLeft = 90');
  await cdp("Input.insertText", { text: "a letter" });
  await Bun.sleep(100);
  expect(await last('text.querySelector("pre").scrollLeft')).toBe(90);
  await value('document.querySelector("#field").value = ""');
});

test("what is selected is only copied when somebody asks, a whole message as it was written and a part of one as it is seen", async () => {
  const has = () => value("navigator.clipboard.readText()");
  await value('navigator.clipboard.writeText("from before")');
  let before = "from before";
  const ends = (index) => value(`((text) => { const range = document.createRange(); range.selectNodeContents(text); const boxes = [...range.getClientRects()].filter(({ width }) => width); const [first, last] = [boxes[0], boxes.at(-1)]; return [{ x: first.left + 1, y: first.top + 5 }, { x: last.right - 1, y: last.bottom - 5 }]; })([...document.querySelectorAll("#thread .text")].at(${index}))`);
  const copies = async (from, to, text) => {
    await value("getSelection().removeAllRanges()"); // or the mouse would take the text that is selected
    await mouse("mousePressed", from);
    await mouse("mouseMoved", to);
    await mouse("mouseReleased", to);
    await settled();
    expect(await has()).toBe(before);
    before = text;
    await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "c", code: "KeyC", windowsVirtualKeyCode: 67, modifiers: MAIN, commands: ["copy"] });
    await until(() => value(`navigator.clipboard.readText().then((copied) => copied === ${JSON.stringify(text)})`), text);
  };
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1300, height: 1000, deviceScaleFactor: 1, mobile: false });
  await settled();
  const [[asked], [start, end]] = [await ends(-2), await ends(-1)];
  await copies(start, end, MARKDOWN);
  await copies(asked, end, `@guri draw\nguri\n${MARKDOWN}`);
  await copies(start, { x: start.x + 300, y: start.y }, "The plan");
  expect(await value("String(getSelection())")).toBe("The plan");
  await press("x", "x");
  expect(await value('[document.activeElement.id, document.querySelector("#field").value].join()')).toBe("field,x");
  await value('document.querySelector("#field").value = ""');
});

const pasteImage = () => value(`(async () => { const canvas = new OffscreenCanvas(9, 9); canvas.getContext("2d").fillRect(0, 0, 9, 9); const files = new DataTransfer(); files.items.add(new File([await canvas.convertToBlob()], "a.png", { type: "image/png" })); const field = document.querySelector("#field"); field.focus(); field.dispatchEvent(new ClipboardEvent("paste", { clipboardData: files, bubbles: true, cancelable: true })); })()`);

test("a message whose image fails is not sent without it", async () => {
  await value(`{ const real = fetch; window.fetch = async (...given) => { if (!String(given[0]).endsWith("/images")) return real(...given); window.fetch = real; await new Promise((done) => { window.fails = done; }); return Response.json({ error: "the image is too big" }, { status: 400 }); }; }`);
  await clickOn("#left .row:not(.plain)", "sales");
  await opens("sales");
  const count = guri.find("true").length;
  await pasteImage();
  await until(() => value("Boolean(window.fails)"), "the image is on its way");
  await write("look at this");
  await value("window.fails()");
  await has(".toast", "the image is too big");
  await Bun.sleep(200);
  expect(guri.find("true")).toHaveLength(count);
  await has(".toast", "the image is too big");
  expect(await value('document.querySelector("#field").value')).toBe("look at this");
  await press("Enter", "\r"); // now they know
  await until(() => guri.find("true").length === count + 1);
});

test("a message that waits for its image does not go to the channel that opens meanwhile", async () => {
  await value(`{ const real = fetch; window.fetch = async (...given) => { if (String(given[0]).endsWith("/images")) await new Promise((done) => { window.arrives = done; }); return real(...given); }; }`);
  await clickOn("#left .row:not(.plain)", "sales");
  await opens("sales");
  const count = guri.find("true").length;
  await pasteImage();
  await until(() => value("Boolean(window.arrives)"), "the image is on its way");
  await write("only for sales");
  await clickOn("#left .row:not(.plain)", "terminal");
  await opens("terminal");
  await value("window.arrives()");
  await until(() => value('document.querySelector("#field").value.includes("[image")'), "the image is in the field");
  await Bun.sleep(200);
  expect(guri.find("true")).toHaveLength(count);
  expect(await value('document.querySelector("#field").value')).toContain("only for sales");
  await value('document.querySelector("#field").value = ""');
});

test("who logs in next in the tab does not get what the one before wrote", async () => {
  const kept = async () => JSON.parse(await value('dispatchEvent(new Event("pagehide")); sessionStorage.getItem("guri")'));
  const ways = {
    async "the session was closed while the page was away"() {
      await cdp("Page.navigate", { url: "about:blank" });
      guri.sql("DELETE FROM sessions");
      await cdp("Page.navigate", { url: URL });
    },
    async "the settings"() {
      await value('location.hash = "#/settings/profile"');
      await click("#page .setting:last-child button", "Log out");
      await click(".dialog button", "Log out");
    },
    async "/quit"() {
      await value('{ const field = document.querySelector("#field"); field.setSelectionRange(0, field.value.length); }');
      await write("/quit");
    },
  };
  for (const [way, leave] of Object.entries(ways)) {
    await value('document.querySelector("#field").focus()');
    await write("#terminal");
    await opens("#terminal");
    await write("the secret plan");
    await click(".message .text", "the secret plan");
    await click(".message:hover .edit");
    await cdp("Input.insertText", { text: " of wood" });
    await value('document.querySelector("#field").focus()');
    await cdp("Input.insertText", { text: "half a letter" });
    const { draft: written, history: [last], half: changed } = await kept();
    expect([written, last, ...Object.values(changed)]).toEqual(["half a letter", "the secret plan", { from: 1, written: "the secret plan of wood" }]);
    await leave();
    await until(() => value('Boolean(document.querySelector("#door input[type=password]"))'), "the door");
    for (const [selector, text] of [["#door input", "emilia"], ["#door input[type=password]", PASSWORD]]) {
      await value(`document.querySelector("${selector}").select()`);
      await cdp("Input.insertText", { text });
    }
    await press("Enter", "\r");
    await until(() => value('!document.querySelector("#door")'), "the chat");
    const { draft, history, half } = await kept();
    expect({ way, draft, history, half }).toEqual({ way, draft: "", history: [], half: undefined });
  }
}, 60_000);

test("who was invited chooses their password at the door", async () => {
  const { link } = await guri.call("POST /invites", { name: "carl" }, { person: "emilia" });
  expect(link).toStartWith(`${guri.url}/#invite=`);
  await write("/quit");
  await until(() => value('Boolean(document.querySelector("#door input[type=password]"))'), "the door");
  await value(`location.hash = "${link.split("#")[1]}"; location.reload()`);
  await until(() => value('document.querySelector("#door button")?.textContent === "Choose my password"'), "the door of who was invited");
  await value('document.querySelector("#door input").focus()');
  await cdp("Input.insertText", { text: "carl" });
  await value('document.querySelector("#door input[type=password]").focus()');
  await write("the password of carl");
  await until(isHome, "the chat");
  expect(await value("location.hash + location.search")).toBe("");
  expect((await guri.sessions.open({ name: "carl", password: "the password of carl" })).token).toHaveLength(43);

  for (const [password, isRight] of [["another password", false], ["the password of carl", true]]) { // the page closed before the answer came, and they open the link again
    await value("sessionStorage.clear()");
    await cdp("Page.navigate", { url: "about:blank" });
    await cdp("Page.navigate", { url: link });
    await until(() => value('document.querySelector("#door button")?.textContent === "Choose my password"'), "the door of who was invited");
    await value('document.querySelector("#door input").focus()');
    await cdp("Input.insertText", { text: "carl" });
    await value('document.querySelector("#door input[type=password]").focus()');
    await write(password);
    if (isRight) await until(isHome, "the chat");
    else await until(() => value('document.querySelector("#door .problem").textContent.includes("not valid anymore")'), "what is wrong");
  }
}, 60_000);

test("nothing failed in the page, or was stopped by its security policy", () => expect(errors).toEqual([]));
