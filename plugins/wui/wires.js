/** The lines of a map from the gateway to each computer, drawn again when they move. */
const NS = "http://www.w3.org/2000/svg";
const AIR = 8; // between a line and the box that it goes by

export function wires(map) {
  const svg = document.createElementNS(NS, "svg");
  const path = svg.appendChild(document.createElementNS(NS, "path"));
  svg.setAttribute("aria-hidden", "true");
  const observer = new ResizeObserver(() => {
    const [root] = map.lastChild.children;
    if (!root) return;
    const from = root.firstChild;
    const bus = from.offsetTop + from.offsetHeight + AIR;
    path.setAttribute("d", [...root.lastChild.children].map(({ offsetLeft: left, offsetTop: top }) =>
      `M${left + 3 * AIR} ${bus - AIR}V${bus}H${left - AIR}V${top + 20}H${left}`).join(""));
  });
  observer.observe(map);
  return svg;
}
