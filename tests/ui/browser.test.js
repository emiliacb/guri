import { afterAll, beforeAll, expect, test } from "bun:test";
import { PORT, URL, createBrowser } from "../browser.js";
import { MARKDOWN, WORDS } from "../markdown.js";
import { PASSWORD, addViews, createGateway, provider, until, views } from "../setup.js";

const guri = createGateway();
const { boxOf, cdp, clickOn, close, errors, login, mouse, open, opens, place, press, rows, shows, still, value, write } = createBrowser(guri);

beforeAll(async () => {
  for (const path of ["sales", "terminal/trip", "terminal/trip/hotel"]) guri.create(path, "emilia");
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  guri.config.channels["/"].bots = ["guri", "helper"];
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
  expect(await value('document.querySelector(".empty").innerText')).toContain("No channel is open");
  await write("hello");
  await until(() => value('document.querySelector(".toasts").innerText.includes("go to a channel first")'), "the notice");
  expect(await value('document.querySelector("#field").value')).toBe("hello");
  await value('document.querySelector("#field").value = ""');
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
  await shows("right", ">guri,helper");
  await press("Escape");
  expect(await value("document.activeElement.id")).toBe("field");
});

test("Tab goes to the other sidebar, and Space opens a channel and stays, without the arrows opening others", async () => {
  await press("ArrowLeft");
  await press("Tab");
  await shows("right", ">guri,helper");
  await press("Tab");
  await press("ArrowUp");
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
  for (let i = 0; i < 9; i++) await press("Backspace");
  expect(await place()).toContain("#terminal");
  for (let i = 0; i < 2; i++) { await Bun.sleep(150); await press("Backspace"); }
  await until(async () => (await place()).includes("no channel"), "no channel is open");
  await until(async () => (await rows("left")).startsWith("sales,terminal"), "the channels");
  if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/empty.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64"));
  await write("#terminal");
  await shows("left", "sales,terminal,·trip");
  if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/open.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64"));
});

test("a status is given with its key, and by dragging", async () => {
  for (const name of ["todo", "doing"]) guri.editStatus(name, { key: name[0] });
  await press("ArrowLeft");
  await press("d", "d");
  await shows("left", "sales,▾ doing,>terminal,·trip");
  const drag = async (from, to, below) => {
    const [start, end] = [await boxOf(from), await boxOf(to)];
    await mouse("mousePressed", start);
    await mouse("mouseMoved", { ...start, y: start.y + 8 });
    await mouse("mouseMoved", { ...start, y: end.y + below });
    await mouse("mouseReleased", { ...start, y: end.y + below });
  };
  await drag("sales", "▾ doing", 10);
  await shows("left", "▾ doing,>sales,terminal,·trip");
  await press("Escape");
});

test("a channel or a private conversation is under working while a bot answers in it", async () => {
  const slow = () => { provider.answers = [[["bash", { command: "sleep 1" }]], "slow answer"]; };
  slow();
  await write("@guri slow");
  await press("ArrowLeft");
  await shows("left", "▾ doing,sales,▾ working,>terminal,·trip");
  await shows("left", "▾ doing,sales,>terminal,·trip");
  await press("Escape");
  await write("@guri");
  await opens("@guri");
  slow();
  await write("slow");
  await shows("right", "helper,▾ working,guri");
  await shows("right", "guri,helper");
  await write("#terminal");
  await until(async () => (await place()).includes("#terminal"), "#terminal is open");
});

test("a click folds a status and opens a channel", async () => {
  const click = async (text) => { const box = await boxOf(text); await mouse("mousePressed", box); await mouse("mouseReleased", box); };
  await press("ArrowLeft");
  await click("▾ doing");
  await until(async () => (await rows("left")).endsWith("▸ doing,terminal,·trip"), "doing is folded, with only the channel on the screen");
  expect((await fetch(`${URL}/plugins/wui/icons/hash.svg`)).headers.get("content-type")).toBe("image/svg+xml");
  if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/folded.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64"));
  await click("▸ doing");
  await shows("left", ">▾ doing,sales,terminal,·trip");
  await click("sales");
  await until(async () => (await place()).includes("#sales"), "#sales is open");
});

