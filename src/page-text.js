/** The text of a page of a wiki, and what is said below it. The browser loads this file too. */
import { pathsOf } from "./links.js";
import { when } from "./thread.js";
import { readView } from "./view.js";
import { shownName } from "./who.js";

/** What is said below the text of a page: who edited it last, and who verified it after. */
export function aboutOf(app, { changed, verified }) {
  if (!changed) return "";
  const [edited, checked] = [changed, verified].map((one) => one && `by ${shownName(app, one.by, one.at)}, ${when(one.at)}`);
  const isSame = verified?.at === changed.at && verified.by === changed.by;
  return [isSame ? `Edited and verified ${checked}` : `Edited ${edited}`, !isSame && checked && `Verified ${checked}`, verified?.until < Date.now() && "Verification expired"].filter(Boolean).join(" · ");
}

/** The text of a page, as a message that anybody can change: what saves it is another path, and there is something to change before it is written. */
export function textOf(app, path, { channel, title, body: { text, images, from }, changed }) {
  const input = { channel };
  return {
    id: `page ${channel}`, channel, title, author: changed?.by ?? app.state.person, content: { text, images, quiet: true }, edited: { versions: from, author: changed?.by },
    save: (now, over) => app.call(pathsOf(app, path).save, { ...input, text: now, from: over }),
    last: async () => textOf(app, path, readView(await app.call(path, input)).page),
  };
}
