/** What every part of the terminal does with a text before it draws it. */
import { codeOf } from "./colors.js";

export const safe = (text) => Bun.stripANSI(text).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "");
export const clean = (text) => safe(text).replace(/\t/g, "  ");

export function tint(color, text) {
  const code = codeOf(color);
  return code ? `\x1b[${code}m${text}\x1b[39m` : text;
}

/** Exactly that wide: cut or filled with spaces. */
export function fit(text, width) {
  const short = Bun.stringWidth(text) > width ? `${Bun.wrapAnsi(text, width - 1, { hard: true, trim: false, wordWrap: false }).split("\n")[0]}…` : text;
  return short + " ".repeat(Math.max(0, width - Bun.stringWidth(short)));
}

/** Cut if it is wider than that. */
export const short = (text, width) => fit(text, Math.min(width, Bun.stringWidth(text)));
