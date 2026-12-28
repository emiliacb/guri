/** The calendar of a month, and what chooses a date and a time with it. */
import { WEEK, monthOf, pickedIn, stepped } from "guri/ui";
import { CORNER, FLOATING, away, col, iconButton, row, text } from "./elements.js";

const HIGH = 258; // of the longest month, so nothing moves with a shorter one
const TIMES = Array.from({ length: 48 }, (_, i) => `${String(i >> 1).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);
const DAYS = { left: -1, right: 1, up: -7, down: 7 };

/** What the keys are on. */
const ring = (props) => col({ pin: [0, 0, 0, 0], radius: CORNER.medium, border: "text", thick: 2, keyed: true, ...props });

function dayNode({ day, n, label, out, today, edge, inside }, i, at, of) {
  const side = i % 7;
  const radius = edge || !inside ? CORNER.medium : side === 0 ? [CORNER.medium, 0, 0, CORNER.medium] : side === 6 ? [0, CORNER.medium, CORNER.medium, 0] : 0;
  const color = edge ? "onaccent" : out ? "faint" : "text";
  return row({ key: `day ${day}`, h: 30, grow: 1, basis: 0, center: true, radius, ...(edge ? { fill: "accent" } : inside ? { fill: "selected" } : { hover: "hover" }), role: "button", label, checked: edge, do: [of, "day", day] },
    { t: "text", size: 12.5, tabular: true, color, runs: [{ s: String(n), ...(today && { weight: 700, under: color }) }] },
    day === at && ring());
}

/** @param {string} of who hears `day` and `turn` */
export const calendarTree = ({ title, weeks, at }, of) => col({ key: "calendar", wide: true, pt: 4, px: 2, pb: 6 },
  row({ h: 32, pl: 6, wide: true }, text(title, { size: 13, weight: 600, grow: 1, basis: 0, role: "status" }), iconButton("chevron-left", "The month before", [of, "turn", -1], { key: "month before", size: 15 }), iconButton("chevron-right", "The next month", [of, "turn", 1], { key: "next month", size: 15 })),
  col({ wide: true, gap: 2 }, row({ wide: true }, WEEK.map((day) => row({ h: 24, grow: 1, basis: 0, center: true }, text(day[0], { size: 11.5, color: "faint" })))), weeks.map((days) => row({ key: `week ${days[0].day}`, wide: true }, days.map((one, i) => dayNode(one, i, at, of))))));

const timeNode = (time, now, isAt) => row({ key: `time ${time}`, h: 28, px: 10, wide: true, center: true, radius: CORNER.medium, ...(time === now ? { fill: "accent" } : { hover: "hover" }), role: "button", label: time, checked: time === now, do: ["form", "time", time] },
  text(time, { size: 12.5, tabular: true, color: time === now ? "onaccent" : "text" }), isAt && ring());

/**
 * What is open next to a field with a date and a time. The field keeps the keys, so they can be written too, and it always has what is chosen.
 * @param {{ field: string, read: () => string, write: (text: string) => void, close: () => void }} on `field` is the key of what it goes next to
 */
export function createPicker({ field, read, write, close }) {
  const was = read();
  let shown; // the month that is seen, when it is not the one of the day
  let inTimes = false; // whether the arrows are for the times

  function change(text) {
    shown = undefined;
    write(text);
  }

  const does = {
    day: (day) => change(`${day} ${pickedIn(read())[1]}`),
    time: (time) => change(`${pickedIn(read())[0]} ${time}`),
    turn(by) { [shown] = stepped(`${(shown ?? pickedIn(read())[0]).slice(0, 8)}01 12:00`, "Month", by).split(" "); },
    month: (by) => change(stepped(pickedIn(read()).join(" "), "Month", by)),
    part() { inTimes = !inTimes; },
    arrow(key) {
      const now = pickedIn(read());
      if (!inTimes) return change(stepped(now.join(" "), "Date", DAYS[key]));
      if (key === "left" || key === "right") return does.part();
      const over = Number(now[1].slice(3)) % 30;
      change(stepped(now.join(" "), "Minutes", key === "down" ? 30 - over : -(over || 30)));
    },
    leave() {
      write(was);
      close();
    },
  };

  return {
    field,
    act: (what, ...given) => does[what]?.(...given),
    keys: { ...Object.fromEntries(Object.keys(DAYS).map((key) => [key, ["form", "arrow", key]])), pageup: ["form", "month", -1], pagedown: ["form", "month", 1], tab: ["form", "part"], "shift+tab": ["form", "part"], enter: ["form", "picked"], escape: ["form", "leave"] },
    /** The time that has to be seen. */
    seen: () => `time ${TIMES.findLast((time) => time <= pickedIn(read())[1])}`,
    tree() {
      const [day, time] = pickedIn(read());
      return [away(field, ["form", "picked"]), row({ key: "picker", w: 338, pad: 6, gap: 6, middle: false, radius: CORNER.large, fill: "raised", border: "line", shadow: FLOATING, enter: "menu", over: { key: field, side: "bottom", align: "start", gap: 4 }, role: "group", label: "Choose a date and a time" },
        col({ grow: 1, basis: 0, h: HIGH }, calendarTree({ ...monthOf(shown ?? day, { from: day }), at: inTimes ? undefined : day }, "form")),
        col({ key: "times", scroll: "y", w: 78, h: HIGH, pl: 6, pr: 4, sides: [0, 0, 0, 1], border: "line" }, TIMES.map((one) => timeNode(one, time, inTimes && one === time))))];
    },
  };
}
