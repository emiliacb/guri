/** The bars that give a format to what is written: one with all of them for a page, and a short one over what is selected in a message. Rubric does what the buttons say. */
import { FORMATS, REST, SHORT, kindsOf } from "/ui.js";
import { button, element, named } from "./element.js";
import { arrow, icon } from "./icon.js";
import { openMenu } from "./menu.js";
import { phone } from "./phone.js";
import { mainKey } from "./shortcuts.js";
import { withHint } from "./tooltip.js";

const AWAY = 8; // pixels between the bar and what is selected, and the sides of the window
const touch = matchMedia("(pointer: coarse)");

/**
 * @typedef {{ format: (name: string) => void, now: () => string[], focus: () => void }} Field `now` gives what all that is selected has, and `focus` gives the keys back to it as it was
 */

/**
 * @param {Field} field
 * @param {string} look a class
 * @param {(bar: { tool: (format: any) => Element, menu: (from: Element, title: string, groups: any[][]) => void }) => Element[][]} groups what is in it
 */
function createBar(field, look, groups) {
  const tools = [];
  const row = element("div", "formats");
  const node = Object.assign(element("div", `format-bar ${look}`, row), { role: "toolbar", ariaLabel: "Format" });

  function give(name) {
    field.focus();
    field.format(name);
  }

  function tool(format) {
    const { name, title, image, key } = format;
    const one = button("format", "icon-button", icon(image, { size: 17 }));
    one.addEventListener("click", () => {
      if (document.activeElement === one) field.format(name); // the arrows go on from it
      else give(name);
    });
    const node = withHint(one, title, key && mainKey(key));
    tools.push({ one, node, format });
    return node;
  }

  function menu(from, title, options) {
    const groups = options.map((group) => group.map(({ name, ...option }) => ({ ...option, run: () => give(name) })));
    openMenu(title, groups.map((group) => group.some(({ checked }) => checked) ? [{ inside: group, flat: true }] : group), from, { from, close: field.focus });
  }

  row.append(...groups({ tool, menu }).flatMap((group, i) => [...(i ? [element("span", "gap")] : []), ...group]));
  const all = [...row.querySelectorAll("button")];
  const reach = (chosen) => { for (const one of all) one.tabIndex = one === chosen ? 0 : -1; };
  reach(all[0]);
  node.addEventListener("mousedown", (event) => event.preventDefault()); // the keys and the selection stay in the field
  node.addEventListener("click", (event) => event.stopPropagation()); // or where there is no button it would leave the page
  node.addEventListener("focusin", ({ target }) => reach(target));
  node.addEventListener("keydown", (event) => {
    const { key, target } = event;
    const seen = all.filter((one) => one.checkVisibility());
    const at = seen.indexOf(target);
    const next = { ArrowLeft: seen.at(at - 1), ArrowRight: seen[(at + 1) % seen.length], Home: seen[0], End: seen.at(-1) }[key];
    if (key === "Escape") field.focus();
    else if (next) next.focus();
    else return;
    event.preventDefault();
    event.stopPropagation();
  });
  return {
    node,
    row,
    tools,
    menu,
    update() {
      const now = field.now();
      for (const { one, format } of tools) one.ariaPressed = String(now.includes(format.name));
      return now;
    },
  };
}

