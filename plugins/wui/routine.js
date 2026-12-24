/** A routine: what is asked again and again. It has a page of its own, because it is not a message of a person. */
import { avatar } from "./avatar.js";
import { questionDialog } from "./dialog.js";
import { button, element } from "./element.js";
import { icon } from "./icon.js";
import { isNew } from "./keep.js";

export const ROUTINES = "GET /routines"; // the view of the plugin with them
const UNITS = { m: "minute", h: "hour", d: "day", w: "week" };

/** What a row of the view says. The gateway gives the times as a text, so what does not fit is left as it came. */
export function readRoutine({ id, title, text = "" }) {
  const [, every, state] = text.match(/^(\S+) · (.+)$/) ?? [];
  const [, count, unit] = every?.match(/^(\d+)([mhdw])$/) ?? [];
  const [, day, hour] = state?.match(/^next (\S+) (\S+) UTC/) ?? [];
  const at = day && new Date(`${day}T${hour}Z`);
  const next = at && at.toLocaleString("en-GB", { year: at.getFullYear() === new Date().getFullYear() ? undefined : "numeric", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const [, bot, asks] = title.match(/^@(\S+) (.+)$/) ?? [undefined, undefined, title];
  return { id, bot, asks, often: unit ? count === "1" ? `Every ${UNITS[unit]}` : `Every ${count} ${UNITS[unit]}s` : every === "once" ? "Once" : text, next: next ? `next ${next}` : state ?? "" };
}

/** Only the ones that are still written: the view also has the channels that they opened. */
export const isRoutine = ({ view, id, header }) => view === ROUTINES && !header && typeof id === "number";

/** The id of the routine that a message is, or that wrote it. */
export const routineOf = ({ id, content }) => content.routine ?? (content.first ? id : undefined);

export const clock = (size = "") => element("span", `clock ${size}`, icon("clock", { size: size ? 20 : 15 }));

function option(title, text, ...control) {
  return element("div", "setting", element("div", "", element("b", "", title), ...(text ? [element("p", "", text)] : [])), ...control);
}

/**
 * @param {HTMLElement} node
 * @param {any} app
 * @param {any} navigation
 * @param {{ leave: () => void, close: () => void }} on
 */
export function createRoutinePage(node, app, navigation, on) {
  let shown;

  function stop(id) {
    const dialog = questionDialog([{ title: "Stop it", help: "Stop this routine? It will not be written again." }, { title: "Cancel" }], async (no) => {
      dialog.api.close();
      on.close();
      if (no || !await navigation.edit("DELETE /routines/:id", { id })) return;
      app.refresh(ROUTINES);
      on.leave();
    });
  }

  node.addEventListener("click", ({ target }) => {
    const pressed = target.closest("button");
    if (pressed?.act === "stop") stop(shown.id);
    if (pressed?.act !== "go") return;
    on.leave();
    navigation.open(pressed.channel);
  });

  return {
    /** @param {number} [id] nothing while it is not the page on the screen */
    update(id) {
      node.hidden = id === undefined;
      if (node.hidden) return;
      const { items, loaded, error } = app.view(ROUTINES, true);
      const row = items.find((one) => one.id === id);
      const places = app.places();
      shown = row && readRoutine(row);
      const bot = shown?.bot && places.find(({ name }) => name === `@${shown.bot}`);
      const where = places.find(({ name }) => name === "#routines");
      if (!isNew(node, "routine", [shown, loaded, error, bot?.id, where?.id])) return;
      const goTo = (channel, ...children) => Object.assign(button("go", "link", ...children), { channel });
      node.replaceChildren(...(!shown ? [element("p", "quiet", error || (loaded ? "This routine is not there: it was stopped, or it is done." : ""))] : [
        element("div", "title", clock("big"), element("div", "", element("h1", "", shown.asks), element("p", "quiet", [shown.often, shown.next].filter(Boolean).join(" · "))), button("stop", "button", "Stop…")),
        element("div", "settings",
          option("What it asks", shown.asks),
          option("Who does it", "", bot ? goTo(bot.id, avatar(app, shown.bot), shown.bot) : element("span", "quiet", shown.bot ?? "")),
          option("Where it answers", "Each time in a new channel, inside this one", ...(where ? [goTo(where.id, "#routines")] : []))),
      ]));
    },
  };
}
