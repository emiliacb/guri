/** The dialog that asks for something: a yes, a secret, or what a setting needs. There is one at a time. */
import { isLink, withoutSpaces } from "guri/ui";
import { createPicker } from "./calendar.js";
import { CORNER, arrow, button, col, dialog, field, iconButton, linkText, row, text } from "./elements.js";

const isWritten = ({ type }) => type !== "choice";
const keyOf = (i) => `form ${i}`;

function inputNode({ title, help, type, kind, value, choices, again, time }, i, next, chosen, isOpen) {
  const label = again === "again" ? `${title}, again` : title;
  const timed = time !== undefined;
  const input = type === "choice"
    ? row({ key: `choice ${i}`, h: 38, px: 12, radius: CORNER.medium, wide: true, border: "strong", hover: "hover", framed: true, role: "button", label, do: ["form", "choices", i] }, text(choices.find((one) => one.value === chosen)?.title ?? "Choose one", { grow: 1 }), arrow(isOpen, { size: 14 }))
    : field(keyOf(i), { label, value: String(value ?? ""), secret: type === "secret", ...(kind === "long" ? { long: true, minh: 120, maxh: 260 } : { submit: !next ? ["form", "save"] : ["focus", isWritten(next) ? keyOf(i + 1) : `choice ${i + 1}`] }), ...(timed && { hint: "2027-01-31 09:00" }), keys: { escape: ["form", "cancel"], "main+enter": ["form", "save"], ...(timed && { down: ["form", "pick", i] }) } });
  const said = choices?.find((one) => one.value === chosen)?.help ?? help;
  return col({ gap: 5, wide: true }, text(label, { size: 13, weight: 500 }), timed ? col({ key: `date ${i}`, wide: true }, input, iconButton("calendar", "Open the calendar", ["form", "pick", i], { key: `pick ${i}`, help: "Open the calendar", helpkeys: ["↓"], size: 16, pin: [5, 6, null, null], expanded: isOpen })) : input, said && !timed && again !== "again" && text(said, { size: 12.5, color: "quiet", wrap: true }));
}

/**
 * @param {{ window: any, redraw: () => void, focus: (key: string) => void, menu: any }} options
 */
