/** The other ways to log in, in the questions of the terminal before there is a screen: the person writes /<way> as their username. */
import { waysOf } from "guri/ui";
import { goOut } from "./out.js";

/**
 * @param {{ ask: (label: string) => Promise<string> }} terminal
 * @param {any} app
 * @param {string} device what this terminal calls itself
 */
export async function createWays(terminal, app, device) {
  const ways = waysOf((await app.call("GET /paths")).paths);
  const find = (text) => ways.find(({ name }) => text.trim() === `/${name}`);
  let pasting; // the question that waits for an address, while nobody answers it
  let over;

  async function paste(title, give) {
    const address = await terminal.ask(`Waiting for ${title}. If the browser is on another computer, paste here the address where it ended: `);
    if (address.trim() && !over) give(address);
    else if (!over) return paste(title, give);
    pasting = undefined;
  }

  function go({ path, title }, input) {
    over = false;
    return goOut(app.call, path, input, { show({ url, give }) {
      console.log(`Choose your account of ${title} in the page that opened in your browser, and then this goes on by itself. If none opened, go to:\n\n${url}\n`);
      if (process.stdin.isTTY) pasting = paste(title, give);
    } }).finally(() => { over = true; });
  }

  if (ways.length) console.log(ways.map(({ name, title }) => `To log in with ${title}, write /${name} as your username.`).join("\n"));
  return {
    has: (text) => Boolean(find(text)),
    /** @returns {Promise<boolean>} whether the person is in. If not, it said why */
    async enter(text) {
      try {
        await app.login({ token: (await go(find(text), { device })).token });
        return true;
      } catch ({ message }) { console.log(`\n${message}`); }
      if (pasting) console.log("Press Enter to go on.");
      await pasting;
      return false;
    },
    /** For who was invited and has just chosen a password. */
    async offer(password) {
      if (!ways.length || !process.stdin.isTTY) return;
      const way = find(await terminal.ask(`${ways.map(({ name, title }) => `To log in with your account of ${title} too, write /${name}`).join(". ")}. If not, press Enter: `));
      if (way) await go(way, { password }).catch(({ message }) => { app.state.notice = message; });
    },
  };
}
