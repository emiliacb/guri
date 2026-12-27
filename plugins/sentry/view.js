/** The errors in the screens of a person: the list, one of them, and what they change of it in Sentry. */
import { accountOf } from "./sentry.js";
import { list, one, update, people, wrong } from "./client.js";

const MAX_FRAMES = 12;
const TAGS = ["environment", "release", "runtime", "runtime.name", "os.name", "browser.name", "transaction", "handled", "mechanism"];
const UNITS = [["day", 86_400_000], ["h", 3_600_000], ["min", 60_000]];

export const counted = (count, what) => `${Number(count).toLocaleString("en-US")} ${Number(count) === 1 ? what : what === "person" ? "people" : `${what}s`}`;

/** Without a zone: the gateway can be far from who reads it. */
export function ago(date) {
  const ms = Date.now() - Date.parse(date);
  if (Number.isNaN(ms)) return "at an unknown time";
  const [unit, size] = UNITS.find(([, size]) => ms >= size) ?? [];
  const count = Math.floor(ms / size);
  return unit ? `${unit === "day" ? counted(count, unit) : `${count} ${unit}`} ago` : "just now";
}

const entryOf = (event, type) => event?.entries?.find((entry) => entry.type === type)?.data;
const placeOf = ({ filename, module, lineNo }) => `${filename || module || "somewhere"}${lineNo ? `:${lineNo}` : ""}`;

/** The frames of an exception, the one that failed first. Only the ones of the program, if Sentry knows which ones are. */
function framesOf({ stacktrace }) {
  const all = (stacktrace?.frames ?? []).toReversed();
  const own = all.filter(({ inApp }) => inApp);
  return (own.length ? own : all).slice(0, MAX_FRAMES).map((frame) => ({
    place: placeOf(frame), name: frame.function ?? "",
    code: (frame.context ?? []).find(([number]) => number === frame.lineNo)?.[1]?.trim() ?? "",
    around: (frame.context ?? []).map(([number, text]) => `${number === frame.lineNo ? ">" : " "} ${number} ${text ?? ""}`),
  }));
}

/** What failed the last time: each exception, the last one to be thrown first, or only a message. */
export function failuresOf(event) {
  const thrown = (entryOf(event, "exception")?.values ?? []).toReversed().map((one) => ({ type: one.type ?? "Error", value: one.value ?? "", frames: framesOf(one) }));
  if (thrown.length) return thrown;
  const text = entryOf(event, "message")?.formatted ?? event?.message;
  return text ? [{ type: "Message", value: text, frames: [] }] : [];
}

export const tagsOf = (event) => (event?.tags ?? []).filter(({ key }) => TAGS.includes(key));

const WIDE = 72; // characters of a text that fit in a row
const MAX_ROWS = 8; // of one text
const STATUSES = ["resolved", "unresolved"];

/** @type {Map<string, { issue?: string, cursor?: string, people?: boolean }>} what each session has open */
const shown = new Map();
let looked = 0; // when a screen asked for the view last
const wasLooked = (ms) => Date.now() - looked < ms;
const keyOf = ({ dir, person, screen }) => `${dir} ${person} ${screen?.id}`;

const showing = (title, input = {}) => ({ title, path: "PUT /sentry/shown", input });

/** A long text, in as many rows as it needs, because a row is one line. */
function rowsOf(id, title, text) {
  const lines = String(text).replace(/\s+/g, " ").trim().match(new RegExp(`.{1,${WIDE}}(?=\\s|$)|\\S{${WIDE}}`, "g")) ?? [];
  const cut = lines.length > MAX_ROWS ? [...lines.slice(0, MAX_ROWS), "…"] : lines;
  return cut.map((line, i) => ({ id: `${id} ${i}`, title: i ? "…" : title, text: line.trim() }));
}

const problemRow = (problem) => problem ? [{ id: "problem", title: "This is from before", text: problem }] : [];

function listed({ issues, next, previous, problem }, { cursor }) {
  const rows = issues.map(({ id, title, project, count, lastSeen, substatus }) => ({
    id, title: title || "An error without a name", text: [substatus === "regressed" && "it came back", project?.slug, counted(count, "time"), ago(lastSeen)].filter(Boolean).join(" · "), actions: [showing("open", { issue: id })],
  }));
  const pages = [cursor && { id: "first", title: "Go back to the first ones", actions: [showing("go back")] }, next && { id: "next", title: "Show the ones before these", actions: [showing("show", { cursor: next })] }];
  const none = !rows.length && [{ id: "none", title: previous || cursor ? "There are no more errors" : "There are no open errors", text: "When there is one, it is here within a minute" }];
  return { title: "Errors", rows: [...problemRow(problem), ...(none || rows), ...pages.filter(Boolean)] };
}

/** The last two names of a path say more than the first ones. */
const shortOf = (place) => place.split("/").slice(-2).join("/");

