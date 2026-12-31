/** The programs of guri that a workspace can have open in this computer while the window is, like the one that lets its agents work here. */

const STOPPED = { off: true };

/**
 * @param {{ programs: any, saved: any, save: (changes: any) => void, callOf: (address: string) => Function, onChange: () => void, onEnd: (address: string, said: string) => void }} options `programs` is what openUi() gives, and `onEnd` gets what one said when it ended by itself
 */
export function createHere({ programs, saved, save, callOf, onChange, onEnd }) {
  const opened = new Map(); // by address and name, each one with what it said last
  const keyOf = (address, name) => `${address} ${name}`;
  const kept = () => saved.here ?? []; // the ones that open again with the window
  const others = (address, name) => kept().filter((one) => one.address !== address || one.name !== name);

  /** @returns {Promise<string | void>} what is wrong */
  async function open(address, name, isNew) {
    const key = keyOf(address, name);
    await opened.get(key)?.ending;
    if (opened.has(key)) return;
    const one = { address, name, said: "Connecting…", stop: undefined, ending: undefined };
    opened.set(key, one);
    onChange();
    const end = () => {
      if (opened.get(key) === one) opened.delete(key);
      save({ here: others(address, name) });
    };
    one.stop = programs.open(name, {
      url: address, isNew, call: callOf(address),
      print(text) {
        one.said = text;
        onChange();
      },
      ended() {
        end();
        onEnd(address, one.said);
      },
    });
    try { await one.stop; } catch ({ message }) {
      end();
      onChange();
      return message;
    }
    if (opened.get(key) === one && !one.ending) save({ here: [...others(address, name), { address, name }] });
  }

  /** It stays in the list until it ended, or another one could begin with what this one takes away. */
  function close(address, name) {
    const key = keyOf(address, name);
    const one = opened.get(key);
    save({ here: others(address, name) });
    if (!one || one.ending) return one?.ending;
    one.ending = one.stop.then((stop) => stop(STOPPED), () => {}).finally(() => {
      if (opened.get(key) === one) opened.delete(key);
      onChange();
    });
    onChange();
    return one.ending;
  }

  return {
    /** The switch of one in the settings of a workspace, or nothing if this computer does not have that program. */
    option(address, name) {
      const found = programs.find(name);
      if (!found) return undefined;
      const one = opened.get(keyOf(address, name));
      return { type: "switch", name: `here ${name}`, title: found.title, help: one?.ending ? "Turning it off…" : one?.said ?? found.help, value: Boolean(one && !one.ending), run: (on) => on ? open(address, name, true) : close(address, name) };
    },
    /** Opens again the ones that a workspace had. */
    resume(address) { for (const one of kept()) if (one.address === address) void open(address, one.name).then((problem) => problem && onEnd(address, problem)); },
    /** The next person who logs in there does not get what this one had. */
    leave(address) {
      if (kept().some((one) => one.address === address)) save({ here: kept().filter((one) => one.address !== address) });
      for (const one of opened.values()) if (one.address === address) void close(address, one.name);
    },
    /** They open again with the window. */
    stop() { for (const { stop } of opened.values()) stop.then((end) => end(), () => {}); },
  };
}
