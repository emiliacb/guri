/** The list of the /commands, the @names and the :stickers: over the field. The field always has the keys, so this only shows what createNavigation() chose. */
import { avatar, pictured } from "./avatar.js";
import { element } from "./element.js";
import { icon } from "./icon.js";
import { stickerNode } from "./images.js";
import { keep } from "./keep.js";
import "./sdk.js";

/**
 * @param {object} options
 * @param {any} options.field what createDraft() gives
 * @param {Element} options.box what the list goes above of
 * @param {any} options.app
 * @param {any} options.navigation
 */
export function createWords({ field, box, app, navigation }) {
  const list = Object.assign(element("div", "options"), { id: "words", role: "listbox", ariaLabel: "What fits" });
  const content = element("ui-popover-content", "popup words", list);
  const popover = element("ui-popover", "", content);

  content.setAttribute("side", "top");
  content.setAttribute("align", "start");
  content.setAttribute("initial-focus", "none");
  content.setAttribute("final-focus", "none");
  popover.setAttribute("dismissible", "false"); // a click in the field is not a click outside
  field.setAttribute("aria-autocomplete", "list");
  document.body.append(popover);

  list.addEventListener("click", ({ target }) => {
    const at = [...list.children].indexOf(target.closest(".option"));
    navigation.pick(at);
  });

  return {
    update() {
      const { items, chosen } = navigation.drawer();
      const words = items.every(({ word }) => word) ? items : [];

      keep(list, words, {
        key: ({ title, help }) => `${title} ${help}`,
        make({ title, help, sticker, picture }) {
          const mark = sticker ? stickerNode(app, title, sticker, 24) : title.startsWith("@") ? avatar(app, title) : title.startsWith("#") ? pictured(app, picture, icon("hash", { size: 15 })) : "";
          const text = title.replace(/^#/, "");
          return Object.assign(element("div", "option", mark, element("span", "", text), element("small", "", help)), { role: "option" });
        },
        update(node, item) {
          const is = words.indexOf(item) === chosen;
          if (is && !node.classList.contains("chosen")) queueMicrotask(() => node.scrollIntoView({ block: "nearest" }));
          node.id = `word-${words.indexOf(item)}`;
          node.classList.toggle("chosen", is);
          node.ariaSelected = String(is);
        },
      });
      if (words.length && chosen >= 0) field.setAttribute("aria-activedescendant", `word-${chosen}`);
      else field.removeAttribute("aria-activedescendant");
      if (words.length && !popover.api.isOpen()) popover.api.open({ anchor: box });
      else if (!words.length && popover.api.isOpen()) popover.api.close();
    },
  };
}
