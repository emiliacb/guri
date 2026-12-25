/** What this window knows of the work in the channels: since when each one works, and which messages wait for an agent. */
const SOON_MS = 2_000; // what an agent needs to read a message when it does nothing else

/**
 * @param {any} app
 * @param {() => void} redraw
 */
export function createWork(app, redraw) {
  const { state } = app;
  const started = new Map(); // by channel, the agent and when it was seen to start
  const waiting = new Map(); // by message, when it was seen that nobody read it, or 0 if somebody has to end first

  return {
    /** Has to be called after each change. */
    follow() {
      const messages = state.channel === null ? [] : app.messages(state.channel).filter((message) => message.waiting);
      for (const id of waiting.keys()) if (!messages.some((message) => message.id === id)) waiting.delete(id);
      for (const { id, channel } of messages) {
        if (waiting.has(id)) continue;
        waiting.set(id, started.has(channel) ? 0 : Date.now());
        setTimeout(redraw, SOON_MS + 50);
      }
      for (const { id } of app.places()) {
        const work = app.work(id);
        if (started.get(id)?.bot !== work?.bot) started.delete(id);
        if (work && !started.has(id)) started.set(id, { bot: work.bot, at: Date.now() });
      }
    },
    /** The messages that wait for something else to end. One is not read at once, and it would go up and down if each one was seen. */
    queued: (channel) => channel === null ? [] : app.messages(channel).filter(({ id }) => waiting.has(id) && Date.now() - waiting.get(id) > SOON_MS),
    lasts: (channel) => Date.now() - (started.get(channel)?.at ?? Date.now()),
  };
}
