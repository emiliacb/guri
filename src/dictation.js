/**
 * Writing by voice: where each sentence goes in the field, what corrects them, and what the person corrected after it. What listens is of
 * each screen, and the paths are of the plugin that says `voice`. It never sends anything. The browser loads this file too.
 */
import { common } from "./compare.js";

const QUIET = 50; // pieces without sound, of 0.1 s each, until it says that it hears nothing
const MOST = 4; // words on each side of a correction: a longer change is another idea, and not a word that was heard wrong
const AROUND = /^(?:(?!\.\w)[.,;:?!¿¡"“”'‘’«»()[\]{}…])+|[.,;:?!¿¡"“”'‘’«»()[\]{}…]+$/gu; // the punctuation of a sentence. The dot of .env is of the word

/** Where a text is in another one, or -1 if it is not there exactly once. */
function placeOf(all, text) {
  const at = all.indexOf(text);
  return text && all.indexOf(text, at + 1) < 0 ? at : -1;
}

/** The words of a text as they are `written`, and as they are compared: a capital after a full stop is not of the word. */
function wordsOf(text) {
  let starts = true;
  return (text.match(/\S+/g) ?? []).flatMap((piece) => {
    const written = piece.replace(AROUND, "");
    const key = starts ? written.charAt(0).toLowerCase() + written.slice(1) : written;
    starts = /[.?!…]["”»)]*$/.test(piece);
    return written ? { written, key } : [];
  });
}

/** What changed for something else between two texts, in words. What goes before and after can be more than what was heard, so there a correction has as many words as it at most. */
function changesOf(heard, text) {
  const [old, now] = [heard, text].map(wordsOf);
  const same = common(old.map(({ key }) => key), now.map(({ key }) => key));
  let [i, j] = [0, 0];
  const changes = [...same, [old.length, now.length]].flatMap(([end, other]) => {
    const was = old.slice(i, end);
    let is = now.slice(j, other);
    if (!j) is = is.slice(-was.length || is.length);
    else if (other === now.length) is = is.slice(0, was.length);
    [i, j] = [end + 1, other + 1];
    return was.length && is.length && Math.max(was.length, is.length) <= MOST ? [[was, is].map((words) => words.map(({ written }) => written).join(" "))] : [];
  });
  return { changes, isFound: same.length * 2 >= old.length };
}

/**
 * What a person corrected in what they dictated, once it is sent.
 * @param {string} heard
 * @param {string} kept what was left in the field, which is another one if the model corrected it: what it changed and the person left is not of the person
 * @param {string} sent
 * @returns {{ heard: string, written: string }[]}
 */
export function correctionsIn(heard, kept, sent) {
  if (!changesOf(kept, sent).isFound) return [];
  const own = changesOf(heard, kept).changes.map(String);
  return changesOf(heard, sent).changes.filter((one) => !own.includes(String(one))).map(([was, written]) => ({ heard: was, written }));
}

/**
 * @typedef {object} Heard what a screen tells while it listens
 * @property {string} [language] the one that the person chose, or nothing for the one of the computer
 * @property {(text: string) => void} words each sentence when it ends, or an empty text if there was sound and no word was understood
 * @property {(is: boolean) => void} sound whether there is, for each 0.1 s
 * @property {(text: string) => void} loads what it has to get before it writes, as a person reads it, and an empty text once it has it
 * @property {(error?: Error) => void} ended once nothing else comes, after stop() or on its own. The error says what to do
 */
/**
 * @param {object} options
 * @param {any} options.app
 * @param {{ text: () => string, before: () => string, swap: (from: number, to: number, text: string) => void }} options.field swap() changes a part of the text and does not take the keys
 * @param {() => ((heard: Heard) => Promise<{ stop: (drops?: boolean) => void }>) | undefined} options.listener gives what opens the microphone, if this screen can: it ends once
 *   it is open, or throws what to do. stop() ends it, and what was heard until then is still written, unless it `drops` it
 * @param {() => boolean} options.isFree whether what is in the field is for a conversation
 * @param {() => void} options.redraw
 */
export function createDictation({ app, field, listener, isFree, redraw }) {
  const { state } = app;
  let now; // the one that is on the line over the field
  let all = []; // the ones since the last message of each conversation, with what was `heard` and what was `kept`

  const isHere = (one) => state.channel === one.channel && isFree();
  const channel = () => state.channel ?? state.to;
  const isOn = () => ["opening", "on"].includes(now?.is);
  const can = () => Boolean(listener() && app.me().voice && isFree());

  function leave(one) {
    one.is = "over";
    one.microphone?.stop(true);
    if (now === one) now = undefined;
    redraw();
  }

  /** The first sentence goes where the cursor is, and each one after the others, or at the end if the person changed them. */
  function write(one, text) {
    const written = field.text();
    const last = [one.heard, one.last].find((part) => placeOf(written, part) >= 0);
    const at = last ? placeOf(written, last) + last.length : one.heard ? written.length : field.before().length;
    field.swap(at, at, `${/\S$/.test(written.slice(0, at)) ? " " : ""}${text}${/^[^\s.,;:?!)]/.test(written.slice(at)) ? " " : ""}`);
    Object.assign(one, { heard: [one.heard, text].filter(Boolean).join(" "), last: text });
    one.kept = one.heard;
  }

  /** @returns {boolean} false if the person changed the text, or it is not there anymore */
  function change(one, text) {
    const at = placeOf(field.text(), one.kept);
    if (at < 0) return false;
    field.swap(at, at + one.kept.length, text);
    one.kept = text;
    return true;
  }

  async function correct(one) {
    one.is = "correcting";
    redraw();
    const { text } = await app.call(one.voice.path, { channel: channel(), text: one.heard }).catch(() => ({})); // what was heard stays
    if (one.is === "over" || !isHere(one) || !text || text === one.heard || !change(one, text)) return leave(one);
    one.is = "corrected";
    redraw();
  }

  async function start() {
    const one = now = { is: "opening", channel: state.channel, voice: app.me().voice, heard: "", last: "", quiet: 0 };
    /** What the microphone says counts only while the person is where they began. */
    const during = (does) => (given) => {
      if (one.is === "over") return;
      if (!isHere(one)) return leave(one);
      const before = text();
      does(given);
      if (text() !== before) redraw();
    };
    all.push(one);
    state.notice &&= ""; // of the time before
    redraw();
    try {
      const { language } = await app.call(one.voice.paths.language);
      if (one.is === "over") return;
      const microphone = await listener()({
        language,
        words: during((said) => {
          one.isMissed = !said;
          if (said) write(one, said);
        }),
        sound: during((is) => {
          one.quiet = is ? 0 : one.quiet + 1;
          one.hasHeard ||= is;
        }),
        loads: during((what) => { one.loads = what; }),
        ended: during((error) => {
          one.microphone = undefined;
          if (error) state.notice = error.message;
          if (one.heard && channel()) void correct(one); // without a place to go nobody reads it
          else leave(one);
        }),
      });
      if (one.is === "over") return microphone.stop(true); // it was pressed again meanwhile
      if (one.is === "opening") Object.assign(one, { microphone, is: "on" }); // or it ended already
    } catch (error) {
      if (one.is !== "over") state.notice = error.message;
      leave(one);
    }
    redraw();
  }

  /** What the line says. What was not understood stays until a sentence is, also while there is sound: who reads it has to know. */
  function text() {
    const { is, isMissed, quiet, hasHeard, loads } = now ?? {};
    if (is === "on") return isMissed ? "I did not catch that" : [quiet >= QUIET ? "I hear nothing" : hasHeard ? "I hear you…" : "Listening…", loads].filter(Boolean).join(" ");
    return { writing: "Writing what you said…", correcting: "Correcting…", corrected: "Corrected" }[is] ?? "";
  }

  return {
    can,
    isOn,
    /** Begins, or ends and writes what is left. While it writes it, nothing. Before it can hear there is nothing to write, and what is downloaded stops. */
    toggle() {
      if (now?.is === "on" && !now.loads) {
        now.is = "writing";
        now.microphone.stop();
      } else if (isOn()) leave(now);
      else if (now?.is !== "writing" && can()) void start();
      redraw();
    },
    /** Nothing that is still heard is written. */
    leave() { if (now) leave(now); },
    /** The line over the field, or nothing. @returns {{ text: string, back?: () => void } | undefined} `back` brings what was heard, while what the model corrected is there as it came */
    line() {
      const said = text();
      if (!said || !isHere(now) || (now.is === "corrected" && placeOf(field.text(), now.kept) < 0)) return undefined;
      const one = now;
      return { text: said, ...(one.is === "corrected" && { back() { change(one, one.heard); leave(one); } }) };
    },
    /** What was dictated with no conversation open went to the field of the one that is open now. */
    moved() { for (const one of all) one.channel ??= state.channel; },
    /** A message goes: it ends, and what the person corrected is kept. What they dictated in another conversation waits for the message of that one. @param {any} from the channel where it was written, or null if none was open */
    sent(message, from) {
      const here = all.filter(({ channel: where }) => where === from);
      const corrections = here.flatMap(({ heard, kept }) => heard ? correctionsIn(heard, kept, message) : []);
      if (corrections.length) app.call(here[0].voice.paths.save, { channel: channel(), corrections }).catch(() => {}); // the settings say why it is not kept
      for (const one of all) if (one.is !== "over") leave(one);
      all = all.filter((one) => !here.includes(one));
    },
  };
}
