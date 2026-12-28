/** What a click does in a list of the sides, or of the column of the center. */

/**
 * @param {{ app: any, navigation: any, drag: any, places: any, settings: any, redraw: () => void, line: () => import("./line.js").Line }} options `line` is what is written in the small field
 * @returns {(where: string) => any} what sidebarRows() needs of the screen
 */
export function createSideWays({ app, navigation, drag, places, settings, redraw, line }) {
  return (where) => {
    return {
      small: line(), colorOf: app.colorOf, now: app.now(), place: places[where], dragged: drag.in(where), taken: drag.part(), hasPart: drag.hasPart(), rowsOf: drag.rowsOf,
      only: (agent) => { app.state.only = agent; },
      adds: (id) => navigation.parts.options(id).flat().find(({ is }) => is === "create")?.run,
      seek: navigation.seek,
      grow: () => { navigation.grow(); redraw(); },
      home: navigation.home,
      does: (row) => ({
        open: () => navigation.click(where, row.id),
        menu: () => navigation.menu(where, row.id),
        unfold: () => navigation.unfold(where, row.id),
        settings: () => settings.open(),
        stop: () => navigation.edit("DELETE /channels/:channel/turn", { channel: row.id }),
        ...((row.of || navigation.moving.canTake(row)) && { drag: { where, id: row.id, row, part: row.of } }),
      }),
    };
  };
}
