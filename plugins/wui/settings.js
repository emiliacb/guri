/** The settings, in the place of the chat: the sections at the left, and the options of the one that is open. */
import { colorOf, createPanel, placeIn, tryColors, when } from "/ui.js";
import { avatar, paintAnimal } from "./avatar.js";
import { createChanges } from "./change.js";
import { button, element, named } from "./element.js";
import { arrow, icon } from "./icon.js";
import { keep } from "./keep.js";
import { optionNode, updateOption } from "./option.js";
import { phone } from "./phone.js";
import { signs } from "./shortcuts.js";

const ICONS = { machines: "computer", profile: "user", accounts: "link", notifications: "bell", shortcuts: "keyboard", colors: "drop", sidebars: "panel-left", team: "users", plugins: "plug", advanced: "sliders", encryption: "lock", errors: "code" };

/** The sections with a title over the ones that share it. */
const rowsOf = (sections) => sections.flatMap((section, i) => [...(section.part === sections[i - 1]?.part ? [] : [{ name: `part/${section.part}`, part: section.part }]), section]);

/** One of a list, which shows its own options when it is open, or goes to the section that has them. With only an action, that is seen without opening it. */
function itemOf({ name, title, help, color, at, to, options }, list) {
  const about = [help, at && when(at)].filter(Boolean).join(" · ");
  const [only] = options;
  if (options.length === 1 && only.type === "action") return { ...only, title, help: about };
  return { name: `${list}/${name}`, item: true, title, help: about, color, to, options };
}

/** The groups of a section, each one in a box, and each list in one of its own. */
const boxesOf = ({ title: section, groups }) => groups.flatMap(({ title, options }, group) => {
  const boxes = [];
  for (const option of options) {
    if (option.type === "list") boxes.push({ list: true, title: option.title === section ? "" : option.title, rows: option.items.map((item) => itemOf(item, option.name)) });
    else if (!boxes.length || boxes.at(-1).list) boxes.push({ title: boxes.length ? "" : title, rows: [option] });
    else boxes.at(-1).rows.push(option);
  }
  return boxes.map((box, i) => ({ ...box, key: `${group}/${i}` }));
});

/**
 * @param {object} options
 * @param {HTMLElement} options.node
 * @param {any} options.app
 * @param {() => void} options.redraw
 * @param {any} options.shortcuts what navigation.shortcuts has
 * @param {{ go: (section?: string) => void, leave: () => void, copy: (text: string) => Promise<boolean> }} options.on `copy` says whether it could
 */
