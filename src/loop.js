/**
 * The loop of a turn: get the next step of the bot, run the tools that it asks for, and again until it answers. The gateway saves all of it
 * before it answers, so a loop that starts again goes on from what is saved, and asking twice for the same thing does it once.
 *
 * It does not know where it runs, so it cannot use anything of guri or of Bun: work.js has the other end.
 * @param {(what: "step" | "tool" | "begin" | "result", input?: { id: string, ran?: import("./gateway.js").Ran, error?: string }) => Promise<any>} ask the gateway
 * @param {(program: import("./gateway.js").Program) => Promise<import("./gateway.js").Ran>} run a command of the bot, here
 */
export async function loop(ask, run) {
  for (let calls; (calls = await ask("step")); ) {
    for (const { id, runs } of calls) {
      const program = await ask(runs ? "begin" : "tool", { id });
      if (program) await ask("result", { id, ...await run(program).then((ran) => ({ ran }), ({ message }) => ({ error: message })) });
    }
  }
}