test("the buttons of the sidebars say what they do, and go on saying it when somebody writes", async () => {
  const hint = () => value('document.querySelector(".tooltip[data-open]")?.textContent');
  const over = async (act) => mouse("mouseMoved", await until(() => value(`(() => { const row = [...document.querySelectorAll("#left .row")].find((row) => row.innerText.includes("doing")); const { x, y, width, height } = [...row.querySelectorAll(".act")].find((one) => one.act === "${act}").getBoundingClientRect(); return width && { x: x + width / 2, y: y + height / 2 }; })()`), act), "none");
  await mouse("mouseMoved", await boxOf("▾ doing"), "none");
  await over("add"); // UI SDK misses the first one after a button that went away when it was pressed
  await over("menu");
  await until(async () => await hint() === "What to do with it⌃O", "the hint of the first one");
  guri.send("hello", { channel: guri.enter("terminal", "emilia"), author: "emilia" });
  await Bun.sleep(150);
  expect(await hint()).toBe("What to do with it⌃O");
  await over("add");
  await until(async () => await hint() === "New channel here", "the hint of the next one");
  expect(await value('document.querySelector("#left .status .act").getAttribute("aria-label")')).toBe("What to do with it");
  await mouse("mouseMoved", { x: 650, y: 300 }, "none");
  await until(async () => !await hint(), "no hint");
});

test("a bot that needs an account asks for it in a pop-up, and the message goes after", async () => {
  const popup = (what) => value(`document.querySelector("ui-dialog ${what}")?.textContent`);
  const clickOn = (label) => value(`[...document.querySelectorAll("ui-dialog button")].find((one) => one.textContent === "${label}").click()`);
  await write("@helper do it");
  await until(async () => (await popup("ui-dialog-title"))?.includes("Connect your Mine account"), "the pop-up");
  expect(await popup("code")).toBe("get a token");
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
  await Bun.sleep(200); // the page has to know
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
  await thread("@guri another");
  await press("ArrowUp");
  await until(async () => await value('document.querySelector("#field").value') === "@guri another", "the text is back");
  expect(guri.find("m.content ->> '$.text' = '@guri another'")).toHaveLength(0);
  await write(" more");
  await thread("@guri another more");
  await press("Escape");
  await thread("emilia stopped guri.");
  await thread("after it");
});

test("the private conversations have what is inside below them too", async () => {
  guri.create("@guri/plan", "emilia");
  await write("@guri");
  await shows("right", "guri,·plan,helper");
  await press("ArrowRight");
  await press("ArrowDown");
  await press(" ", " ");
  await opens("@guri/plan");
  await shows("right", "guri,>·plan,helper");
  await press("Escape");
  await write("#sales");
  await opens("#sales");
  await shows("right", "guri,helper");
});

