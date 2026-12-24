/** What a person is notified of, as the screens say it, and what a screen tells the gateway of what is in front of them. The browser loads this file too, so it cannot use anything of Bun. */

/** What a person can choose for each channel, and how it is called. */
export const LEVELS = { all: "All messages", mentions: "Only what is for me", nothing: "Nothing, only the count" };

/**
 * The options for a row of a channel, the first one to have what the channel above has.
 * @param {{ alerts?: string, usual: string }} row
 * @param {(level: string) => void} choose
 */
export const levelOptions = ({ alerts = "", usual }, choose) => Object.entries({ "": `As usual: ${LEVELS[usual].toLowerCase()}`, ...LEVELS })
  .map(([level, title]) => ({ title, checked: level === alerts, run: () => choose(level) }));

/** What to say of a message that notifies, by its reason in `notify`. It has nothing of the message: only who and where. */
const REASONS = { answer: "answered in", failed: "could not finish in", mention: "named you in", new: "wrote in" };
export const sayOf = ({ author, notify, place }) => `${author} ${REASONS[notify]} ${place}`;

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
