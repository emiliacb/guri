/** Whether the page and the window are the same picture, one element at a time: each word, each icon and each box. The browser runs these, because it reads the pictures and knows what is in each place. */

/**
 * How many device pixels can differ in each element, of two for each point. They are the most that a real run has, and not 0 because Chrome and Rune do not draw the edges the same: a letter begins at a fraction of a pixel that each one rounds (`word`, and so any element can be one pixel away), and the shadow of a menu ends in another step of grey over the avatar that is below it (`box`).
 */
export const LIMITS = { word: 2, icon: 0, box: 10 };

/** The same while something grows or fades: a line that is between two pixels, as the one below the icon of the wiki, which is 14 wide, goes to one or to the other. */
export const MOVING = { word: 8, icon: 14, box: 26 };

/** How far a color can be, of 255, from all that the other has there and beside: in a letter or an icon, whose edges are of many greys, and in the rest. With 44 the end of a shadow is 30 pixels, and with 5 a dialog that fades is 209. */
const COLORS = { edge: 48, plain: 6 };

/** Only while something closes after a click in it: the page forgets the mouse at once, and the window when it is gone. */
export const CLOSING = { why: "what closes keeps the look that the mouse gave it", at: ".dialog .button, .toast button", around: 1, limit: 5200 };

/**
 * What cannot be the same, and why. What is moved `by` some points is compared once it is moved back, and the rest has a `limit` of its own for its box, but not for its words, or also `around` it if nothing can be under the mouse there.
 * @type {{ why: string, at: string, by?: number, limit?: number, around?: number }[]}
 */
export const KNOWN = [
  { why: "the buttons of the window are before the name of the left sidebar", at: "#left .top", by: 62 },
  { why: "the buttons of the window are before the title of the settings", at: ".sections .top", by: 70 },
  { why: "what is chosen of a password is as tall as its dots in the page, and as its line in the window", at: "input[type=password]", limit: 1161 },
  { why: "the window takes away the space before the dots of a text that is cut", at: ".entry b, #recent .said, .option small", limit: 93 },
  { why: "the list of places begins between two device pixels, and each one takes another", at: ".stays ui-command", limit: 420 },
  { why: "what is picked of a line goes to the end of its last space in the page, and only to half of it in the window", at: ".body p", limit: 368 },
  { why: "what is picked in the name over the field is as tall as its letters in the page, and as its line in the window", at: ".over ui-command", limit: 335 },
  { why: "the field of a long text is in one of the boxes below, with its glow", at: ".setting.writing", around: 4, limit: 160 },
  { why: "the boxes of the settings, in the middle of the window, begin between two device pixels, and each one takes another, which is seen in their corners", at: ".settings", around: 2, limit: 185 },
  { why: "the same boxes, behind what is asked", at: ".backdrop", limit: 63 },
  { why: "a menu is where the mouse is, between two device pixels, and each one takes another", at: ".menu", limit: 22 },
  { why: "a dialog is in the middle of the window, and its buttons begin between two device pixels", at: ".dialog .button", limit: 39 },
  { why: "a hint is in a whole device pixel in the window, and between two of them in the page", at: ".tooltip", around: 1, limit: 540 },
];

