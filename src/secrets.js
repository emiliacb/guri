/** What is asked for and never stays in a channel: the account that a bot needs, the password that opens them, and what a route answers. */
import { shownName } from "./who.js";
/** A secret as it was before a terminal or a chat put spaces and line breaks in it, even the ones that cannot be seen. */
export const withoutSpaces = (text) => text.replace(/[\s\p{Z}\p{C}]+/gu, "");

/** The other ways to log in, from what GET /paths gives. @returns {{ name: string, title: string, path: string }[]} */
export const waysOf = (paths) => paths.flatMap(({ login, path }) => login ? { name: path.split("/").at(-1), title: login, path } : []);

/**
 * The code in what a person pastes: the link of an invitation, with any text around it, or only its code when the gateway has no address.
 * Anything else has none. A link of another gateway, or one that cannot be read, throws: this gateway would get its code.
 * @param {{ url?: string, unix?: string }} where the gateway of this screen, as connect() takes it
 */
export function invitationOf(text, { url, unix }) {
  if (!/#invite=/i.test(text)) return /^(?:(?:guest|admin)-)?[\w-]{43}$/.exec(text.trim())?.[0];
  const [, link, code] = /(https?:\/\/\S*?)#invite=((?:(?:guest|admin)-)?[\w-]{43})(?![\w-])/i.exec(text) ?? [];
  const origin = link && URL.parse(link)?.origin;
  if (!origin) throw new Error("That is not an invitation. Paste only its link or its code.");
  if (!unix && origin !== new URL(url).origin) throw new Error(`That link is for ${origin}. Open guri with --url ${origin}, or paste only its code.`);
  return code;
}

/**
 * @param {object} options
 * @param {any} options.app what createApp() gives
 * @param {{ set: (text: string) => void }} options.field where the messages are written
 * @param {(path: string, input: object) => Promise<any>} options.edit asks the gateway for a change, and says what went wrong
 * @param {(text: string) => Promise<void>} options.copy
 * @param {() => void} options.redraw
 */
export function createSecrets({ app, field, edit, copy, redraw }) {
  const { state } = app;
  let asking; // the account, with the message that waits for it in `pending`

  /** What a screen says instead, with these same fields, when a session that began without the password needs it to open that account. */
  const locked = ({ bot, title }) => ({
    heading: "Write your password", label: "your password", send: "Open",
    about: `You logged in without it, and it is what opens the accounts that you connected, like the one of ${title} for ${shownName(app, bot)}. This screen asks for it only once.`,
  });

  /** What the person gave for the account. The message that was waiting for it goes after. */
  async function connect(written) {
    const { model, bot, pending, channel, quoted, heading } = asking;
    const secret = heading ? written : withoutSpaces(written);
    if (!secret) return cancel();
    try {
      await (heading ? app.call("PUT /sessions/current/password", { password: secret }) : app.call("PUT /agents/:name/accounts/:model", { name: state.person, model, secret }));
      asking = undefined;
      state.notice = pending || heading ? "" : `${shownName(app, bot)} can use your account now`;
      if (pending) app.send(pending, channel, quoted);
    } catch (error) { if (asking) asking.problem = error.message; }
    redraw();
    return asking?.problem;
  }

  /** What a command that is a route answers is only shown here, and never stays in a channel. */
  async function ask({ route, params }, words) {
    const answer = await edit(route, Object.fromEntries(params.map((param, i) => [param.replace("?", ""), words[i]])));
    if (!answer) return;
    await copy(answer.copy ?? "");
    state.notice = answer.text ?? "done";
    redraw();
  }

  /** The message goes back to where it was written. */
  function cancel() {
    field.set(asking.pending);
    state.quoting = asking.quoted ?? state.quoting;
    asking = undefined;
    redraw();
  }

  app.onAccount = (account, pending, channel, quoted) => {
    asking = { ...account, called: shownName(app, account.bot), ...(account.locked && locked(account)), pending, channel, quoted, problem: "" };
    redraw();
  };

  return {
    /** The account to ask for: what it is, the `command` that gives it and the `problem` with the last try. With a `heading` it is the password. What is written is secret then. */
    asking: () => asking,
    connect,
    cancel,
    /** What a key does while something is asked for. */
    press(key) {
      if (key === "escape") cancel();
      else if (key === "tab" && asking.command) void copy(asking.command);
      return ["escape", "tab", "up", "down"].includes(key);
    },
    /** What was written, on Enter. False if it is not for this. */
    submit(text) {
      if (asking) {
        void connect(text);
        return true;
      }
      const [word, ...words] = text.split(/\s+/);
      const direct = app.commands().find(({ route, name }) => route && word === `/${name}`);
      if (direct) void ask(direct, words);
      return Boolean(direct);
    },
  };
}
