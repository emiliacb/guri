/** Who is who, the same way in every screen that draws them. The browser loads this file too. */
const COLORS = ["#0b7285", "#2b7a3d", "#8a5a00", "#6741d9", "#a8326b", "#2f5fb3"]; // for who did not choose one

/** Whether it answers by itself. The rest are people. */
export const isAgent = (app, name) => app.agents().some((one) => one.name === name && one.model);

export const colorOf = (app, name) => app.colorOf(name) ?? COLORS[[...name].reduce((sum, letter) => (sum * 37 + letter.codePointAt(0)) % 9973, 0) % COLORS.length];