async function opened({ issue, event, problem }, { call }) {
  const { id, shortId, title, status, count, userCount, firstSeen, lastSeen, project, assignedTo, permalink } = issue;
  const bots = (await call("GET /agents")).filter(({ model }) => model);
  const change = (name, input) => ({ title: name, path: "PATCH /sentry/issues/:issue", input: { issue: id, ...input } });
  const isOpen = status === "unresolved";
  const failures = failuresOf(event);
  const inGroup = (name, rows) => rows.map((row) => ({ status: name, ...row }));
  return {
    title: title || shortId,
    rows: [
      { id: "back", title: "Back to all the errors", actions: [showing("go back")] },
      ...problemRow(problem),
      ...inGroup("What to do", [
        ...bots.map(({ name }) => ({ id: `ask ${name}`, title: `Ask @${name} to solve it`, text: "In a channel of its own", actions: [{ title: "ask", path: "POST /sentry/issues/:issue/chats", input: { issue: id, agent: name } }] })),
        isOpen ? { id: "resolve", title: "Resolve it", text: "For everybody in Sentry", actions: [change("resolve", { status: "resolved" })] } : { id: "reopen", title: "Open it again", text: `It is ${status}`, actions: [change("open again", { status: "unresolved" })] },
        { id: "assign", title: "Assign it", text: assignedTo?.name ?? "Nobody has it", actions: [showing("assign", { issue: id, people: true })] },
      ]),
      ...failures.flatMap(({ type, value, frames }, i) => inGroup(i ? `Caused by ${type}` : "Where it failed the last time", [
        ...rowsOf(`says ${i}`, type, value),
        ...frames.map(({ place, name, code }, at) => ({ id: `frame ${i} ${at}`, title: shortOf(place), text: (code || name).slice(0, WIDE) })),
      ])),
      ...inGroup("About it", [
        ...(event ? [] : [{ id: "gone", title: "Sentry does not have its last event anymore" }]),
        { id: "project", title: shortId, text: project?.name ?? project?.slug },
        { id: "count", title: counted(count, "time"), text: `to ${counted(userCount ?? 0, "person")}` },
        { id: "first", title: "The first time", text: ago(firstSeen) },
        { id: "last", title: "The last time", text: ago(lastSeen) },
        ...tagsOf(event).filter(({ key }) => ["environment", "release"].includes(key)).map(({ key, value }) => ({ id: key, title: key[0].toUpperCase() + key.slice(1), text: value })),
        ...(permalink ? [{ id: "link", title: "In Sentry", text: permalink }] : []),
      ]),
    ],
  };
}

const chooser = ({ issue }, { people: all, more }) => ({
  title: `Assign ${issue.shortId}`,
  rows: [
    { id: "back", title: "Back to the error", actions: [showing("go back", { issue: issue.id })] },
    ...all.map(({ id, name }) => ({ id: `person ${id}`, title: name, text: issue.assignedTo?.type === "user" && issue.assignedTo.id === id ? "has it now" : "", status: "People of Sentry", actions: [{ title: "assign", path: "PATCH /sentry/issues/:issue", input: { issue: issue.id, assignedTo: `user:${id}` } }] })),
    ...(more ? [{ id: "more", title: "There are more people", text: "Assign it to them in Sentry", status: "People of Sentry" }] : []),
  ],
});

const UNCONNECTED = { title: "Errors", rows: [
  { id: "make", title: "1. Create a personal token in Sentry", text: "With org:read, event:read, event:write, member:read" },
  { id: "give", title: "2. Give it to guri", text: "In Accounts of your settings" },
  { id: "see", title: "3. Come back here", text: "Only you see your errors, and no agent can read the key" },
] };

/** GET /sentry */
export async function view(_, who) {
  looked = Date.now();
  const account = await accountOf(who);
  if (!account) return UNCONNECTED;
  const what = shown.get(keyOf(who)) ?? {};
  if (!what.issue) return listed(await list(account, what), what);
  try {
    const found = await one(account, what.issue);
    return what.people ? chooser(found, await people(account)) : await opened(found, who);
  } catch (error) { return { title: "Errors", rows: [{ id: "back", title: "Go back", actions: [showing("go back", what.people ? { issue: what.issue } : {})] }, { id: "wrong", title: "It cannot be shown", text: error.message }] }; }
}

/** PUT /sentry/shown */
export function show({ issue, cursor, people: choosing }, who) {
  if (cursor !== undefined && !/^[\d:]{1,60}$/.test(cursor)) throw wrong("That is not a page");
  shown.set(keyOf(who), { issue, cursor, people: choosing });
}

/** PATCH /sentry/issues/:issue */
export async function change({ issue, status, assignedTo }, who) {
  if (status !== undefined && !STATUSES.includes(status)) throw wrong(`The status can be ${STATUSES.join(" or ")}`);
  if (assignedTo !== undefined && !/^(user|team):\d{1,20}$/.test(assignedTo)) throw wrong("It is assigned to one like user:12 or team:3");
  if (status === undefined && assignedTo === undefined) throw wrong("Say what to change");
  const account = await accountOf(who);
  if (!account) throw wrong("Connect Sentry first, in Accounts of the settings");
  await update(account, issue, { status, assignedTo });
  const mine = shown.get(keyOf(who));
  if (mine?.people) mine.people = false;
  await who.call("view/refresh", { path: "GET /sentry" });
}

/** service/sentry/open. The screens that show the errors ask for them again each minute. */
export async function attend(_, { call, signal }) {
  while (!signal.aborted) {
    await Bun.sleep(60_000);
    if (wasLooked(120_000)) await call("view/refresh", { path: "GET /sentry" }).catch(() => {});
  }
}
