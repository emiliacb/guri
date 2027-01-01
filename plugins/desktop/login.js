/** The door: the name and the password, another way to log in, or for who was invited, the password that they choose. */
import { FRAME, problemAt } from "guri/ui";
import { CORNER, button, col, field, text } from "./elements.js";

const labeled = (label, node) => col({ gap: 5, wide: true }, text(label, { size: 13, weight: 500 }), node);

/** @param {{ ways: { name: string, title: string }[], problem?: string, busy?: boolean, waits?: string, code?: string, first?: boolean, name?: string, isKept?: boolean, away?: any, opens?: boolean, others?: { name: string, address: string }[] }} how `name` is the one of the workspace, `isKept` whether it is in the list of the person, `away` is the error if it did not answer, `opens` whether it is being asked, `others` are the workspaces that the person can go to, `code` is the one of an invitation, `first` says that there is no owner yet, and `waits` is the way whose page is open in the browser */
export function doorTree({ ways, problem, busy, waits, code, first, away, opens, isKept, name = "guri", others = [] }) {
  const page = (...children) => col({ wide: true, tall: true, pad: FRAME, drag: true }, col({ wide: true, grow: 1, middle: true, center: true, radius: CORNER.large, fill: "page" }, col({ w: 320, gap: 14 }, children)));
  const heading = (words) => text(words, { wrap: true, size: 22, line: 28.6, weight: 600, track: -0.02, role: "heading" });
  if (opens) return page(text(`Opening ${name}…`, { color: "quiet", role: "status" }));
  if (away) return page(heading(problemAt(name, away)), button("Retry", ["retry"], "primary", { h: 40 }));
  const send = ["login"];
  const secret = code ? "New password" : "Password";
  const hint = code ? `You can also log in with your account of ${ways.map(({ title }) => title).join(" or ")}. If you link it now, you choose it after your password, which works as always.`
    : waits ? "Choose your account in the page that opened in your browser, and then this goes on by itself." : "The first time, log in with your password. Then link your account in Accounts of the settings.";
  return page(
    col({ gap: 6, pb: 6 },
      heading(code ? `Welcome to ${name}` : `Log in to ${name}`),
      text(code ? first ? "You are the first one here. Choose a username and a password. If your guri is on a server, write its address as the username." : "Somebody invited you. Write the username that they gave you and choose a password." : "Your channels and your agents, on this gateway.", { color: "quiet", wrap: true })),
    labeled("Username", field("name", { submit: ["focus", "password"], label: "Username" })),
    labeled(secret, field("password", { secret: true, submit: send, label: secret })),
    problem && text(problem, { color: "bad", size: 13, wrap: true, role: "status" }),
    button(code ? "Choose my password" : "Log in", send, "primary", { h: 40, off: busy }),
    ways.map(({ name: way, title }) => button(way === waits ? `Checking your account of ${title}…` : code ? `Choose it and link ${title}` : `Log in with ${title}`, ["login", way], "", { h: 40, off: busy })),
    ways.length > 0 && text(hint, { color: "quiet", size: 13, wrap: true }),
    others.map((one) => button(`Go to ${one.name}`, ["workspace", one.address], "", { h: 40 })),
    others.length > 0 && isKept && button("Leave this workspace", ["leave workspace"], "", { h: 40 }));
}
