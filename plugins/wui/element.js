/** Text always goes in as text, never as HTML: whoever writes in a channel could write a script. */
export function element(tag, className = "", ...children) {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...children);
  return node;
}
