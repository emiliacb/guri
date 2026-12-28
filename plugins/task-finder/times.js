/** The time that a sentence says, in English or in Spanish, in the clock of the gateway. */
import { fold } from "./classifier.js";

const HOUR = 3_600_000;
const WEEK = ["domingo|sunday", "lunes|monday", "martes|tuesday", "miercoles|wednesday", "jueves|thursday", "viernes|friday", "sabado|saturday"];
const UNITS = { min: HOUR / 60, hour: HOUR, hora: HOUR, day: 24 * HOUR, dia: 24 * HOUR, week: 168 * HOUR, semana: 168 * HOUR };
const PARTS = [["first thing(?: in the morning)?|a primera hora", 10], ["(?:in|por|a|de) (?:the|la) (?:morning|manana)|morning|temprano", 12], ["(?:at )?noon|al mediodia|before lunch|antes del almuerzo", 12], ["(?:in|por|a|de) (?:the|la) (?:afternoon|tarde)|afternoon", 19]];

// The longer ones first: "pasado mañana" is not "mañana".
const DAYS = [
  ["the day after tomorrow|pasado manana", () => 2],
  ["tomorrow|(?<!la )manana", () => 1],
  ["next week|la (?:semana que viene|proxima semana)", (today) => 14 - (today || 7)],
  ["(?:this|over the) weekend|(?:este|el) (?:fin de semana|finde)|(?:by )?the end of the week|this week|esta semana", (today) => (7 - today) % 7],
  ["today|hoy|tonight|(?:esta|a la) (?:noche|tarde)|this (?:morning|afternoon|evening)|esta manana", () => 0],
  ...WEEK.map((names, day) => [`(?:next |este |proximo )?(?:${names})(?: que viene)?`, (today) => (day - today + 7) % 7 || 7]),
];
const BEFORE = "(?:(?:by|before|on|until|for|para|antes de|antes del|hasta)(?: el| la| las| the)? |(?:el|del) )?";
const CLOCK = /\b(?:(?:by|at|before|around|a|antes de|para|hasta|tipo)(?: las?)? )?(\d{1,2})(?:[:.](\d\d))? ?(am|pm|hs?\b|de la (?:manana|tarde|noche))|\b(?:by|at|before|around|a las?|antes de las?|para las?|hasta las?|tipo) (\d{1,2})(?:[:.](\d\d))?\b(?! (?:de|people|personas|days|dias)\b)/;
const LATER = /\b(?:in|en|within|dentro de) (?:(\d{1,3})|an?|una?|half an|media) ?(min|hour|hora|day|dia|week|semana)\w*/;

/** The hour of one without am or pm is of the day, when people work. */
function hourOf(match) {
  const hour = Number(match[1] ?? match[4]);
  const isLate = match[3] ? /pm|tarde|noche/.test(match[3]) || (/^h/.test(match[3]) && hour < 8) : hour < 8;
  return { hour: isLate && hour < 12 ? hour + 12 : hour === 12 && match[3] === "am" ? 0 : hour, minutes: Number(match[2] ?? match[5] ?? 0) };
}

/**
 * @param {string} text
 * @param {number} now
 * @returns {{ until?: number, rest: string }} the last moment of what it says, if it says one that did not pass, and the text without it
 */
export function timeIn(text, now) {
  let rest = text.normalize("NFC");
  /** Cuts what fits from the rest. */
  const take = (pattern) => {
    const match = fold(rest).match(pattern);
    if (match) rest = `${rest.slice(0, match.index).trimEnd()} ${rest.slice(match.index + match[0].length).trimStart()}`.trim();
    return match;
  };

  const later = take(LATER);
  if (later) return { until: now + Number(later[1] ?? (/half|media/.test(later[0]) ? 0.5 : 1)) * UNITS[later[2]], rest };

  const clock = take(CLOCK);
  const [, day] = DAYS.find(([names]) => take(new RegExp(`\\b${BEFORE}(?:${names})\\b`))) ?? [];
  const [, part] = PARTS.find(([names]) => take(new RegExp(`\\b(?:${names})\\b`))) ?? [];
  if (!clock && !day && !part) return { rest };

  const at = new Date(now);
  const { hour, minutes } = clock ? hourOf(clock) : part ? { hour: part, minutes: 0 } : { hour: 23, minutes: 59 };
  at.setDate(at.getDate() + (day?.(at.getDay()) ?? 0));
  at.setHours(hour, minutes, 0, 0);
  return hour < 24 && minutes < 60 && at > now ? { until: at.getTime(), rest } : { rest };
}
