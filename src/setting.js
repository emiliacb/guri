/** What makes each option of the settings, as settings.js says them. */

const COLORS = { Teal: "#0b7285", Green: "#2b7a3d", Violet: "#6a3fd8", Orange: "#b8502f", Brown: "#8a5a00" };
export const colorChoices = Object.entries(COLORS).map(([title, value]) => ({ value, title }));

/** What the color of a person changes, for that person. */
export const colorHelp = (hasPicture) => hasPicture ? "Your name in a terminal, and your little animal if you take your picture away" : "Your little animal, and your name in a terminal";

/** The choices, with the one that it has now even if nobody offers it. */
export const withNow = (choices, value, title = value) => value == null || choices.some((one) => one.value === value) ? choices : [...choices, { value, title }];

export const option = (type) => (name, title, help, facts) => ({ name, type, title, help, ...facts });
export const [text, write, choice, color, palette, secret, action, picture] = ["text", "write", "choice", "color", "palette", "secret", "action", "picture"].map(option);
export const list = (name, title, items) => option("list")(name, title, undefined, { items: items.map(({ options = [], ...item }) => ({ ...item, options: options.filter(Boolean) })) });
export const change = (path, input, field) => ({ path, input, field });
/** An action that takes something away, so it asks before. */
export const ending = (name, title, help, label, confirm, does) => action(name, title, help, { label, confirm, danger: true, change: does });

/** @type {import("./settings.js").Field} */
export const MINE = { name: "password", title: "Your password", help: "To be sure that it is you", type: "secret" };

/** The channels with a value of their own go over what is chosen in the settings. */
export function ownNote(guri, name) {
  const count = Object.values(guri.config.channels).filter((settings) => settings?.[name] !== undefined).length;
  return count ? `${count === 1 ? "1 channel has its own" : `${count} channels have their own`} in config.json, which stays` : undefined;
}
