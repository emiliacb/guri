/** What can be done with a row, or with what is open, in a sheet from the bottom of a phone. In a window it is a menu, which is in menu.js. */
import { button, element } from "./element.js";
import { arrow, icon } from "./icon.js";
import { imageFor } from "./menu.js";
import { callsMark } from "./news.js";
import { createSheet } from "./sheet.js";

export function createOptions() {
  const sheet = createSheet("Options", { byKeys: () => false, leave: () => done() });
  const list = element("div", "deeds");
  let done; // what to do when it is closed
  let now;

  function itemNode({ title, text, key, is, image = imageFor({ is }), checked, isCurrent, notifies, inside, about, run }) {
    const node = button("option", "item", ...(image ? [icon(image, { size: 20 })] : []), element("span", "", title, ...(text ? [element("i", "", text)] : [])), ...(notifies ? [callsMark()] : []), ...(inside ? [element("small", "", key ?? inside.find(({ checked }) => checked)?.title ?? ""), arrow()] : checked || isCurrent ? [icon("check")] : []));
    if (checked !== undefined) node.ariaPressed = String(checked);
    if (isCurrent) node.ariaCurrent = "page";
    node.addEventListener("click", () => {
      if (inside) return draw(title, [inside], about);
      sheet.show(false);
      run();
      done();
    });
    return node;
  }

  function draw(title, groups, about) {
    now = groups;
    list.replaceChildren(...(about ? [element("p", "explains", about)] : []), ...groups.flat().map(itemNode));
    list.scrollTop = 0;
    sheet.show(true, title);
    sheet.content.focus(); // or Escape would be for the page too, and take away the sidebar under it
  }

  sheet.content.append(list);
  return {
    /** @param {string} title @param {any[][]} groups as openMenu() takes them @param {() => void} close @returns {{ add: (option: any) => void }} `add` puts one more after the first one, while it is open, so the rest does not move */
    open(title, groups, close) {
      done = close;
      draw(title, groups);
      return { add: (option) => { if (now === groups) list.firstChild.after(itemNode(option)); } };
    },
    close: () => sheet.show(false),
  };
}