/** All of them, for a page. @param {Field} field */
export function createPageBar(field) {
  const kind = button("kind", "kind", element("span"), arrow(12));
  kind.setAttribute("aria-haspopup", "menu");
  const [headings, ...rest] = FORMATS;
  const more = button("more", "icon-button", icon("more", { size: 17 }));
  more.setAttribute("aria-haspopup", "menu");
  const last = named(more, "All the formats");
  const { node, row, tools, menu: openOf, update } = createBar(field, "page-bar", ({ tool, menu }) => {
    kind.addEventListener("click", () => menu(kind, "What this line is", [kindsOf(field.now())]));
    const groups = [[kind, ...headings.map(tool)], ...rest.map((group) => group.map(tool))];
    groups.at(-1).push(last);
    return groups;
  });
  let cut = []; // the ones at the end that have no room, which are in the menu of the last button
  more.addEventListener("click", () => openOf(more, "All the formats", [cut.map(({ format: { name, title, image, sign } }) => ({ name, title, image, key: sign }))]));

  /** Leaves all of them in one line. A phone has them in a line that is scrolled. */
  function fit() {
    for (const one of row.children) one.style.display = "";
    last.style.display = "none";
    cut = [];
    if (phone.matches || row.scrollWidth <= row.clientWidth) return;
    last.style.display = "";
    for (let i = row.children.length - 2; i > 0 && row.scrollWidth > row.clientWidth; i--) {
      const child = row.children[i];
      const tool = tools.find(({ node }) => node === child);
      if (tool?.one.checkVisibility()) cut.unshift(tool);
      child.style.display = "none";
      if (tool?.one.tabIndex === 0) [tool.one.tabIndex, kind.tabIndex] = [-1, 0]; // or Tab does not come in
    }
  }
  new ResizeObserver(fit).observe(row);

  return {
    node,
    update() {
      const { title } = kindsOf(update()).find(({ checked }) => checked);
      if (kind.firstChild.textContent !== title) kind.firstChild.textContent = title;
      kind.setAttribute("aria-label", `What this line is: ${title}`);
      fit();
    },
  };
}

/**
 * The short one, only while something is selected. A phone has all of them in the place of the buttons below the field, because the menu of the system is over what is selected.
 * @param {any} field what createDraft() gives
 */
export function followSelected(field) {
  let bar;
  let isOnPhone;
  let opened = false; // its menu, which has the keys
  let selecting = false;

  const own = {
    now: field.now,
    focus() {
      opened = false;
      field.focus({ preventScroll: true });
      update();
    },
    format(name) {
      field.format(name);
      update();
    },
  };

  function make() {
    isOnPhone = phone.matches;
    if (isOnPhone) return createBar(own, "phone-bar", ({ tool }) => FORMATS.map((group) => group.map(tool)));
    return createBar(own, "selected-bar", ({ tool, menu }) => {
      const more = button("more", "icon-button", icon("more", { size: 17 }));
      more.setAttribute("aria-haspopup", "menu");
      more.addEventListener("click", () => {
        opened = true;
        menu(more, "Format", REST.map((group) => group.map(({ name, title, image, sign }) => ({ name, title, image, key: sign }))));
      });
      return [SHORT.map(tool), [named(more, "All the formats")]];
    });
  }

  function place(node) {
    const area = document.getElementById("field").getBoundingClientRect();
    const seen = [...getSelection().getRangeAt(0).getClientRects()].filter(({ width, top, bottom }) => width > 1 && bottom > area.top && top < area.bottom);
    if (!seen.length) return node.classList.add("away");
    node.classList.remove("away");
    const [first, last] = [seen[0], seen.at(-1)];
    const over = Math.max(first.top, area.top) - node.offsetHeight - AWAY;
    const isBelow = touch.matches || over < AWAY;
    node.style.left = `${Math.max(AWAY, Math.min(first.left - AWAY, innerWidth - node.offsetWidth - AWAY))}px`;
    node.style.top = `${isBelow ? Math.min(last.bottom, area.bottom) + AWAY : over}px`;
    node.classList.toggle("below", isBelow);
  }

  function update() {
    if (opened) return;
    const hasKeys = field.has(document.activeElement) || bar?.node.contains(document.activeElement);
    if (!hasKeys || selecting || !field.canFormat() || field.selectionStart === field.selectionEnd) {
      bar?.node.remove();
      bar = undefined;
      return;
    }
    if (bar && isOnPhone !== phone.matches) {
      bar.node.remove();
      bar = undefined;
    }
    bar ??= make();
    if (!bar.node.isConnected) {
      if (isOnPhone) document.getElementById("where").append(bar.node);
      else document.getElementById("field").after(bar.node); // where Tab goes next
    }
    bar.update();
    if (!isOnPhone) place(bar.node);
  }

  for (const type of ["selectionchange", "focusin"]) document.addEventListener(type, update);
  addEventListener("pointerdown", ({ target }) => {
    selecting = field.has(target);
    if (selecting) update();
  });
  for (const type of ["pointerup", "pointercancel"]) addEventListener(type, () => {
    selecting = false;
    setTimeout(update); // the browser leaves a selection that is pressed only after this
  });
  addEventListener("scroll", update, { capture: true, passive: true });
  addEventListener("resize", update);
  return { update };
}
