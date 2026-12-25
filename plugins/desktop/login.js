/** The door: the name and the password of who opens the window. */
import { button, col, field, text } from "./elements.js";

const labeled = (label, node) => col({ gap: 5, wide: true }, text(label, { size: 13, weight: 500 }), node);

/** @param {{ problem?: string, busy?: boolean, name?: string }} how */
export function doorTree({ problem, busy, name = "" }) {
  const send = ["login"];
  return col({ wide: true, tall: true, middle: true, center: true, fill: "back", drag: true },
    col({ w: 340, gap: 15 },
      col({ gap: 4 },
        text("Log in to guri", { size: 24, line: 32, weight: 600, role: "heading" }),
        text("Your channels and your agents, on this gateway.", { color: "quiet", wrap: true })),
      labeled("Username", field("name", { value: name, submit: ["focus", "password"], label: "Username" })),
      labeled("Password", field("password", { secret: true, submit: send, label: "Password" })),
      problem && text(problem, { color: "bad", size: 13, wrap: true, role: "status" }),
      button("Log in", send, "primary", { h: 36, off: busy })));
}
