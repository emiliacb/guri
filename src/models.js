/** The paths that ask a model: a step of a bot, or how to run all of a turn of an agent that is a program, and what its lines say. */
import { Fatal } from "./db.js";
import { keyModels } from "./reading.js";

/** @param {import("./guri.js").Guri} guri @returns {Record<string, import("./guri.js").Path>} */
export function modelPaths(guri) {
  /** An error of the account of who pays, so the next message asks for another one. */
  const failed = (model, who) => (error) => {
    if (error.badAccount) delete guri.unlocked.get(who.starter ?? who.person)?.accounts[model];
    if (error.badAccount) guri.onSettings();
    throw error;
  };

  return {
    "model/ask": {
      by: "plugin", params: ["model", "system", "messages", "tools", "effort", "maxTokens", "seconds", "whole?", "commandSeconds?"], help: "asking a model that spends your key, as often and with whatever it wants",
      /** With the key or the account that its path says it needs. */
      async run({ model, whole, ...request }, who) {
        const payer = who.starter ?? who.person;
        if (who.plugin && !keyModels(guri).includes(model)) throw new Fatal(`a plugin can only ask the models that spend a key of guri, and not ${model}`, 403);
        const { path, account, turn } = guri.models.find(({ name }) => name === model) ?? {};
        if (!path) throw new Fatal(`no provider offers the model ${model}`);
        const { key } = guri.paths.get(path);
        return guri.call(whole ? turn.path : path, { ...request, model, key: key && guri.keys[key.name], account: account && await guri.accountOf(payer, model, who.bot) }, who).catch(failed(model, who));
      },
    },
    /** A plugin runs in its program, so what reads the lines of a whole turn is a path too, and it keeps nothing between two of them. */
    "model/read": {
      params: ["model", "line", "said"], help: "what a line that the program of a whole turn wrote says, as Whole in guri.js says",
      run({ model, line, said }, who) {
        const { turn } = guri.models.find(({ name }) => name === model) ?? {};
        if (!turn) throw new Fatal(`the model ${model} has no whole turn`);
        return guri.call(turn.path.replace(/turn$/, "read"), { line, said }, who).catch(failed(model, who));
      },
    },
  };
}