/** Every word, icon and box that is seen, with its place. */
export function elements() {
  const found = [];
  /** What is dark behind a dialog is seen through it. */
  const seen = (node, { x, y, width, height }) => [0.1, 0.5, 0.9].every((part) => {
    const top = document.elementsFromPoint(x + width * part, y + height / 2).find((one) => !one.matches(".backdrop, ui-dialog-backdrop, ui-dialog-viewport"));
    return top && (top.contains(node) || node.contains(top));
  });
  const clipped = (node, { left, top, right, bottom }) => {
    for (let one = node; one && one !== document.body; one = one.parentElement) {
      const { overflow, position } = getComputedStyle(one);
      const box = one.getBoundingClientRect();
      if (overflow !== "visible") [left, top, right, bottom] = [Math.max(left, box.left), Math.max(top, box.top), Math.min(right, box.right), Math.min(bottom, box.bottom)];
      if (position === "fixed") break; // a menu inside another is not cut by it
    }
    return { x: left, y: top, width: right - left, height: bottom - top };
  };
  const add = (kind, name, node, box) => {
    const { x, y, width, height } = clipped(node, box);
    if (width > 1 && height > 1 && node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) found.push({ kind, name, x, y, width, height, seen: seen(node, { x, y, width, height }) });
  };
  /** Where the dots of a text that is cut begin: what is there is of its box, and not a word. */
  const endOf = (node) => {
    for (let one = node; one; one = one.parentElement) {
      const { textOverflow, fontSize } = getComputedStyle(one);
      if (textOverflow === "ellipsis" && one.scrollWidth > one.clientWidth) return one.getBoundingClientRect().right - parseFloat(fontSize);
    }
    return Infinity;
  };
  const words = (text, node) => {
    const end = endOf(node);
    for (const { 0: word, index } of text.data.matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(text, index);
      range.setEnd(text, index + word.length);
      for (const { left, top, right, bottom } of range.getClientRects()) add("word", word, node, { left, top, right: Math.min(right, end), bottom });
    }
  };
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) words(texts.currentNode, texts.currentNode.parentElement);
  // The page does not say where the words of a field are, so another node with the same text is put in its place for a moment.
  for (const node of document.querySelectorAll("input, textarea")) {
    const { x, y, width, height } = node.getBoundingClientRect();
    const copy = document.createElement("div");
    const styles = getComputedStyle(node);
    for (const name of ["font", "letterSpacing", "lineHeight", "padding", "border", "boxSizing", "textAlign"]) copy.style[name] = styles[name];
    Object.assign(copy.style, { position: "fixed", left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px`, whiteSpace: node.localName === "input" ? "pre" : "pre-wrap", overflowWrap: "break-word", visibility: "hidden", ...(node.localName === "input" && { lineHeight: `${height - parseFloat(styles.paddingTop) - parseFloat(styles.paddingBottom) - 2 * parseFloat(styles.borderTopWidth)}px` }) });
    copy.textContent = node.value || node.placeholder;
    document.body.append(copy);
    if (copy.firstChild && node.type !== "password") words(copy.firstChild, node);
    copy.remove();
  }
  for (const node of document.querySelectorAll(".icon, ui-menu-item-indicator, .avatar, .pulse, .news, img")) add("icon", node.closest("[aria-label]")?.ariaLabel ?? node.parentElement.innerText?.slice(0, 30), node, node.getBoundingClientRect());
  return found;
}

/** @param {{ data: Uint8ClampedArray, width: number, height: number }[]} pictures of the page and of the window @param {any[]} known @returns {any[]} what differs in each element */
export function differences([page, window], found, known, few, colors) {
  const special = known.filter(({ limit }) => limit);
  const around = special.filter(({ around }) => around).flatMap((one) => [...document.querySelectorAll(one.at)].filter((node) => node.checkVisibility()).map((node) => [one, node.getBoundingClientRect()]));
  const knownOf = (node, x, y) => around.find(([{ around }, box]) => x > box.left - around && x < box.right + around && y > box.top - around && y < box.bottom + around)?.[0] ?? special.find(({ at }) => node?.closest(at));
  const { width, height } = page;
  const theirs = window.data.slice();
  for (const { x, y, width: wide, height: tall, by } of known.filter(({ by }) => by).flatMap(({ at, by }) => [...document.querySelectorAll(at)].filter((one) => one.checkVisibility()).map((one) => {
    const { x, y, width, height } = one.getBoundingClientRect();
    return { x: x * 2, y: y * 2, width: width * 2, height: height * 2, by: by * 2 };
  }))) for (let row = y; row < y + tall; row++) for (let at = x; at < x + wide; at++) {
    const from = (row * width + Math.min(at + by, x + wide - 1)) * 4;
    for (let color = 0; color < 3; color++) theirs[(row * width + at) * 4 + color] = window.data[from + color];
  }
  const far = (a, b) => Math.max(Math.abs(page.data[a] - theirs[b]), Math.abs(page.data[a + 1] - theirs[b + 1]), Math.abs(page.data[a + 2] - theirs[b + 2]));
  const beside = [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((x) => (y * width + x) * 4));
  /** Whether one of the two is darker, lighter or of another color there than all that the other has there and beside: the edges of the letters are never the same, but a line, a color or a letter is. */
  const differs = (i, step, limit) => [0, 1, 2].some((color) => [[page.data, i, theirs, i + step], [theirs, i + step, page.data, i]].some(([one, at, other, center]) => {
    let [low, high] = [255, 0];
    for (const side of beside) {
      const now = other[center + side + color];
      if (now < low) low = now;
      if (now > high) high = now;
    }
    return one[at + color] < low - limit || one[at + color] > high + limit;
  }));
  const used = new Uint8Array(width * height); // 1 is of an element, and 2 of one that something hides a part of, whose letters are as they are too
  const said = [];
  for (const one of found) {
    const [left, top, right, bottom] = [one.x, one.y, one.x + one.width, one.y + one.height].map((side, i) => Math.min(Math[i < 2 ? "floor" : "ceil"](side * 2), i % 2 ? height - 4 : width - 4));
    if (!one.seen) {
      for (let row = top; row < bottom; row++) for (let at = left; at < right; at++) used[row * width + at] ||= 2;
      continue;
    }
    let best = { sum: Infinity, x: 0, y: 0 };
    let count = Infinity;
    for (const reach of [1, 3]) { // a thin line fits far away too, so what is well where it is does not look there
      for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) {
        let sum = (Math.abs(x) + Math.abs(y)) * 20;
        for (let row = Math.max(top, 3); row < bottom && sum < best.sum; row++) for (let at = Math.max(left, 3); at < right; at++) {
          const i = (row * width + at) * 4;
          sum += far(i, i + (y * width + x) * 4);
        }
        if (sum < best.sum) best = { sum, x, y };
      }
      count = 0;
      for (let row = Math.max(top, 3); row < bottom; row++) for (let at = Math.max(left, 3); at < right; at++) {
        const i = row * width + at;
        used[i] = 1;
        if (differs(i * 4, (best.y * width + best.x) * 4, colors.edge)) count++;
      }
      if (count <= few) break;
    }
    said.push({ kind: one.kind, name: one.name, place: [left / 2, top / 2], moved: [best.x, best.y], count });
  }
  const boxes = new Map();
  for (let row = 1; row < height - 1; row++) for (let at = 1; at < width - 1; at++) {
    const i = row * width + at;
    if (used[i] === 1 || !differs(i * 4, 0, used[i] ? colors.edge : colors.plain)) continue;
    const node = document.elementFromPoint(at / 2, row / 2);
    const why = knownOf(node, at / 2, row / 2);
    const id = why ?? node;
    const box = boxes.get(id) ?? { kind: "box", ...why, name: node?.id || String(node?.className || node?.localName), place: [at / 2, row / 2], moved: [0, 0], count: 0 };
    box.count++;
    boxes.set(id, box);
  }
  return [...said, ...boxes.values()];
}

/** What fails. A point is two pixels, and an edge can be in either of them. */
export const failing = (all, limits = LIMITS) => all.filter(({ kind, count, moved, limit = 0 }) => count > Math.max(limit, limits[kind]) || moved.some((by) => Math.abs(by) > 1));

/** What the page has to run. */
export const compare = (pictures, known) => `(async (files, known) => {
  const read = async (file) => {
    const image = await createImageBitmap(new Blob([Uint8Array.fromBase64(file)]));
    const canvas = new OffscreenCanvas(image.width, image.height).getContext("2d");
    canvas.drawImage(image, 0, 0);
    return canvas.getImageData(0, 0, image.width, image.height);
  };
  return (${differences})(await Promise.all(files.map(read)), (${elements})(), known, ${LIMITS.word}, ${JSON.stringify(COLORS)});
})(...${JSON.stringify([pictures, known])})`;
