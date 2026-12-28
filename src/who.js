/** Who is who, the same way in every screen that draws them, and in what the gateway writes for people. The browser loads this file too. */
import { titleOf } from "./view.js";

const COLORS = ["#0b7285", "#2b7a3d", "#8a5a00", "#6741d9", "#a8326b", "#2f5fb3"]; // for who did not choose one

const find = (app, name) => app.agents().find((one) => one.name === name);

/** Whether it answers by itself. The rest are people. */
export const isAgent = (app, name) => Boolean(find(app, name)?.model);

/** The file of the picture that somebody chose, or nothing for their little animal. */
export const pictureOf = (app, name) => find(app, name)?.picture ?? undefined;

export const colorOf = (app, name) => app.colorOf(name) ?? COLORS[[...name].reduce((sum, letter) => (sum * 37 + letter.codePointAt(0)) % 9973, 0) % COLORS.length];

/** The full name of somebody, which goes in gray beside their @user name. Empty if they have none. */
export const fullnameOf = (app, name) => find(app, name)?.fullname ?? "";

/** A user name as it is shown where somebody is looked for or mentioned, also the one of a private conversation, like @Guri/trip. It is stored without capitals. */
export const userName = (name) => name.replace(/^@?./u, (start) => `@${start.replace("@", "").toUpperCase()}`);

const NAMED = /```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`|\bhttps?:\/\/\S+|(?<![\w.@/=-])@([a-z0-9_-]+)/gi; // the names that mentionsOf() finds, and codes and addresses, which stay as they are

/** A text as it is drawn, with the user names of who is there as userName() says them. It is as long as the one that was written. */
export const withNames = (app, text) => text?.includes("@") ? text.replace(NAMED, (whole, name) => name && find(app, name.toLowerCase()) ? userName(name) : whole) : text;

/** A name as it is compared, without what two that look the same can have different. */
const folded = (name) => name.normalize("NFKD").toLowerCase().replaceAll("ı", "i").replace(/[^\p{L}\p{N}]/gu, "") || name; // one of only signs or emojis has nothing else to compare
const folds = new Map(); // of the names that are there, which each message of a conversation compares
const foldOf = (name) => folds.get(name) ?? folds.set(name, folded(name)).get(name);

/**
 * The name that is shown of a person or an agent: the full one, or else the user name with no @. Where somebody is looked for or mentioned it is userName().
 * @param {{ agents: () => readonly any[] }} app a screen, or the gateway
 * @param {string} name the user name
 * @param {number} [at] when they wrote what it goes with: before `since` it was another one, who had the same user name
 */
export function shownName(app, name, at) {
  const everybody = app.agents();
  const { fullname, since } = everybody.find((one) => one.name === name) ?? {};
  if (at < since) return name;
  const shown = fullname || name;
  const same = foldOf(shown);
  return everybody.some((one) => one.name !== name && [one.name, one.fullname ?? ""].some((other) => foldOf(other) === same)) ? `${shown} ${userName(name)}` : shown;
}

/** A private conversation as it is stored, however the user name of who it is with was written. */
export const storedAs = (place) => place.replace(/^@[^/]+/, (user) => user.toLowerCase());

/** A place where it is only read: a private conversation has the name that is shown of who it is with, and a page is its title. */
export function shownPlace(app, place) {
  const [first, ...inside] = place.split("/");
  return first.startsWith("@") ? [shownName(app, first.slice(1)), ...inside].join("/") : titleOf(app.views(), place);
}

/** A message with the names that are shown of who wrote it, who changed it, who wrote the one that it quotes, and who its task is of, each one in `called`, and with its text as it is `drawn`: the one in `content` is what was written. */
export function signed(app, { content: { quote, offer, ...content }, edited, ...message }) {
  const called = (name) => name && shownName(app, name, message.at);
  return {
    ...message, called: shownName(app, message.author, message.at), drawn: withNames(app, content.text), edited: edited && { ...edited, called: shownName(app, edited.author, edited.at) },
    content: { ...content, quote: quote && { ...quote, called: quote.author && shownName(app, quote.author, quote.at), text: withNames(app, quote.text) }, offer: offer && { ...offer, goal: withNames(app, offer.goal), called: { to: called(offer.to), offered: called(offer.offered) } } },
  };
}
