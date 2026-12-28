/** The bars that give a format to what is written, as the ones of the page: one with all of them for a page, and a short one over what is selected in a message. Rubric does it, in the program. */
import { FORMATS, REST, SHORT, kindsOf } from "guri/ui";
import { CORNER, FLOATING, LOW, arrow, col, iconButton, row, text } from "./elements.js";
import { NOTE } from "./writer.js";

const KIND = "format kind";
const MORE = "format more";
const BAR = 38;
/** How much of the one of a page is over its text, with the space over it. */
export const ROOM = BAR + 8;
const line = (side = 6) => row({ px: side }, col({ w: 1, h: 18, fill: "strong" }));

/** The keys that are of a format while one can be given, before they are of anything else. */
export const FORMAT_KEYS = Object.fromEntries(FORMATS.flat().filter(({ key }) => key).map(({ name, key }) => [`cmd+${key}`, ["format", "give", name]]));

/** @param {{ window: any, menu: any, writer: any, focus: (key: string) => void }} options */
export function createFormat({ window, menu, writer, focus }) {
  let now = { on: [], draft: false, selected: false }; // what the program says of its field

  const tool = ({ name, title, image, key }, on) => iconButton(image, title, ["format", "give", name], { key: `format ${image}`, help: title, ...(key && { helpkeys: ["⌘", key.toUpperCase()] }), checked: on.includes(name), ...(on.includes(name) && { fill: "selected" }) });

  function open(title, groups, place) {
    const back = now.draft ? "draft" : NOTE;
    menu.open(title, () => groups.map((group) => group.map(({ name, title, image, sign, checked }) => ({ title, key: sign, ...(checked === undefined ? { image } : { checked }), run() {
      does.give(name);
      if (now.draft) focus(back);
    } }))), { ...place, back });
  }

  const does = {
    give(name) {
      if (!now.draft) writer.resume();
      window.send({ format: name });
    },
    kind: () => open("What this line is", [kindsOf(now.on)], { key: KIND }),
    more: () => open("Format", REST, { key: MORE, side: "top" }),
  };

  return {
    act: (what, name) => does[what](name),
    hear(said) { now = said; },
    /** Whether something is selected in the field of the messages. */
    hasSelected: () => now.draft && now.selected,
    pageBar() {
      const on = writer.hadKeys() ? now.on : [];
      const { title } = kindsOf(on).find(({ checked }) => checked);
      return row({ key: "formats", wide: true, between: true, flow: true, minh: BAR, px: 4, py: 3, gap: 1, radius: CORNER.large, border: "line", fill: "raised", shadow: LOW },
        row({ key: KIND, h: 28, minw: 100, pl: 9, pr: 7, gap: 4, between: true, radius: CORNER.small, hover: "hover", role: "button", label: `What this line is: ${title}`, do: ["format", "kind"], ...(menu.isAt(KIND) && { fill: "selected" }) }, text(title, { size: 13, weight: 500 }), arrow(menu.isAt(KIND), { size: 12 })),
        FORMATS.slice(1).map((group) => [line(3), group.map((one) => tool(one, on))]));    },
    shortBar: () => now.draft && (now.selected || menu.isAt(MORE)) && row({ key: "short formats", pad: 4, gap: 1, radius: CORNER.large, border: "strong", fill: "raised", shadow: FLOATING, enter: "menu", over: { key: "selection", side: "top", gap: 8 } },
      SHORT.map((one) => tool(one, now.on)), line(), iconButton("more", "All the formats", ["format", "more"], { key: MORE, ...(menu.isAt(MORE) && { fill: "selected" }) })),
  };
}
