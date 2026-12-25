/** Where the person writes: the place that it goes to, the field, and what goes with it. */
import { button, element } from "./element.js";
import { icon } from "./icon.js";
import { isNew } from "./keep.js";
import { withHint } from "./tooltip.js";
import "./sdk.js";

/**
 * @param {object} options
 * @param {HTMLElement} options.where
 * @param {HTMLElement} options.tools
 * @param {HTMLTextAreaElement} options.field
 * @param {any} options.app
 * @param {any} options.work what createWork() gives
 * @param {{ place: (from: Element) => void, attach: (files: File[]) => void, mention: () => void, send: () => void, stop: () => void }} options.on
 */
export function createComposer({ where, tools, field, app, work, on }) {
  const { state } = app;
  const files = Object.assign(element("input"), { type: "file", accept: "image/*", multiple: true, hidden: true });
  const place = button("place", "place");
  const attach = button("attach", "icon-button", icon("image", { size: 17 }));
  const mention = button("mention", "icon-button", icon("at-sign", { size: 17 }));
  const send = button("send", "send");
  const sending = element("ui-button", "", send);
  const hint = withHint(sending, "");
  const note = element("small", "later", "Waits until the work ends");

  attach.setAttribute("aria-label", "Attach images");
  mention.setAttribute("aria-label", "Name somebody");
  sending.setAttribute("focusable-when-disabled", "");
  const keys = element("small", "ways");
  where.append(withHint(place, "Go to another place, or create one"), keys);
  tools.append(withHint(attach, "Attach images. They can be pasted or dropped too"), withHint(mention, "Name somebody", "@"), files, element("span", "space"), note, hint);

  place.addEventListener("click", () => on.place(place));
  attach.addEventListener("click", () => files.click());
  mention.addEventListener("click", on.mention);
  files.addEventListener("change", () => {
    if (files.files.length) on.attach([...files.files]);
    files.value = ""; // the same file again is a change too
  });
  sending.addEventListener("action", () => send.act === "stop" ? on.stop() : work.justEnded() && !field.value.trim() || on.send());

  return {
    place,
    /**
     * @param {string} asks what to write there, if it is not only a message
     * @param {boolean} [inWiki] whether it goes to a page of the wiki, which is never called a channel
     * @param {{ text: string }[]} [ways] what the keys do with what they chose
     */
    update(asks, inWiki, ways = []) {
      keys.textContent = ways.map(({ text }) => text).join(" · ");
      const name = app.placeName(state.channel).slice(inWiki ? 1 : 0);
      const written = Boolean(field.value.trim());
      const working = app.work(state.channel);
      const stops = !written && Boolean(working);
      const waits = stops && app.messages(state.channel).some(({ waiting }) => waiting);

      if (isNew(place, "name", name)) {
        place.replaceChildren(element("span", "", name || "no channel"), icon("chevron-down", { size: 13 }));
        place.classList.toggle("none", !name);
      }
      field.placeholder = name ? asks || `Message ${name}` : "Go to a channel to write in it";
      note.hidden = !written || !working || !(name.startsWith("@") || field.value.includes(`@${working.bot}`)); // another agent does not wait
      sending.toggleAttribute("disabled", !written && !stops);
      if (!isNew(send, "act", [stops, waits])) return;
      send.act = stops ? "stop" : "send";
      send.replaceChildren(icon(stops ? "stop" : "arrow-up", { size: 17 }));
      send.setAttribute("aria-label", stops ? waits ? "Stop, and send what waits" : "Stop" : "Send");
      send.classList.toggle("stops", stops);
      hint.payload = stops ? { text: waits ? "Stop, and send what waits" : "Stop what the agent is doing", key: "Esc" } : { text: "Send", key: "Enter" };
    },
  };
}
