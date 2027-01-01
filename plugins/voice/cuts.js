/**
 * Cuts what comes from the microphone at the pauses, and gives each stretch whole to the recognizer, which loses the start of a sentence
 * that it gets in parts. It also writes nothing for some short stretches, and the same sound beside the rest of the sentence it does: so one
 * with sound and no word is heard again after the one before it, and if that is not enough, once with the next one.
 *
 * A word is of the stretch where it starts, by its time and never by its text, so a word that two listens give is written once.
 */
const PIECE = 1_600; // samples, as mic.js sends them: a tenth of a second
const START = 5; // silent pieces before the first one, and how many go before the first sound of a stretch
const STILL = 6; // pieces without sound that are a pause
const SHARED = 3; // of them, the ones that go in both stretches
const MOST = 180; // pieces without a pause. Then it is cut at the quietest one of the last ones
const LAST = 50;
const BEFORE = 50; // pieces of the stretch before that are heard again
const [LOST, LOST_BESIDE] = [3, 10]; // pieces of sound in a row that are a word that was not written: alone, and in a stretch that has other words

/** @typedef {{ sound: Float32Array, loud: number, is: boolean }} Piece `is` says whether there is sound */
/** @typedef {{ text: string, start: number, end: number }} Word with its times in seconds, from the start of what was heard */

const secondsOf = (pieces) => pieces.length / 10;
const hasSound = (pieces) => pieces.some(({ is }) => is);
const moved = (words, by) => words.map(({ text, start, end }) => ({ text, start: start + by, end: end + by }));

/** With almost nothing around its sound. */
const bare = (pieces) => pieces.slice(Math.max(0, pieces.findIndex(({ is }) => is) - 1), pieces.findLastIndex(({ is }) => is) + 3);

/** Whether there is sound that no word takes. */
function isLost(words, pieces) {
  const edges = [0, ...words.flatMap(({ start, end }) => [start, end]), Infinity];
  const inside = (from, to) => pieces.filter(({ is }, i) => is && i / 10 >= from - 0.01 && (i + 1) / 10 <= to + 0.01).length;
  const most = Math.max(...words.map((_, i) => inside(edges[2 * i], edges[2 * i + 1])), inside(edges.at(-2), Infinity));
  return most >= (words.length ? LOST_BESIDE : LOST);
}

/**
 * @param {(sound: Float32Array) => Word[]} recognize
 * @param {(text: string) => void} say each sentence, and an empty text when a second of sound or more had no word
 */
export function createCuts(recognize, say) {
  /** @type {Piece[]} */
  let part = Array.from({ length: START }, () => ({ sound: new Float32Array(PIECE), loud: 0, is: false }));
  let quiet = 0;
  let before; // the last stretch with words
  let held; // one without them, which waits for the next one

  function hear(pieces) {
    const sound = new Float32Array(pieces.length * PIECE);
    pieces.forEach((one, i) => sound.set(one.sound, i * PIECE));
    return recognize(sound);
  }

  /** @param {number} own how many of the pieces are only of this stretch */
  function listen(pieces, own, isLast) {
    if (!hasSound(pieces) && !held) return;
    const waited = held;
    held = undefined;
    const now = [...(waited ?? []), ...(hasSound(pieces) ? bare(pieces) : [])];
    let heard = now; // where the times of the words are
    let words;
    if (waited) words = hear(now);
    else {
      const from = Math.max(0, pieces.findIndex(({ is }) => is) - START);
      heard = pieces;
      words = moved(hear(pieces.slice(from)), from / 10).filter(({ start }) => isLast || start < own / 10 - 0.01);
    }
    if (isLost(words, heard) && before) {
      const old = before.slice(-BEFORE);
      const more = moved(hear([...old, ...now]).filter(({ start }) => start >= secondsOf(old)), -secondsOf(old));
      if (more.length > words.length || !isLost(more, now)) [words, heard] = [more, now];
    }
    const lost = isLost(words, heard);
    if (lost && !waited && !isLast) {
      held = now;
      return;
    }
    if (words.length) {
      before = now;
      say(words.map(({ text }) => text).join(" "));
    }
    if (lost && (words.length || now.filter(({ is }) => is).length >= LOST_BESIDE)) say("");
  }

  function cut(own, shared = 0) {
    const pieces = part.slice(0, own + shared);
    part = part.slice(own);
    listen(pieces, own);
  }

  return {
    /** @param {Piece} piece */
    push(piece) {
      part.push(piece);
      quiet = piece.is ? 0 : quiet + 1;
      if (quiet === STILL && hasSound(part)) cut(part.length - SHARED, SHARED);
      else if (part.length === MOST) {
        const last = part.slice(-LAST).map(({ loud }) => loud);
        cut(MOST - LAST + last.indexOf(Math.min(...last)) + 1);
      }
    },
    end: () => listen(part, part.length, true),
  };
}