test("the views of the plugins are tabs of the left sidebar, with the mouse and with the keys", async () => {
  const shot = async (name) => { if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/${name}.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64")); };
  const tabs = () => value('[...document.querySelectorAll("#left .tab")].map((tab) => (tab.classList.contains("current") ? ">" : "") + tab.textContent).join()');
  await write("#sales");
  expect(await tabs()).toBe("");
  addViews(guri);
  await Bun.sleep(1_500); // the page is loaded again, because there is another plugin
  await until(async () => await tabs() === ">Channels,Notes,Empty,A title that does not fit in any sidebar", "the tabs");
  expect(views.asked).toEqual([]);

  await clickOn("#left .tab", "Notes");
  await shows("left", "▾ doing,milk <b>now</b>\x1b[2J,▾ errands,go to sales");
  expect(await value('document.querySelector("#left .name b")')).toBeNull();
  expect(views.asked).toEqual(["emilia"]);
  await shot("tab");
  await press("ArrowLeft");
  await until(async () => (await rows("left")).includes(">milk"), "the keys are in the view");
  await shot("notes");
  await mouse("mouseMoved", await value('(() => { const { x, y } = document.querySelector("#left .chosen .extra").getBoundingClientRect(); return { x: x + 4, y: y + 4 }; })()'), "none");
  await until(() => value('document.querySelector(".tooltip[data-open]")?.textContent === "throw awayx"'), "what the button does");
  await clickOn("#left .chosen .act", "x");
  await until(() => value('document.querySelector("ui-dialog")?.innerText.includes("Is it")'), "the question");
  await shot("question");
  await still();
  await clickOn("ui-dialog .button", "Cancel");
  await until(() => value('!document.querySelector("ui-dialog")'), "no question");
  expect(views.done).toEqual([]);
  await press("ArrowLeft");
  while (!(await rows("left")).includes(">milk")) await press("ArrowDown");
  await press("x", "x");
  await until(() => value('document.querySelector("ui-dialog")?.innerText.includes("Is it")'), "the question");
  await still();
  await clickOn("ui-dialog .button", "throw away");
  await until(() => views.done.join() === "emilia throw", "it is done");
  await clickOn("#left .channel .open", "milk");
  await until(() => views.done.join() === "emilia throw,emilia taste", "the first action");
  expect(await value("document.activeElement.id")).toBe("field");

  await press("ArrowLeft");
  await press("ArrowRight");
  await shows("left", "▾ doing,>milk <b>now</b>\x1b[2J,·the brand,▾ errands,go to sales");
  await press("ArrowLeft");
  await shows("left", "▾ doing,>milk <b>now</b>\x1b[2J,▾ errands,go to sales");
  await press("ArrowLeft");
  await press("ArrowRight");
  await until(() => value('document.querySelector("#left .note").textContent === "Nothing here yet"'), "it is empty");
  await press("ArrowRight");
  await until(() => value('document.querySelector("#left .note.failed").textContent.startsWith("no notes")'), "what failed");
  await shot("failed");
  await press("m", "m");
  await press("ArrowRight");
  await until(() => value('document.querySelector("#right .tab.held").textContent.startsWith("A title")'), "it is at the right");
  await shot("moved");
  await press("ArrowLeft");
  await press("Escape");
  await clickOn("#left .tab", "Channels");
  await press("Escape");
  await until(async () => (await rows("left")).includes("sales,"), "the channels");
}, 15_000);

test("the routines are in their own tab, and not with the channels", async () => {
  guri.routines.create({ first: "2099-01-01T09:00", every: "1d", text: "check the mail" }, { person: "emilia", bot: "guri" });
  guri.create("routines/check-mail-1", "emilia");
  await until(() => value('document.querySelector("#left").textContent.includes("Routines")'), "the tab");
  expect(await rows("left")).not.toContain("#routines");
  await clickOn("#left .tab", "Routines");
  await shows("left", "check the mail,▾ opened,check-mail-1");
  if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/routines.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64"));
  await clickOn("#left .channel .open", "check the mail");
  await until(() => value('document.querySelector("#routine").checkVisibility()'), "its page");
  expect(await value('document.querySelector("#routine").innerText')).toContain("Every day · next Thu");
  expect(await value('[document.querySelector("#view").checkVisibility(), document.querySelector("#header .last").textContent, location.hash.startsWith("#/routines/")].join()')).toBe("false,Routines,true");
  await clickOn("#left .channel .open", "check-mail-1");
  await opens("#routines/check-mail-1");
  expect(await value('document.querySelector("#view").checkVisibility() + location.hash')).toBe("true");
  await clickOn("#left .channel .open", "check the mail");
  await until(() => value('document.querySelector("#routine").checkVisibility()'), "its page again");
  await clickOn("#routine .button", "Stop");
  await until(() => value('document.querySelector("ui-dialog")?.innerText.includes("Stop this routine?")'), "the question");
  await still();
  await clickOn("ui-dialog .button", "Stop it");
  await until(() => value('document.querySelector("#view").checkVisibility()'), "the conversation is back");
  await until(async () => await rows("left") === "▾ opened,check-mail-1", "it is not there");
  await clickOn("#left .tab", "Channels");
  await press("Escape");
});

test("a narrow page hides the sidebars", async () => {
  const widths = () => value('["left", "right"].map((id) => document.getElementById(id).offsetWidth > 0).join()');
  expect(await widths()).toBe("true,true");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 700, height: 600, deviceScaleFactor: 1, mobile: false });
  await until(async () => await widths() === "false,false", "no sidebars");
  await press("ArrowRight");
  await until(async () => await widths() === "false,true", "the right one");
});

