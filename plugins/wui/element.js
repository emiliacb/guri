/** Text always goes in as text, never as HTML: whoever writes in a channel could write a script. */
export function element(tag, className = "", ...children) {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...children);
  return node;
}

/** Something to click. `act` says what it does to who attends the clicks of its region. */
export const button = (act, className, ...children) => Object.assign(element("button", className, ...children), { type: "button", act });

/** A button that only shows an icon, with its name for who does not see it. */
export const named = (node, name) => Object.assign(node, { ariaLabel: name });

/** Hides a node, or writes in it, only if that changes something: Chrome gives the style again also to what stays the same. */
export function hide(node, is) { if (node.hidden !== is) node.hidden = is; }
export function say(node, text) { if (node.textContent !== String(text)) node.textContent = text; }

export const capital = (text) => text.replace(/^./u, (letter) => letter.toUpperCase());
