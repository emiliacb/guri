/** What a screen tells the gateway of what is in front of the person. The browser loads this file too, so it cannot use anything of Bun. */

/** @param {(route: string, input: object) => Promise<any>} call asks the gateway */
export function createAlerts(call) {
  let screen; // the number that the gateway gave to the stream
  let told = ""; // the last thing that it was told
  let looking; // the channel in front of the person
  let turn = Promise.resolve(); // in order, so the last one is what stays

  return {
    /** There is a stream, and the gateway knows nothing of it yet. */
    open(number) { [screen, told] = [number, ""]; },
    /** What is in front of the person now, with the last message there. It only says what changed, so a screen can call it each time that it draws. */
    look(channel, message) {
      const now = JSON.stringify({ screen, channel, message });
      looking = channel;
      if (told === now) return;
      told = now;
      turn = turn.then(() => call("PUT /screens/:screen", JSON.parse(now))).catch(() => { if (told === now) told = ""; }); // it is said again with the next change
    },
    looking: () => looking,
  };
}