export function createSettings({ node, app, redraw, shortcuts, on }) {
  const panel = createPanel({ app, redraw });
  const back = button("leave", "icon-button", icon("chevron-left", { size: 17 }));
  const list = element("div", "list");
  const menu = element("nav", "sections", element("div", "top", named(back, "Back to the conversation"), element("b", "", "Settings")), list);
  const problem = Object.assign(element("p", "problem"), { role: "alert" });
  const pages = element("div");
  const up = button("up", "icon-button", icon("chevron-left", { size: 17 }));
  const body = element("section", "page", element("div", "top", named(up, "All the settings"), element("b", "", "Settings")), problem, pages);

  const opened = new Set(); // the ones of a list, by name
  const changes = createChanges({ panel, shortcuts, copy: on.copy, tries: (colors) => tryColors(app, colors), say(text) {
    app.state.notice = text;
    redraw();
  } });
  let attends = false; // it takes the keys once there is something to give them to
  let above; // where the way back goes, when it is not out of the settings
  let fromMenu; // the section that was opened there
  let inside = false; // the address has a section. A narrow window shows only it, or only the list of them

  menu.ariaLabel = "Settings";
  node.append(menu, body, changes.files);

  function drawSections(sections, current) {
    keep(list, rowsOf(sections), {
      key: ({ name }) => name,
      make({ name, title, part, icon: own }) {
        if (name.startsWith("part/")) return element("div", "row plain", element("h2", "", part));
        const open = Object.assign(button("section", "open", element("span", "lead", icon(ICONS[name] ?? own ?? "sliders", { size: 15 })), element("span", "name", title)), { section: name });
        return element("div", "row channel", open);
      },
      update(row, { name }) {
        const isCurrent = name === current?.name;
        row.classList.toggle("current", isCurrent);
        row.firstChild.ariaCurrent = isCurrent ? "page" : null;
      },
    });
  }

  function itemNode({ title, to }) {
    const open = button(to ? "go" : "item", "setting", ...(to?.startsWith("@") ? [avatar(app, to)] : []), element("div", "", element("b", "", title)), element("span", "value"), to ? icon("chevron-right", { size: 15 }) : arrow(15));
    return element("div", "item-box", Object.assign(open, { to }), element("div", "inside-item"));
  }

  function updateItem(node, item) {
    const [open, inside] = node.children;
    const isOpen = opened.has(item.name);
    node.item = item;
    open.ariaExpanded = item.to ? null : String(isOpen);
    open.querySelector(".value").textContent = item.help;
    keep(inside, isOpen ? item.options : [], rows);
  }

  const withSigns = (row) => ({ ...row, keys: signs(shortcuts.textOf(row.value)), pair: row.pair && withSigns(row.pair) });
  const rows = {
    key: ({ name }) => name,
    make: (row) => row.item ? itemNode(row) : optionNode(...(row.type === "color" ? [element("span", "avatar big")] : row.type === "picture" ? [avatar(app, row.who, "big")] : [])),
    update(node, row) {
      if (row.item) return updateItem(node, row);
      const color = row.type === "color" && (row.value ?? colorOf(app, row.who));
      if (color) paintAnimal(node.firstChild, row.who, color);
      updateOption(node, row.type === "keys" ? withSigns(row) : color ? { ...row, color } : row);
    },
  };

  function drawSection(page, section) {
    page.children[1].textContent = section.help;
    keep(page.children[2], boxesOf(section), {
      key: ({ key }) => key,
      make: () => element("section", "", element("h2"), element("div", "settings")),
      update(box, { title, rows: inBox }) {
        const [heading, inside] = box.children;
        heading.textContent = title ?? "";
        heading.hidden = !title;
        keep(inside, inBox, rows);
      },
    });
  }

  /** What was pressed goes away with its section, so the keys go to the one that opens. */
  function goTo(name) {
    [attends, fromMenu] = [true, undefined];
    on.go(name);
  }

  /** One change of an option at a time. Then the keys go back to where they were. */
  async function change(act, pressed) {
    const row = pressed.closest(".setting");
    const box = pressed.closest(".node")?.dataset.box; // the drawing is made again while it is asked
    if (row.busy) return;
    row.busy = true;
    await changes[act](pressed.option ?? row.option, act === "pick" ? pressed.choice : pressed, row);
    await changes.show();
    row.busy = false;
    if (node.hidden || node.contains(document.activeElement)) return;
    const drawn = box && node.querySelector(`.node[data-box="${CSS.escape(box)}"]`);
    const [first, ...rest] = pressed.isConnected ? [pressed] : drawn ? [drawn.querySelector(".settings.more button") ?? drawn.querySelector("button")] : row.querySelectorAll(".control button"); // the ones there were can be new
    (rest.find((one) => one.act === act) ?? first)?.focus();
  }

  node.addEventListener("click", ({ target }) => {
    const pressed = target.closest("button");
    const { act } = pressed ?? {};
    if (act === "leave" || act === "up") api.escape();
    else if (act === "section") {
      app.state.notice = "";
      on.go(fromMenu = pressed.section);
    } else if (act === "go") goTo(pressed.to);
    else if (act === "switch" && pressed.closest(".setting").option.opens) goTo(pressed.closest(".setting").option.to);
    else if (act === "item") {
      const { name } = pressed.parentNode.item;
      if (!opened.delete(name)) opened.add(name);
      redraw();
    } else if (changes[act]) void change(act, pressed);
  });
  node.addEventListener("submit", (event) => {
    if (!event.target.matches(".line")) return;
    event.preventDefault();
    void change("line", event.target.querySelector("input"));
  });

  node.addEventListener("keydown", (event) => {
    const { key, target, altKey, ctrlKey, metaKey } = event;
    if (altKey || ctrlKey || metaKey || !key.startsWith("Arrow") || target.closest("input, textarea")) return;
    const isList = list.contains(target);
    const all = [...(isList ? list : pages).querySelectorAll("a, button, input, textarea")].filter((one) => one.checkVisibility());
    const at = all.indexOf(target);
    const next = key === "ArrowRight" && isList ? pages.querySelector("button, input")
      : key === "ArrowLeft" && !isList && !target.matches(".dot-choice, .look-choice") ? list.querySelector(".current button")
        : key === "ArrowUp" || key === "ArrowDown" || target.matches(".dot-choice, .look-choice") ? all.at((at + (["ArrowUp", "ArrowLeft"].includes(key) ? -1 : 1)) % all.length) : undefined;
    if (!next) return;
    event.preventDefault();
    next.focus();
    if (isList && next.act === "section") on.go(fromMenu = next.section);
  });

  const api = {
    /** @param {string} [name] the section that the address says. Without one, the first */
    update(name) {
      const { sections: all, error } = panel.read(name);
      const sections = phone.matches ? all.filter((one) => one.name !== "shortcuts") : all;
      const { listed, section, isKnown, above: before, lit } = placeIn(sections, name, name === fromMenu);
      above = before;
      inside = Boolean(name);
      node.classList.toggle("inside", inside);
      if (name && !isKnown && sections.length) {
        app.state.notice = `there are no settings called ${name}`;
        on.go(section.name);
      }
      problem.textContent = error;
      body.classList.toggle("under", Boolean(above));
      named(up, above ? `Back to ${above.title}` : "All the settings");
      up.nextSibling.textContent = above?.title ?? "Settings";
      drawSections(listed, lit);
      const isOther = pages.firstChild?.section !== section?.name;
      keep(pages, section ? [section] : [], { key: (one) => one.name, make: ({ name, title }) => Object.assign(element("article", "", element("h1", "", title), element("p", "quiet"), element("div")), { section: name }), update: drawSection });
      if (isOther) body.scrollTop = 0;
      if (attends && section) api.focus();
      document.title = `${section?.title ?? "Settings"} · ${app.name ?? "guri"}`;
    },
    /** Gives it the keys, on the section that is open. */
    focus() {
      const current = [...list.querySelectorAll(".current button"), up].find((one) => one.checkVisibility());
      attends = !current;
      (current ?? back).focus({ preventScroll: true });
    },
    /** One step back: out of what is open in a list, then to the section that this one is under, then to the sections in a narrow window, and then to the conversation. */
    escape() {
      const box = document.activeElement?.closest(".inside-item")?.parentNode;
      if (box) {
        box.firstChild.click();
        box.firstChild.focus();
        return;
      }
      app.state.notice = "";
      if (above) goTo(above.name);
      else if (inside && up.checkVisibility()) on.go();
      else on.leave();
    },
  };
  return api;
}
