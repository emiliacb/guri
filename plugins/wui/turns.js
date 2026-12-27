/** A message of a person stays at the top of the conversation while what follows it is read, and the next one pushes it out. */

const TALL = 0.7; // of the screen: a longer one is read to its end before it turns small
const BELOW = 10; // pixels under the one line that stays, as much as is over its name
const PICTURE = 44; // pixels, the height of one that stays

const STATES = ["tall", "cut", "moves", "worded"]; // what read() finds of a message that stays

export const isAsked = (message) => Boolean(message?.person && !message.content.child);

/** Puts these children in a node, in this order, and no others. */
function lay(parent, children) {
  const kept = new Set(children); // what leaves goes first, or all that is after it would be put again, and lose its focus
  for (const child of [...parent.children]) if (!kept.has(child)) child.remove();
  let at = parent.firstElementChild;
  for (const child of children) {
    if (child === at) at = at.nextElementSibling;
    else parent.insertBefore(child, at);
  }
}

const lineOf = (node) => parseFloat(getComputedStyle(node).lineHeight) || 23;

/** How high the first line of a text is, which is what stays of it. */
function firstLine(first, text) {
  if (first?.matches(".picture, .sticker")) return Math.min(first.offsetHeight, PICTURE);
  const row = first?.querySelector("tr");
  if (row) return row.offsetHeight;
  const code = first?.querySelector("pre");
  return code ? code.offsetTop - first.offsetTop + parseFloat(getComputedStyle(code).paddingTop) + lineOf(code) : lineOf(first ?? text);
}

/** Where the "…" goes: after the first line of the words. */
function endOfLine(first, text, body) {
  if (first?.matches(".picture, .sticker")) return first.offsetWidth * Math.min(1, PICTURE / first.offsetHeight);
  if (first?.matches(".code, .wide")) return first.offsetWidth; // at its right, and not over what it says
  const words = document.createTreeWalker(text, NodeFilter.SHOW_TEXT, (node) => node.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP).nextNode();
  if (!words) return 0;
  const range = document.createRange();
  range.selectNodeContents(words);
  return (range.getClientRects()[0]?.right ?? 0) - body.getBoundingClientRect().left;
}

/**
 * @param {HTMLElement} scroll
 * @param {HTMLElement} messages only this puts things in it
 */
