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
 * @param {any} options.work what followWork() gives
 * @param {{ place: (from: Element) => void, host: (from: Element) => void, attach: (files: File[]) => void, send: () => void, stop: () => void }} options.on
 */
export function createComposer({ where, tools, field, app, work, on }) {
  const { state } = app;
  const files = Object.assign(element("input"), { type: "file", accept: "image/*", multiple: true, hidden: true });
  const place = button("place", "place");
  const attach = button("attach", "icon-button", icon("image", { size: 17 }));
  const host = button("host", "place none");
  const aside = withHint(host, "Where it runs");
  const send = button("send", "send");
  const sending = element("ui-button", "", send);
  const hint = withHint(sending, "");
  const note = element("small", "later", "Waits until the work ends");

  attach.setAttribute("aria-label", "Attach images");
  sending.setAttribute("focusable-when-disabled", "");
  const keys = element("small", "ways");
  where.append(withHint(place, "Go to another place, or create one"), keys);
  tools.append(withHint(attach, "Attach images. They can be pasted or dropped too"), files, aside, element("span", "space"), note, hint);

  place.addEventListener("click", () => on.place(place));
  host.addEventListener("click", () => on.host(host));
  attach.addEventListener("click", () => files.click());
  files.addEventListener("change", () => {
    if (files.files.length) on.attach([...files.files]);
    files.value = ""; // the same file again is a change too
  });
  sending.addEventListener("action", () => send.act === "stop" ? on.stop() : work.justEnded() && !field.value.trim() || on.send());

  return {
    place,
    /**
     * @param {string} asks what to write there, if it is not only a message
     * @param {{ text: string }[]} [ways] what the keys do with what they chose
     */
    update(asks, ways = []) {
      keys.textContent = ways.map(({ text }) => text).join(" · ");
      const name = app.titleOf(state.channel);
      const written = Boolean(field.value.trim());
      const working = app.work(state.channel);
      const stops = !written && Boolean(working);
      const waits = stops && app.messages(state.channel).some(({ waiting }) => waiting);

      if (isNew(place, "name", name)) {
        place.replaceChildren(element("span", "", name || "no channel"), icon("chevron-down", { size: 13 }));
        place.classList.toggle("none", !name);
      }
      const runs = app.host(state.channel);
      aside.hidden = !runs;
      if (runs && isNew(host, "host", runs.title)) {
        host.replaceChildren(element("span", "", runs.title), icon("chevron-down", { size: 13 }));
        host.setAttribute("aria-label", `Where it runs: ${runs.title}`);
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
