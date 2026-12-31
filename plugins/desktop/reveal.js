/** What the arrows choose is always seen: it asks the window to go there when it is another one. */
import { blockOf } from "guri/ui";
import { keyOf } from "./rows.js";

export function createReveal({ state, window, navigation, center, writer, menu, form }) {
  let reached; // what the arrows chose the last time
  let found = navigation.center.found();
  let only = "all"; // the agent whose work is seen
  const rows = []; // the ones of a long menu and of the titles of a page that were asked to be seen
  let stop; // the row of a sidebar that the arrows chose the last time

  function follow() {
    const { chosen: at } = navigation.drawer();
    const asked = navigation.question.shown();
    const answer = asked?.choices[asked.chosen]?.number;
    const next = at >= 0 ? `word ${at}` : String(center.seen() ?? (answer ? `answer ${answer}` : "")).replace("message", navigation.center.shown() ? "part" : "message");
    const [, kind, which] = /^(heading|block) (\S+)$/.exec(next) ?? [];
    const page = navigation.center.shown()?.page;
    const isWritten = kind && page?.mode !== "preview" && writer.isReady();
    if (found !== navigation.center.found()) window.send({ center: `around ${next}` });
    else if (next !== reached && next) window.send(!isWritten ? { [kind ? "top" : "reveal"]: next } : kind === "heading" ? { heading: Number(which) } : { line: (blockOf(writer.text(), which) ?? blockOf(page.body.text, which))?.at });
    [reached, found] = [next, navigation.center.found()];
    const agent = state.only ?? "all";
    if (agent !== only) window.send({ reveal: `agent ${only = agent}` });
    for (const [i, row] of [menu.seen(), center.titleRow(), form.seen()].entries()) {
      if (row && row !== rows[i]) window.send({ reveal: row });
      rows[i] = row;
    }
    const focused = navigation.focused();
    const row = focused?.rows[focused.chosen];
    const key = row && !row.naming ? row.apart === "part" ? row.id : keyOf(row) : undefined;
    if (key && key !== stop) window.send({ reveal: key });
    stop = key;
  }

  return {
    follow,
    /** What is taken as seen already, or nothing to go to it again. */
    reach(key) { reached = key; },
  };
}
