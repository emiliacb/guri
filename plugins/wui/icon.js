/**
 * An icon of the folder icons/. It takes the color of the text around it, or `color`.
 * @param {string} name the file, without .svg
 * @param {{ size?: number, color?: string }} [look] `size` in pixels
 */
export function icon(name, { size = 14, color = "" } = {}) {
  const node = document.createElement("i");
  node.className = "icon";
  node.style.setProperty("--icon", `url("/plugins/wui/icons/${name}.svg")`);
  node.style.setProperty("--size", `${size}px`);
  node.style.color = color;
  return node;
}

/** The arrow of what opens in place or a menu: it points down, and page.css turns it up while that is open. */
export function arrow(size) {
  const node = icon("chevron-down", { size });
  node.classList.add("arrow");
  return node;
}
