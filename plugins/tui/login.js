/** What there is before the screen: the login, and a conversation line by line when there is no terminal to draw on. */
import { hostname } from "node:os";
import { invitationOf } from "guri/ui";
import { createWays } from "./ways.js";

const LOGIN_TRIES = 3;

/**
 * Asks until the gateway says yes, which is in `where`.
 * @param {{ code?: string, person?: string, canGoBack?: boolean }} [how] the `code` of an invitation that the person already gave, who was there the last time, which an empty username is, and whether nothing written goes back, which throws
 */
export async function login(terminal, app, where, { code: given, person, canGoBack } = {}) {
  const device = `a terminal of ${hostname()}`;
  const ways = await createWays(terminal, app, device);
  for (let tries = 1; ; tries++) {
    const name = (await terminal.ask(person ? `Username (${person}): ` : canGoBack ? "Username. Empty goes back: " : "Username: ")).trim() || person;
    if (canGoBack && !name) throw new Error("");
    if (ways.has(name) && await ways.enter(name)) return;
    if (ways.has(name)) continue;
    try {
      const attempt = { name, device, code: given };
      for (let code; (code = invitationOf(attempt.name, where)); attempt.name = (await terminal.ask("Username: ")).trim()) attempt.code = code;
      if (!attempt.code) attempt.password = await terminal.ask(person && canGoBack ? "Password. Empty goes back: " : "Password: ", true);
      if (!attempt.password && !attempt.code && person && canGoBack) throw new Error("");
      if (!attempt.password) {
        attempt.code ??= invitationOf(await terminal.ask("Invitation: ", true), where);
        if (!attempt.code) throw new Error("That is not an invitation. Paste only its link or its code.");
        attempt.password = await terminal.ask("New password: ", true);
      }
      if (attempt.code && attempt.password !== await terminal.ask("Again: ", true)) throw new Error("Wrong: the passwords do not match");
      await app.login(attempt);
      return attempt.code && await ways.offer(attempt.password);
    } catch (error) {
      if (!/^(Wrong|That (link|is not))/.test(error.message) || tries === LOGIN_TRIES) throw error;
      console.log(error.message);
    }
  }
}

/** One line at a time. */
export async function chat(app, ask) {
  const { state } = app;
  const shown = new Map(); // the last message of each channel that was already there or was printed
  let line = "";

  function print() {
    const messages = app.messages(state.channel);
    if (state.notice) console.error(state.notice);
    state.notice = "";
    for (const { id, author, person, content } of messages) {
      if (!person && id > (shown.get(state.channel) ?? Infinity)) console.log(`\n${content.system ? "system" : author}: ${content.text || "(no reply)"}\n`);
    }
    shown.set(state.channel, messages.at(-1)?.id ?? 0);
  }

  app.onChange = print;
  print();
  while (line !== "/quit") {
    if (line) await app.send(line, state.channel);
    while (app.work(state.channel) || app.messages(state.channel).some(({ waiting }) => waiting)) await Bun.sleep(20);
    line = (await ask(`${app.placeName(state.channel)}> `)).trim();
  }
  app.quit();
}
