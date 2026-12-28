/** The paths that ask a model: a step of a bot, or how to run all of a turn of an agent that is a program, and what its lines say. */
import { Fatal } from "./db.js";
import { keyModels } from "./reading.js";

/** @param {import("./guri.js").Guri} guri @returns {Record<string, import("./guri.js").Path>} */
export function modelPaths(guri) {
  /** An error of the account of who pays, so the next message asks for another one. */
  const failed = (model, who) => (error) => {
    error.message = guri.clean(error.message);
    if (error.badAccount) delete guri.unlocked.get(who.starter ?? who.person)?.accounts[model];
    if (error.badAccount) guri.onSettings();
    throw error;
  };

  return {
    "model/ask": {
      by: "plugin", params: ["model", "system", "messages", "tools", "effort", "maxTokens", "seconds", "whole?", "commandSeconds?"], help: "asking a model that spends your key, as often and with whatever it wants",
      /** With the key or the account that its path says it needs. */
      async run({ model, whole, send, ...request }, who) {
        const payer = who.starter ?? who.person;
        if (who.plugin && !keyModels(guri).includes(model)) throw new Fatal(`a plugin can only ask the models that spend a key of guri, and not ${model}`, 403);
        const { path, account, turn } = guri.models.find(({ name }) => name === model) ?? {};
        if (!path) throw new Fatal(`no provider offers the model ${model}`);
        const { key } = guri.paths.get(path);
        const input = { ...request, model, key: key && guri.keys[key.name], account: account && await guri.accountOf(payer, model, who.bot) };
        // A provider that also says how to make its request, and how to read what it answers, can have it leave from the machine of the agent. Only the core gives `send`, which cannot come from a plugin.
        const inParts = path.replace(/ask$/, "request");
        const ask = async () => typeof send === "function" && key && guri.paths.has(inParts)
          ? guri.call(path.replace(/ask$/, "response"), await send(await guri.call(inParts, input, who)), who)
          : guri.call(whole ? turn.path : path, input, who);
        return ask().catch(failed(model, who));
      },
    },
    /** A plugin runs in its program, so what reads the lines of a whole turn is a path too, and it keeps nothing between two of them. */
    "model/read": {
      params: ["model", "line", "said"], help: "what a line that the program of a whole turn wrote says, as Whole in types.js says",
      run({ model, line, said }, who) {
        const { turn } = guri.models.find(({ name }) => name === model) ?? {};
        if (!turn) throw new Fatal(`the model ${model} has no whole turn`);
        return guri.call(turn.path.replace(/turn$/, "read"), { line, said }, who).catch(failed(model, who));
      },
    },
  };
}
