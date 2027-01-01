/** Where the person writes: the place that it goes to, and the field with what can be added to it. */
import { NOWHERE, signedOf } from "/ui.js";
import { avatar, pictured } from "./avatar.js";
import { button, element } from "./element.js";
import { arrow, icon } from "./icon.js";
import { isNew } from "./keep.js";
import { openMenu } from "./menu.js";
import { signs } from "./shortcuts.js";
import { withHint } from "./tooltip.js";
import "./sdk.js";

const touch = matchMedia("(pointer: coarse)");

/** Closes it before a menu opens: the menu would take the focus and the field would go down, away from where the menu is. */
const keyboardClosed = () => new Promise((done) => {
  visualViewport.addEventListener("resize", done, { once: true });
  setTimeout(done, 500); // a tablet with keys has none that closes
  document.activeElement.blur();
});

/**
 * @param {object} options
 * @param {HTMLElement} options.where
 * @param {HTMLElement} options.box the field, between the button that adds to it and the one that sends
 * @param {any} options.field what createDraft() gives
 * @param {any} options.app
 * @param {() => any} options.computer what app.computer() says, while it has to be seen
 * @param {() => any[]} options.additions what navigation.additions() says
 * @param {any} options.work what followWork() gives
 * @param {{ place: (from: Element) => void, host: (from: Element) => void, attach: (files: File[]) => void, send: () => void, stop: () => void, added: (typing: boolean) => void }} options.on added: the menu of what can be added closed, over a keyboard that was open or not
 */
export function createComposer({ where, box, field, app, computer: computerNow, additions, work, on }) {
  const { state } = app;
  const files = Object.assign(element("input"), { type: "file", accept: "image/*", multiple: true, hidden: true });
  /** One of what is chosen over the field, which says what it has now. */
  const chooser = (name, ...mark) => {
    const said = element("span");
    return Object.assign(button(name, `chooser ${name}`, ...mark, said, arrow(13)), { said });
  };
  const sign = element("span", "sign");
  const place = chooser("place", sign);
  const add = button("add", "icon-button add", icon("plus", { size: 17 }));
  const host = chooser("host", icon("computer", { size: 14 }));
  const aside = withHint(host, "Where it runs");
  const send = button("send", "send");
  const sending = element("ui-button", "", send);
  const hint = withHint(sending, "");
  const note = element("small", "", "Waits until the work ends");

  add.setAttribute("aria-label", "Add");
  add.setAttribute("aria-haspopup", "menu");
  sending.setAttribute("focusable-when-disabled", "");
  const keys = element("small", "ways");
  box.querySelector("#field").before(add);
  box.append(hint, files);
  where.append(place, aside, note, keys);

  place.addEventListener("click", () => on.place(place));
  host.addEventListener("click", () => on.host(host));
  let typing = false;
  // a phone does not say that its keyboard is open, and a press on a button can already take the focus from the field
  add.addEventListener("pointerdown", () => { typing = touch.matches && document.activeElement === box.querySelector("#field"); });
  add.addEventListener("click", async () => {
    const wasTyping = typing;
    typing = false;
    if (wasTyping) await keyboardClosed();
    openMenu("", [additions().map((one) => ({ ...one, key: one.key && !touch.matches ? signs(one.key) : "" }))], add, { from: add, side: "top", close: () => on.added(wasTyping) });
  });
  files.addEventListener("change", () => {
    if (files.files.length) on.attach([...files.files]);
    files.value = ""; // the same file again is a change too
  });
  sending.addEventListener("action", () => send.act === "stop" ? on.stop() : work.justEnded() && !field.value.trim() || on.send());

  /** The button says where it runs and how the computers are, which counts the seconds while one starts. */
  function computer() {
    const now = computerNow();
    aside.hidden = !now;
    if (!now) return;
    const { value, says } = now;
    if (!isNew(host, "host", [value, says, now.mark, now.host?.missing])) return;
    host.said.textContent = value;
    host.lastChild.hidden = !now.host || Boolean(now.settings);
    aside.payload = { text: says.join("\n") };
    host.setAttribute("aria-label", says.join(". "));
    host.classList.toggle("missing", Boolean(now.host?.missing));
    if (now.mark) host.dataset.mark = now.mark;
    else delete host.dataset.mark;
  }
  setInterval(computer, 1_000);

  return {
    place, add,
    pickImages: () => files.click(),
    /**
     * @param {string} asks what to write there, if it is not only a message
     * @param {{ text: string }[]} [ways] what the keys do with what they chose
     */
    update(asks, ways = []) {
      keys.textContent = ways.map(({ text }) => text).join(" · ");
      const { title, name, face, picture, icon: own } = signedOf(app, state.channel ?? state.to);
      const written = Boolean(field.value.trim());
      const working = app.work(state.channel);
      const stops = !written && Boolean(working);
      const waits = stops && app.messages(state.channel).some(({ waiting }) => waiting);

      if (isNew(place, "name", [title, face, picture, own])) {
        place.said.textContent = name || NOWHERE;
        sign.replaceChildren(own ? pictured(app, picture, icon(own, { size: 14 })) : avatar(app, face));
        place.classList.toggle("none", !name);
        place.ariaLabel = title || "Choose a channel, a person or an agent";
      }
      computer();
      const now = computerNow();
      where.classList.toggle("stays", written || Boolean(state.to || now?.failed || now?.moves)); // on a phone it is there only while there is something to say
      field.placeholder = asks || `Message ${title}`;
      note.hidden = !written || !working || !(face || field.value.toLowerCase().includes(`@${working.bot}`)); // another agent does not wait
      sending.toggleAttribute("disabled", !written && !stops);
      if (!isNew(send, "act", [stops, waits])) return;
      send.act = stops ? "stop" : "send";
      send.replaceChildren(icon(stops ? "stop" : "arrow-up", { size: 17 }));
      send.setAttribute("aria-label", stops ? waits ? "Stop, and send what waits" : "Stop" : "Send");
      send.classList.toggle("stops", stops);
      hint.payload = waits ? { text: "Send now", key: "Esc" } : {};
    },
  };
}
