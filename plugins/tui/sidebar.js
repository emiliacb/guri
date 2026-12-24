/** How a sidebar is drawn. What there is in it, and what the keys do, is in createSidebars(). */
import { lineRow } from "./line.js";
import { paint, wrap } from "./markdown.js";
import { clean, fit, short } from "./text.js";

export const NEWS = "●"; // there is something new in what is not seen

const newText = (unseen, news, failed) => unseen ? `${unseen > 99 ? "99+" : unseen}${failed ? "!" : ""}${news ? NEWS : ""}` : news && NEWS;

/** The titles of the tabs in one row, from the first one that lets the current one be seen. */
function tabsRow(tabs, onBar, held, width) {
  const at = tabs.findIndex(({ current }) => current);
  const titles = tabs.map(({ title, current, news }) => ` ${short(clean(title), width - (held || news ? 6 : 4))}${news ? ` ${NEWS}` : ""}${current && held ? " ↔" : ""} `);
  let first = 0;
  while (first < at && Bun.stringWidth(titles.slice(first, at + 1).join("")) + (first ? 2 : 1) > width) first++;
  return fit(paint(90, first ? "‹" : "") + titles.slice(first).map((title, i) => paint(first + i !== at ? 90 : onBar ? 7 : 1, title)).join(""), width);
}

/** The tabs of a side, and one level of what it shows, below the name of the row it is in and grouped by status, with the current one in bold. `small` is what is written in a small field. */
export function sidebarRows({ tabs, onBar, note, failed, above, rows, bottom, current, chosen, held }, where, height, width, small) {
  const head = [
    ...(tabs.length ? [tabsRow(tabs, onBar, held && onBar, width - 1), paint(90, "─".repeat(width - 1))] : []),
    ...(above ? [paint(above.open ? 1 : 90, above.news ? `${fit(` ‹ ${clean(above.name)}`, width - 3)}${NEWS} ` : fit(` ‹ ${clean(above.name)}`, width - 1))] : []),
    ...(note ? wrap(clean(note), width - 3).map((row) => paint(failed ? 31 : 90, fit(` ${row}`, width - 1))) : []),
  ];
  const first = Math.max(0, (chosen < 0 ? current : chosen) - (height - head.length) + 1);
  const list = rows.slice(first).map(({ title, text, more, header, folded, count, pinned, key, naming, unseen, news, failed }, i) => {
    if (naming) return ` ${lineRow(small, width - 3, naming.hint)} `;
    const at = first + i;
    const mark = header ? `${folded ? "▸" : "▾"} ` : "";
    const end = at === chosen && held ? "↕" : header ? [newText(0, news), pinned && "•", key, count].filter(Boolean).join(" ") : [text && short(clean(text), Math.floor(width / 3)), newText(unseen, news, failed), more && "›"].filter(Boolean).join(" ");
    const row = `${fit(` ${mark}${clean(title)}`, width - 3 - Bun.stringWidth(end))} ${end} `;
    return paint(at === chosen ? 7 : at === current ? 1 : header ? 36 : unseen || news ? 39 : 90, row);
  });
  const all = [...head, ...list];
  const space = Array(Math.max(0, height - all.length)).fill(" ".repeat(width - 1));
  if (bottom >= 0 && space.length) all.splice(head.length + bottom, 0, ...space);
  return Array.from({ length: height }, (_, i) => {
    const row = all[i] ?? " ".repeat(width - 1);
    return where === "left" ? row + paint(90, "│") : paint(90, "│") + row;
  });
}
