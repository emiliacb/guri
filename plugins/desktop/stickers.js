/** The stickers of the person: a click sends one, and the first place makes another from an image. */
import { readFileSync } from "node:fs";
import { basename, extname } from "node:path";
import { CORNER, FLOATING, act, away, col, icon, row, stickerNode, text } from "./elements.js";

const TILE = 78;

/** @param {{ app: any, window: any, form: any, send: (text: string) => void, remove: (name: string) => void }} options `remove` asks before it */
export function createStickers({ app, window, form, send, remove }) {
  let open = false;
  const mine = () => app.me().stickers ?? [];

  const does = {
    toggle() { open = !open; },
    new() {
      open = false;
      window.send({ pick: { title: "New sticker", do: ["sticker"] } });
    },
    send(name) {
      open = false;
      send(`:${name}:`);
    },
    remove(name) {
      open = false;
      remove(name);
    },
  };

  return {
    isOpen: () => open,
    leave() { open = false; },
    keys: () => ({ escape: ["stickers", "toggle"] }),
    act: (what, ...given) => does[what]?.(...given),
    /** The files whose pictures it shows. */
    files: () => open ? mine().map(({ sticker }) => sticker) : [],
    /** Asks for the name of a new one. */
    make([path]) {
      const name = basename(path, extname(path)).toLowerCase();
      form.open({ title: "New sticker", help: "Its name sends it too, written between colons.", label: "Save", fields: [{ name: "name", title: "Name", value: name }], async save({ name }) {
        try {
          await app.call("POST /stickers", { data: readFileSync(path).toString("base64"), name });
          open = true;
        } catch ({ message }) { return message; }
      } });
    },
    tree: () => [away("stickers", ["stickers", "toggle"]),
      col({ key: "picker", w: 332, maxh: 340, scroll: "y", pad: 7, radius: CORNER.large, fill: "floating", border: "line", shadow: FLOATING, over: { key: "add", side: app.state.channel === null ? "bottom" : "top", align: "start", gap: 4 }, enter: "menu", role: "dialog", label: "Stickers" },
        row({ flow: true, gap: 2, wide: true },
          row({ key: "new sticker", w: TILE, h: TILE, radius: CORNER.small, center: true, border: "strong", hover: "hover", sinks: true, role: "button", label: "New sticker", do: ["stickers", "new"] }, icon("plus", { size: 20 })),
          mine().map(({ name, sticker }) => row({ key: `sticker ${name}`, w: TILE, h: TILE, radius: CORNER.small, center: true, hover: "hover", sinks: true, group: true, role: "button", label: `Send ${name}`, help: `:${name}:`, do: ["stickers", "send", name] }, stickerNode(`:${name}:`, sticker, 64),
            row({ pin: [2, 2, null, null], radius: CORNER.small, fill: "raised", hovered: true }, act("x", `Remove ${name}`, ["stickers", "remove", name], { size: 13, key: `remove ${name}` }))))),
        !mine().length && text("None yet. Make one from an image, or save the ones that others send.", { size: 13, color: "quiet", wrap: true, px: 6, pt: 10, pb: 6 }))],
  };
}