export function createForm({ window, redraw, focus, menu }) {
  let form;
  let picker; // the calendar that is open next to a field

  function close() {
    picker = undefined;
    window.forget(...form.fields.map((_, i) => keyOf(i)));
    form = undefined;
    focus("draft");
    redraw();
  }

  const does = {
    pick(i) {
      if (picker) return does.picked();
      picker = createPicker({ field: `date ${i}`, read: () => window.field(keyOf(i)).text, write: (text) => window.write(keyOf(i), text), close: does.picked });
      focus(keyOf(i));
    },
    picked() { picker = undefined; },
    other() { form.isSure = !form.isSure; },
    cancel() {
      const { cancel } = form;
      close();
      cancel?.();
    },
    choices: (i) => menu.open(form.fields[i].title, () => [form.fields[i].choices.map(({ title, value }) => ({ title, checked: value === form.chosen[i], run() { form.chosen[i] = value; } }))], { key: `choice ${i}`, back: `choice ${i}` }),
    async save() {
      const mine = form;
      if (mine.busy) return;
      const read = () => mine.fields.map((one, i) => !isWritten(one) ? mine.chosen[i] : mine.command ? withoutSpaces(window.field(keyOf(i)).text) : window.field(keyOf(i)).text);
      const values = read();
      const empty = mine.fields.findIndex((one, i) => !one.optional && !values[i] && one.type !== "write");
      const different = mine.fields.findIndex(({ again }, i) => again === "again" && values[i] !== values[i - 1]);
      if (empty >= 0) mine.problem = `Write this first: ${mine.fields[empty].title}`;
      else if (different > 0) mine.problem = "They are not the same";
      else {
        Object.assign(mine, { busy: true, problem: "" });
        redraw();
        mine.problem = await mine.save(Object.fromEntries(mine.fields.map(({ name }, i) => [name, values[i]]).filter(([, value]) => value !== ""))) ?? "";
        mine.busy = false;
        if (form !== mine) return;
        if (!mine.problem) return close();
        if (read().some((value, i) => value !== values[i])) return redraw(); // somebody writes in it, and would lose it
      }
      const wrong = empty >= 0 ? empty : Math.max(different, 0);
      if (mine.fields[wrong] && isWritten(mine.fields[wrong])) {
        window.send({ select: keyOf(wrong) });
        focus(keyOf(wrong));
      }
      redraw();
    },
  };

  return {
    /** What is open, by the name that who opened it gave. */
    name: () => form?.name,
    isOpen: () => Boolean(form),
    /** With a field open, it has the keys. Without one they start in what takes nothing away. */
    keys: () => picker ? picker.keys : form.fields.some(isWritten) ? {} : { enter: ["form", form.label && form.isSure ? "save" : "cancel"], escape: ["form", "cancel"], ...(form.label && Object.fromEntries(["left", "right", "tab"].map((key) => [key, ["form", "other"]]))) },
    /**
     * @param {{ name?: string, title: string, help?: string, folder?: string, command?: string, fields?: any[], confirm?: string, label?: string, danger?: boolean, save?: (given: any) => Promise<string | void>, cancel?: () => void }} asked
     * `save` returns what is wrong, and then it stays open. Without a `label` there is nothing to save, only something to read
     */
    open(asked) {
      if (form) window.forget(...form.fields.map((_, i) => keyOf(i)));
      picker = undefined;
      const fields = (asked.fields ?? []).flatMap((one) => one.again ? [one, { ...one, again: "again" }] : [one]);
      form = { ...asked, fields, chosen: fields.map(({ value }) => value), problem: "", isSure: !asked.danger };
      fields.forEach((one, i) => { if (isWritten(one)) window.write(keyOf(i), String(one.value ?? "")); });
      focus(fields.some(isWritten) ? keyOf(fields.findIndex(isWritten)) : "");
      redraw();
    },
    /** Says something else in the place of its help. */
    tell(help) {
      if (form) form.help = help;
      redraw();
    },
    close() { if (form) close(); },
    act: (what, ...given) => form && (does[what] ?? picker?.act.bind(undefined, what))?.(...given),
    seen: () => picker?.seen(),
    /** @param {boolean} copied whether the command was just copied */
    tree(copied) {
      const { title, help, command, fields, confirm, folder, chosen, problem, busy, label, danger, isSure } = form;
      const ringed = (is) => !fields.some(isWritten) && danger && is;
      const says = (words) => words && text(words, { color: "quiet", wrap: true });
      /** What has a folder after it is read before a yes: it is not quiet, and a line that starts with a bullet is one of a list. */
      const lines = () => col({ gap: 3, wide: true }, help.split("\n").map((line) => !line ? col({ h: 6 })
        : line.startsWith("• ") ? row({ gap: 7, wide: true }, text("•"), text(line.slice(2), { wrap: true, grow: 1, basis: 0, shrink: true }))
          : text(line, { wrap: true })));
      return [dialog({ key: "form", w: 420, pad: 21, label: title, shrink: true }, ["form", "cancel"],
        text(title, { size: 16, weight: 600, track: -0.01, role: "heading", wrap: true }),
        col({ gap: 14, wide: true, pt: fields.length ? 8 : 6, shrink: true }, folder ? col({ key: "what it asks", gap: 14, wide: true, scroll: "y", shrink: true }, lines(), text(folder, { size: 12.5, color: "quiet", wrap: true })) : says(help),
          command && fields.length > 0 && says("Run this in a terminal of yours, and paste here what it gives you:"),
          command && row({ gap: 8, pl: 13, pr: 7, py: 7, radius: CORNER.large, fill: "back", border: "line", wide: true }, (isLink(command) ? linkText : text)(command, { mono: true, size: 13, line: 15, select: true, grow: 1, basis: 0, shrink: true, ...(fields.length ? { cut: true } : { anywhere: true }) }), button(copied ? "Copied" : "Copy", ["copy", command], "", { minw: 82, small: true, icon: copied ? "check" : "copy", sign: 14, key: "copy the command" })),
          fields.map((one, i) => inputNode(one, i, fields[i + 1], chosen[i], menu.isAt(`choice ${i}`) || picker?.field === `date ${i}`)),
          says(confirm),
          problem && text(problem, { size: 13, color: "bad", wrap: true, role: "status" }),
          row({ gap: 8, end: true, wide: true, pt: fields.length ? 4 : command ? 0 : 6 }, label ? [button("Cancel", ["form", "cancel"], "", { key: "cancel", ring: ringed(!isSure) }), button(label, ["form", "save"], danger ? "danger" : "primary", { key: "save", off: busy, ring: ringed(isSure) })] : button("Done", ["form", "cancel"], "primary", { key: "cancel" })))), picker?.tree()];
    },
  };
}
