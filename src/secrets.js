/** What is asked for and never stays in a channel: the account that a bot needs, a password, and what a route answers. */
/** A secret as it was before a terminal or a chat put spaces and line breaks in it, even the ones that cannot be seen. */
export const withoutSpaces = (text) => text.replace(/[\s\p{Z}\p{C}]+/gu, "");

const PASSWORDS = ["the password that you have", "the new password", "the new password again"]; // what /password asks for, in order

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
  let asking; // for an account, with the message that waits for it in `pending`, or for a password

  /** What the person gave for the account. The message that was waiting for it goes after. */
  async function connectAccount(written) {
    const secret = withoutSpaces(written);
    const { model, bot, pending, channel } = asking;
    if (!secret) return cancel();
    try {
      await app.call("PUT /agents/:name/accounts/:model", { name: state.person, model, secret });
      asking = undefined;
      state.notice = pending ? "" : `@${bot} can use your account now`;
      if (pending) app.send(pending, channel);
    } catch (error) { if (asking) asking.problem = error.message; }
    redraw();
    return asking?.problem;
  }

  /** The password that the person has, the new one and the new one again: one at a time, or the three in a list. */
  async function changePassword(written) {
    const given = [...asking.given, ...[written].flat()];
    asking = { ...asking, given, label: PASSWORDS[given.length], problem: "" };
    if (given.length === PASSWORDS.length) {
      try {
        if (given[1] !== given[2]) throw new Error("the new passwords do not match");
        state.notice = (await app.call("PUT /agents/:name/password", { name: state.person, old: given[0], password: given[1] })).text;
        asking = undefined;
      } catch (error) { asking = { ...asking, given: [], label: PASSWORDS[0], problem: error.message }; }
    }
    redraw();
    return asking?.problem;
  }

  /** What a command that is a route answers is only shown here, and never stays in a channel: an invitation is copied too. */
  async function ask({ route, params }, words) {
    const answer = await edit(route, Object.fromEntries(params.map((param, i) => [param.replace("?", ""), words[i]])));
    if (!answer) return;
    await copy(answer.link ?? answer.code ?? "");
    state.notice = answer.text ?? "done";
    redraw();
  }

  /** The message goes back to where it was written. */
  function cancel() {
    field.set(asking.pending);
    asking = undefined;
    redraw();
  }

  app.onAccount = (account, pending, channel) => {
    asking = { ...account, pending, channel, problem: "" };
    redraw();
  };

  const connect = (written) => asking.given ? changePassword(written) : connectAccount(written);

  return {
    /** The account to ask for: what it is, the `command` that gives it and the `problem` with the last try. Or the password, with what is `given` and the `label` of what comes next. What is written is secret then. */
    asking: () => asking,
    connect,
    cancel,
    /** What a key does while something is asked for. */
    press(key) {
      if (key === "escape") cancel();
      else if (key === "tab") copy(asking.command);
      return ["escape", "tab", "up", "down"].includes(key);
    },
    /** What was written, on Enter. False if it is not for this. */
    submit(text) {
      if (asking) {
        connect(text);
        return true;
      }
      const [word, ...words] = text.split(/\s+/);
      const direct = app.commands().find(({ route, name }) => route && word === `/${name}`);
      if (direct?.name === "password") {
        asking = { given: [], label: PASSWORDS[0], command: "", pending: "", problem: "" };
        redraw();
        return true;
      }
      if (direct) ask(direct, words);
      const [, named, off] = text.match(/^\/@(\S+)( off)?$/) ?? [];
      const account = app.accounts().find(({ bot }) => bot === named);
      if (account && off) edit("DELETE /agents/:name/accounts/:model", { name: state.person, model: account.model });
      else if (account) {
        asking = { ...account, pending: "", problem: "" };
        redraw();
      }
      return Boolean(direct || account);
    },
  };
}
