/** What this window knows of the work in the channels: since when each one works. */

/** @param {any} app */
export function createWork(app) {
  const started = new Map(); // by channel, the agent and when it was seen to start

  return {
    /** Has to be called after each change. */
    follow() {
      for (const { id } of app.places()) {
        const work = app.work(id);
        if (started.get(id)?.bot !== work?.bot) started.delete(id);
        if (work && !started.has(id)) started.set(id, { bot: work.bot, at: Date.now() });
      }
    },
    lasts: (channel) => Date.now() - (started.get(channel)?.at ?? Date.now()),
  };
}