export function createTurns(scroll, messages) {
  const sections = new Map(); // by the key of its first child
  let known = new Map(); // the children, by their key, which can go from one section to another
  let near = [];

  /** What has to be written in a message that stays, read from it. */
  function read(node) {
    if (!node.offsetHeight || node.querySelector(".body.writing")) return; // what it says is not on the screen while it is changed
    const [, body] = node.children;
    const [who, quoted] = body.children;
    const text = body.querySelector(".text");
    const first = text.firstElementChild;
    const picture = first?.matches(".picture, .sticker");
    const head = node.classList.contains("again") ? who.offsetHeight : 0;
    const quote = quoted.hidden ? 0 : text.offsetTop - quoted.offsetTop;
    const preview = first?.firstChild instanceof Element && first.firstChild.matches("a.preview") ? first.firstChild : undefined; // its words stay, and not what it shows
    const line = preview ? lineOf(first) : firstLine(first, text);
    const full = node.offsetHeight;
    const small = body.offsetTop + text.offsetTop - quote + head + line + BELOW;
    const cut = Math.max(0, full - small);
    const px = Object.entries({ small, cut, over: Math.max(0, small - full), lift: head - quote, line: text.offsetTop + line, row: line, end: preview ? 0 : endOfLine(first, text, body) }).map(([name, value]) => [`stay-${name}`, `${value}px`]);
    const values = [...px, ["stay-scale", picture ? line / first.offsetHeight : 1], ["stay-back", first?.matches(".code") ? "var(--raised)" : "var(--back)"]];
    return { node, cut, values, full, words: preview?.dataset.words, more: full + head - small + BELOW > 2 };
  }

  /** Chrome keeps where a scroll animation began and ended when only its sizes change, so it is made again. */
  function restart(section) {
    section.classList.remove("near");
    getComputedStyle(section.firstElementChild.lastElementChild).animationName; // the change of class is seen only if the style is read
    section.classList.add("near");
  }

  /** All are read before one is written, or each would make the browser lay out the page again. */
  function measure(nodes) {
    for (const { node, cut, values, full, words, more } of nodes.map(read).filter(Boolean)) {
      for (const [name, value] of values) node.style.setProperty(`--${name}`, value);
      if (node.cut !== cut && node.parentElement.classList.contains("near")) restart(node.parentElement);
      Object.assign(node, { cut, full });
      node.kept = [isTall(node) && "tall", more && "cut", cut > 0 && "moves", words !== undefined && "worded"]; // cut: there is more than what stays
      if (words !== undefined) node.children[1].dataset.words = words;
      for (const name of STATES) node.classList.toggle(name, node.kept.includes(name));
    }
  }

  const isTall = (node) => node.full > scroll.clientHeight * TALL && node.cut > 0;

  const sizes = new ResizeObserver((entries) => {
    measure(entries.map(({ target }) => target));
    follow();
  });

  /** The one that is at the top now, if the screen starts inside its section. */
  function follow() {
    const top = scroll.getBoundingClientRect().top;
    const all = messages.children;
    let low = 0;
    for (let high = all.length; low < high;) {
      const middle = (low + high) >> 1;
      if (all[middle].getBoundingClientRect().top < top - 0.5) low = middle + 1;
      else high = middle;
    }
    const next = [all[low - 2], all[low - 1], all[low]].filter(Boolean);
    for (const section of near) {
      if (next.includes(section)) continue;
      section.classList.remove("near");
      section.firstElementChild?.classList.remove("stuck");
    }
    for (const section of next) section.classList.add("near");
    near = next;
    let held;
    for (const section of next) {
      const node = section.firstElementChild;
      const past = top - section.getBoundingClientRect().top;
      const stays = node.classList.contains("asked") && past > 0.5 && !node.querySelector(".body.writing");
      node.classList.toggle("stuck", stays && past >= node.cut - 0.5);
      if (stays && section === all[low - 1] && (past >= node.cut || !node.classList.contains("tall"))) held = node;
    }
    scroll.classList.toggle("held", Boolean(held));
    scroll.style.scrollPaddingTop = held ? held.style.getPropertyValue("--stay-small") : "";
  }

  return {
    follow,
    /** The screen changed its height, and so which ones are longer than it. All else is measured when a message changes its size. */
    resized() {
      const changed = [...known.values()].filter((node) => node.kept && Boolean(node.kept[0]) !== isTall(node));
      for (const node of changed) {
        node.kept[0] = isTall(node) && "tall";
        node.classList.toggle("tall", Boolean(node.kept[0]));
        if (node.parentElement.classList.contains("near")) restart(node.parentElement);
      }
    },
    /** @param {any[]} blocks @param {{ make: (block: any) => HTMLElement, update: (node: HTMLElement, block: any) => void }} how */
    draw(blocks, { make, update }) {
      const focused = messages.contains(document.activeElement) ? document.activeElement : null;
      const next = new Map();
      const turns = [];
      const changed = [];
      for (const block of blocks) {
        const node = known.get(block.key) ?? make(block);
        next.set(block.key, node);
        const before = node.textContent;
        update(node, block);
        if (node.cut !== undefined && node.textContent !== before) changed.push(node);
        const asked = block.type === "message" && isAsked(block.message);
        node.classList.toggle("asked", asked);
        for (const name of STATES) node.classList.toggle(name, Boolean(asked && node.kept?.includes(name))); // update() writes the classes anew
        if (asked) sizes.observe(node);
        else sizes.unobserve(node);
        if (asked || !turns.length) turns.push({ key: block.key, nodes: [] });
        turns.at(-1).nodes.push(node);
      }
      for (const [key, node] of known) if (!next.has(key)) sizes.unobserve(node);
      known = next;
      const drawn = turns.map(({ key, nodes }) => {
        if (!sections.has(key)) sections.set(key, Object.assign(document.createElement("section"), { className: "exchange" }));
        lay(sections.get(key), nodes);
        return sections.get(key);
      });
      lay(messages, drawn);
      // A field can change its section, when the message that heads it is deleted, and a node that moves loses the focus.
      if (focused && document.activeElement !== focused && focused.isConnected) focused.focus({ preventScroll: true });
      measure(changed);
      for (const [key, section] of sections) if (!section.parentElement) sections.delete(key);
    },
    /** As scrollIntoView(), also for one that is stuck at the top, which the browser takes to be in view. */
    reveal(node, block) {
      if (!node?.classList.contains("asked")) {
        // The room for the one that stays is the one of where it goes, and not of where the screen is.
        const asked = node?.closest(".exchange")?.firstElementChild;
        scroll.style.scrollPaddingTop = asked?.classList.contains("asked") ? asked.style.getPropertyValue("--stay-small") : "";
        return node?.scrollIntoView({ block });
      }
      const top = node.parentElement.getBoundingClientRect().top - scroll.getBoundingClientRect().top;
      const under = top + node.offsetHeight - scroll.clientHeight;
      if (block === "center") scroll.scrollTop += top - Math.max(0, (scroll.clientHeight - node.offsetHeight) / 2);
      else if (top < 0) scroll.scrollTop += top;
      else if (under > 0) scroll.scrollTop += Math.min(top, under);
    },
  };
}
