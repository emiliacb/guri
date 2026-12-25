/** The door: the name and the password of who opens the window, or another way to log in. */
import { button, col, field, text } from "./elements.js";

const labeled = (label, node) => col({ gap: 5, wide: true }, text(label, { size: 13, weight: 500 }), node);

/** @param {{ ways: { name: string, title: string }[], problem?: string, busy?: boolean, waits?: string }} how `waits` is the way whose page is open in the browser */
export function doorTree({ ways, problem, busy, waits }) {
  const send = ["login"];
  return col({ wide: true, tall: true, middle: true, center: true, fill: "back", drag: true },
    col({ w: 320, gap: 14 },
      col({ gap: 6, pb: 6 },
        text("Log in to guri", { size: 22, line: 28.6, weight: 600, track: -0.02, role: "heading" }),
        text("Your channels and your agents, on this gateway.", { color: "quiet", wrap: true })),
      labeled("Username", field("name", { submit: ["focus", "password"], label: "Username" })),
      labeled("Password", field("password", { secret: true, submit: send, label: "Password" })),
      problem && text(problem, { color: "bad", size: 13, wrap: true, role: "status" }),
      button("Log in", send, "primary", { h: 40, off: busy }),
      ways.map(({ name, title }) => button(name === waits ? `Checking your account of ${title}…` : `Log in with ${title}`, ["login", name], "", { h: 40, off: busy })),
      ways.length > 0 && text(waits ? "Choose your account in the page that opened in your browser, and then this goes on by itself." : "The first time, log in with your password. Then link your account in Accounts of the settings.", { color: "quiet", size: 13, wrap: true })));
}