test("it draws the Markdown of a message, with no HTML in it and without a wider page", async () => {
  const last = (what) => value(`((text) => ${what})([...document.querySelectorAll("#thread .text")].at(-1))`);
  const shot = async (name) => { if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/${name}.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64")); };
  provider.answers = [MARKDOWN];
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
      await Bun.sleep(200);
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

test("a whole message is copied as it was written, and a part of one as it is seen", async () => {
  const ends = (index) => value(`((text) => { const range = document.createRange(); range.selectNodeContents(text); const boxes = [...range.getClientRects()].filter(({ width }) => width); const [first, last] = [boxes[0], boxes.at(-1)]; return [{ x: first.left + 1, y: first.top + 5 }, { x: last.right - 1, y: last.bottom - 5 }]; })([...document.querySelectorAll("#thread .text")].at(${index}))`);
  const copies = async (from, to, text) => {
    await mouse("mousePressed", from);
    await mouse("mouseMoved", to);
    await mouse("mouseReleased", to);
    await until(() => value(`navigator.clipboard.readText().then((copied) => copied === ${JSON.stringify(text)})`), text);
  };
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1300, height: 1000, deviceScaleFactor: 1, mobile: false });
  await Bun.sleep(200);
  const [[asked], [start, end]] = [await ends(-2), await ends(-1)];
  await copies(start, end, MARKDOWN);
  await copies(asked, end, `@guri draw\nguri\n${MARKDOWN}`);
  await copies(start, { x: start.x + 300, y: start.y }, "The plan");
});

test("the owner invites and the password changes in a pop-up, and who was invited chooses theirs at the door", async () => {
  const status = () => value('document.querySelector(".toasts").innerText');
  const fill = (index, text) => value(`Object.assign(document.querySelectorAll("ui-dialog input")[${index}], { value: "${text}" })`);
  const before = guri.lastId();
  await write("/invite carl");
  await until(async () => (await status()).includes("For carl, once and for a day"), "the invitation");
  const link = await value("navigator.clipboard.readText()");
  expect(link).toStartWith(`${guri.url}/#invite=`);

  await write("/password");
  await until(() => value('document.querySelector("ui-dialog-title")?.textContent === "Change your password"'), "the pop-up");
  expect(await value('[...document.querySelectorAll("ui-dialog input")].map((one) => one.type + " " + one.autocomplete).join()')).toBe("password current-password,password new-password,password new-password");
  for (const [index, text] of [[0, "not this one"], [1, "a new pass word"], [2, "a new pass word"]]) await fill(index, text);
  await value('document.querySelector("ui-dialog form").requestSubmit()');
  await until(() => value('document.querySelector("ui-dialog .problem").textContent.startsWith("Wrong")'), "what is wrong");
  guri.sessions.waits.clear();
  await fill(0, PASSWORD);
  await value('document.querySelector("ui-dialog form").requestSubmit()');
  await until(async () => (await status()).includes("Your password changed"), "the new password");
  await until(() => value('!document.querySelector("ui-dialog")'), "the pop-up is closed");
  expect(guri.lastId()).toBe(before);
  expect(await value("JSON.stringify(sessionStorage) + document.body.innerHTML")).not.toContain("a new pass word");

  await write("/quit");
  await until(() => value('Boolean(document.querySelector("#door input[type=password]"))'), "the door");
  await value(`location.hash = "${link.split("#")[1]}"; location.reload()`);
  await until(() => value('document.querySelector("#door button")?.textContent === "Choose my password"'), "the door of who was invited");
  await value('document.querySelector("#door input").focus()');
  await cdp("Input.insertText", { text: "carl" });
  await value('document.querySelector("#door input[type=password]").focus()');
  await write("the password of carl");
  await until(async () => (await place())?.includes("no channel"), "the chat");
  expect(await value("location.hash + location.search")).toBe("");
  expect((await guri.sessions.open({ name: "carl", password: "the password of carl" })).token).toHaveLength(43);
});

test("nothing failed in the page, or was stopped by its security policy", () => expect(errors).toEqual([]));
