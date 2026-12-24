/** Reads a folder of a mailbox by IMAP. It opens it with EXAMINE, which cannot change anything in it: not even what is marked as read. */
import { Fatal, cut } from "guri";
import { openWire } from "./wire.js";

const MAX_BYTES = 10_000_000; // of an email. What is over it is not read
const MAX_HEADERS = 65_536;

/**
 * @param {{ imap: string, imap_port: number, ca?: string, wait?: number, user: string, folder: string }} settings
 * @param {string} key the password
 */
export async function openFolder({ imap, imap_port: port, ca, wait, user, folder }, key) {
  if (/[^ -~]/.test(folder)) throw new Fatal("email: the name of the folder can only have letters without accents");
  const wire = await openWire({ host: imap, port, ca, wait });
  let count = 0;

  /** One answer of the server: what it says, and apart the blocks of bytes that it sent inside. */
  async function answer() {
    const blocks = [];
    let text = await wire.line();
    for (let size; (size = text.match(/\{(\d+)\}$/)?.[1]);) {
      if (Number(size) > MAX_BYTES) throw new Error(`${imap} sent more than what it was asked for`);
      blocks.push(await wire.take(Number(size)));
      text = `${text.slice(0, -size.length - 2)}${await wire.line()}`;
    }
    return { text, blocks };
  }

  /** @param {string} [secret] what to say when the server asks to go on. It never goes in an error */
  async function command(text, secret) {
    const tag = `g${++count}`;
    const answers = [];
    wire.send(`${tag} ${text}\r\n`);
    for (;;) {
      const one = await answer();
      if (one.text.startsWith("+") && secret !== undefined) wire.send(`${secret}\r\n`);
      if (!one.text.startsWith(`${tag} `)) {
        answers.push(one);
        continue;
      }
      if (one.text.slice(tag.length + 1).toUpperCase().startsWith("OK")) return answers;
      if (secret !== undefined) throw new (/AUTHENTICATIONFAILED|INVALID/i.test(one.text) ? Fatal : Error)(`${imap} did not take the password of ${user}. Open the gateway again with --key to change it`); // without what it says, which can have it
      throw new Error(`${imap} refused ${text.split(" ", 2).join(" ")}: ${cut(one.text.slice(tag.length + 1), 200)}`);
    }
  }

  async function fetch(uid, what) {
    const answers = await command(`UID FETCH ${uid} (UID INTERNALDATE ${what})`);
    const { text, blocks: [raw] } = answers.find(({ text: said, blocks }) => blocks.length && Number(said.match(/\bUID (\d+)/)?.[1]) === uid) ?? { blocks: [] };
    return raw === undefined ? undefined : { raw, arrived: Date.parse(text.match(/INTERNALDATE "([^"]+)"/)[1].replace(/^ ?(\d+)-(\w+)-/, "$1 $2 ")) };
  }

  const search = async (what) => (await command(`UID SEARCH ${what}`)).flatMap(({ text }) => text.match(/^\* SEARCH([ \d]*)$/)?.[1].split(" ").filter(Boolean).map(Number) ?? []).sort((a, b) => a - b);

  try {
    await answer(); // the greeting
    await command("AUTHENTICATE PLAIN", Buffer.from(`\0${user}\0${key}`).toString("base64"));
    const said = (await command(`EXAMINE "${folder.replace(/["\\]/g, "\\$&")}"`)).map(({ text }) => text).join("\n");
    const [validity, next] = ["UIDVALIDITY", "UIDNEXT"].map((name) => Number(said.match(new RegExp(`\\[${name} (\\d+)\\]`, "i"))?.[1]));
    if (!validity || !next) throw new Error(`${imap} does not number the emails`);

    return {
      /** Another one means that the numbers of the emails are not the same anymore. */
      validity,
      /** the number of the next email that arrives */
      next,
      /** The numbers of the emails after one, in order. */
      async after(uid) {
        await command("NOOP"); // so the server looks if there is something new
        return (await search(`UID ${uid + 1}:*`)).filter((found) => found > uid); // it gives the last one even if it is before
      },
      /** The numbers of the emails that arrived from the day before a moment on: the server only knows days, and not in which time zone. */
      since: (at) => search(`SINCE ${new Date(at - 86_400_000).toUTCString().replace(/^\w+, 0?(\d+) (\w+) (\d+).*/, "$1-$2-$3")}`),
      headers: (uid) => fetch(uid, `BODY.PEEK[HEADER]<0.${MAX_HEADERS}>`),
      async whole(uid) {
        const found = await fetch(uid, `BODY.PEEK[]<0.${MAX_BYTES}>`);
        return found && { ...found, whole: found.raw.length < MAX_BYTES };
      },
      close: wire.close,
    };
  } catch (error) {
    wire.close();
    throw error;
  }
}
