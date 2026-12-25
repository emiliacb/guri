/**
 * What every screen does the same way with the settings: it has what GET /settings gives, asks for it again when something changed, and
 * changes an option. How each type is drawn is of each screen. The browser loads this file too.
 */

export const isLink = (text) => /^https?:\/\/\S+$/.test(text);

/** What a change answers, without what is shown below it, to open or to copy, if a sentence ends with it. */
export function saidApart(text, shown) {
  const [before, after, ...more] = text.split(shown);
  const says = before.trimEnd();
  return says.endsWith(":") && !more.length ? `${says.slice(0, -1)}.${after.replace(/^\./, "")}` : text;
}

/**
 * @param {object} options
 * @param {any} options.app what createApp() gives
 * @param {() => void} options.redraw
 */
export function createPanel({ app, redraw }) {
  let sections = [];
  let error = "";
  let stale = true;
  let asked; // the request that is on its way

  /** Another change can arrive while it is asked for, and then what comes is already old. */
  function load() {
    stale = false;
    return asked = app.call("GET /settings").then((data) => { [sections, error] = [data.sections, ""]; }, ({ message }) => { error = message; })
      .then(() => { asked = undefined; redraw(); });
  }

  app.onSettings = () => {
    stale = true;
    redraw();
  };

  return {
    /** @returns {{ sections: import("./settings.js").Section[], error: string, loading: boolean }} it is only asked for here, so while somebody sees it */
    read() {
      if (stale && !asked) load();
      return { sections, error, loading: Boolean(asked) };
    },
    /**
     * Asks for what a change says. It throws what the gateway says that is wrong.
     * @param {import("./settings.js").Change} change
     * @param {any} [given] the new value, or an object with the ones of the fields
     * @param {{ show: Function, signal: AbortSignal }} [on] for a way to log in, which goes on in the browser, as app.goOut() takes it
     * @returns {Promise<{ text?: string, copy?: string }>} once the options have what changed
     */
    async change({ path, input, field }, given, on) {
      const all = { ...input, ...(field ? { [field]: given } : given) };
      const answer = await (app.goOut && app.ways.some((way) => way.path === path) ? app.goOut(path, all, on) : app.call(path, all));
      await asked;
      await load();
      return answer;
    },
  };
}
