/** What the owner reads that a plugin can do, before the yes: only what spends, runs, writes, changes or deletes, in the order of the lines. */
const SAYS = [
  ["spend your key with a model, as often as it wants", "model/ask"],
  ["do anything that your bots can do", "path/call"],
  ["run commands in the computers of your agents", "bash/run", "program/run", "program/turn", "program/note"],
  ["say when the computers of your bots stop, and have them stopped", "agent/stops", "agent/closing"],
  ["write messages, also in the name of others", "POST /messages", "bridge/receive", "later/save", "later/again", "later/change"],
  ["change and delete messages", "PATCH /messages/:id", "DELETE /messages/:id"],
  ["replace the sentence of a chat", "chat/summary"],
  ["replace the texts in its own channel", "own/keep", "own/mark"],
  ["delete the channels inside its own", "own/delete"],
  ["write, move and delete messages of its own channel", "own/put", "own/move", "own/drop"],
  ["attach something in the conversation where it is asked for, and take it back", "attached/put", "attached/asked", "attached/own", "attached/drop"],
  ["offer tasks in the conversations that it hears", "message/offer"],
  ["say that a text in its own channel is right, in the name of who asks", "own/verify"],
  ["create and change channels, and who is in them", "POST /channels", "PATCH /channels/:channel", "PUT /channels/:channel/members/:name", "DELETE /channels/:channel/members/:name", "own/open"],
  ["create and change bots and people", "POST /agents", "PATCH /agents/:name", "PATCH /agents/:name/config"],
  ["ask, answer and end chats", "POST /channels/:channel/questions", "POST /channels/:channel/answers", "POST /channels/:channel/progress", "chat/ask", "chat/done", "chat/failed", "chat/wait"],
  ["archive chats, and stop what was going on", "POST /channels/:channel/archive", "DELETE /channels/:channel/turn", "later/stop"],
  ["change what every channel of guri has", "PATCH /config"],
  ["change the name of this guri", "PUT /name"],
  ["change the address of this guri", "PUT /url"],
  ["change its own settings", "config/save"],
  ["create, change and delete statuses", "PUT /statuses/:name", "DELETE /statuses/:name"],
  ["read, change and delete what others keep in the bucket of the gateway", "bucket/find"],
  ["keep and remove your accounts and secrets", "secret/save", "PUT /agents/:name/accounts/:model", "DELETE /agents/:name/accounts/:model"],
  ["let another program act as whoever gives it their password", "login/grant"],
  ["log in with outside accounts, and check your password", "login/link", "login/open", "login/check", "DELETE /logins/:way"],
  ["send notices to the owner", "plugin/notice"],
  ["change what bots remember, their model and colors", "agent/forget", "agent/compact", "agent/model", "agent/color"],
  ["add and remove stickers and images", "POST /stickers", "DELETE /stickers/:name", "POST /images"],
  ["change your notices, shortcuts and screen", "PUT /agents/:name/away", "PUT /channels/:channel/subscription", "PUT /keys", "PUT /colors", "PATCH /sidebars", "PUT /sidebars", "PATCH /favorites", "PUT /usual", "session/quit"],
];
/** The ones that are not said, as each GET: they only read, which the sentence before the list already says, or are how a plugin works. */
export const QUIET = ["secret/read", "chat/read", "message/before", "own/read", "attached/list", "attached/read", "attached/asked", "attached/own", "later/list", "agent/heard", "agent/working", "agent/programs", "agent/nono", "model/offered", "person/access", "pass/keep", "view/refresh", "agent/machines/refresh", "PUT /screens/:screen"];
const LONGEST = 60; // characters of a text of a draft, or of another plugin

export const isSaid = (path) => SAYS.some(([, ...paths]) => paths.includes(path));

/** In one line and short, so a text of somebody else cannot pass for lines that guri says. */
export function oneLine(text) {
  const line = String(text).replace(/[\s\p{C}]+/gu, " ").trim();
  return line.length > LONGEST ? `${line.slice(0, LONGEST).trimEnd()}…` : line;
}

/** @param {import("./guri.js").Guri} guri @param {string[]} uses @param {string[]} does the paths of the draft, which would describe themselves @returns {string[]} */
export function canOf(guri, uses, does) {
  const others = [...new Set(uses)].filter((path) => !does.includes(path) && !path.startsWith("GET ") && !QUIET.includes(path) && !isSaid(path)).map((path) => {
    const help = guri.paths.get(path)?.help;
    return `use ${oneLine(path)}${help ? `: ${oneLine(help)}` : ""}`;
  });
  return [...SAYS.filter(([, ...paths]) => paths.some((path) => uses.includes(path))).map(([says]) => says), ...others];
}
