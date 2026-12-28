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
 * Where a person is in the settings: the section that is open, the ones of the menu, which one of them is `lit`, and the one `above`, where the way back goes.
 * One that is gone, like plugins/dice when that plugin is turned off, leaves its place to the one before the /.
 * @param {import("./settings.js").Section[]} sections
 * @param {string} [name]
 * @param {boolean} [fromMenu] it was opened from there, so there is no other way back
 */
export function placeIn(sections, name, fromMenu) {
  const find = (one) => sections.find((section) => section.name === one);
  const found = find(name) ?? find(name?.split("/")[0]);
  const section = found ?? sections[0];
  const above = fromMenu && section?.part ? undefined : find(section?.under);
  return { listed: sections.filter(({ part }) => part), section, isKnown: Boolean(found), above, lit: section?.part ? section : above };
}

/**
 * @param {object} options
 * @param {any} options.app what createApp() gives
 * @param {() => void} options.redraw
 * @param {boolean} [options.terminal] whether it is one, which has options that no other screen can use
 * @param {boolean} [options.colors] whether it is painted with the ones that the person chose. Another one does not offer them
 */
export function createPanel({ app, redraw, terminal = false, colors = false }) {
  const usable = (options) => options.filter((one) => terminal || !one.terminal).map((one) => one.items ? { ...one, items: one.items.map((item) => ({ ...item, options: usable(item.options) })) } : one);
  let sections = [];
  let error = "";
  let stale = true;
  let asked; // the request that is on its way
  let live = { name: undefined, at: 0, timer: undefined, section: undefined }; // the section that is asked again while it is looked at

  /** Another change can arrive while it is asked for, and then what comes is already old. */
  function load() {
    stale = false;
    return asked = app.call("GET /settings").then((data) => {
      [sections, error] = [data.sections.filter(({ name }) => colors || name !== "colors").map((one) => one.name === live.name && live.section || { ...one, groups: one.groups.map((group) => ({ ...group, options: usable(group.options) })) }), ""];
      live.at = 0;
    }, ({ message }) => { error = message; })
      .then(() => { asked = undefined; redraw(); });
  }

  /** Asks again for one section, so what is measured only is while somebody looks at it. */
  function measure(name) {
    asked = app.call("GET /settings", { section: name }).then(({ sections: [found] }) => {
      [live.section, error] = [found, ""];
      sections = sections.map((one) => one.name === name && found || one);
    }, ({ message }) => { error = message; }).then(() => { [asked, live.at] = [undefined, Date.now()]; redraw(); });
  }

  app.onSettings = () => {
    stale = true;
    redraw();
  };

  return {
    /** @returns {{ sections: import("./settings.js").Section[], error: string, loading: boolean }} it is only asked for here, so while somebody sees it */
    read(open) {
      if (stale && !asked) load();
      const every = sections.find(({ name }) => name === open)?.live;
      if (every && !asked && !globalThis.document?.hidden) {
        if (live.name !== open) live = { name: open, at: 0, timer: live.timer, section: undefined };
        const wait = live.at + every - Date.now();
        if (wait <= 0) measure(open);
        else live.timer ??= setTimeout(() => {
          live.timer = undefined;
          redraw();
        }, wait);
      }
      return { sections, error, loading: Boolean(asked) && !live.at };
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
