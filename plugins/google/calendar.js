/** The calendar of the person who asks, for the agents: https://developers.google.com/workspace/calendar/api/v3/reference/events */
import { Fatal, cut } from "guri";
import { asData, open } from "./api.js";

const EVENTS = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const MAX_EVENTS = 50;
const MAX_TEXT = 500;
const USUAL_DAYS = 7;
const DAY_MS = 86_400_000;
const WHEN = "write it like 2027-01-31T09:00, or 2027-01-31 for the whole day";

const isDay = (text) => text.length === 10;
const plusDays = (day, count) => new Date(Date.parse(day) + count * DAY_MS).toISOString().slice(0, 10);

/** @returns {string} a day, or a day and an hour, which without an offset is one of the calendar */
function timeOf(value) {
  const text = String(value ?? "").trim().replace(" ", "T");
  const [, day] = text.match(/^(\d{4}-\d\d-\d\d)(T\d\d:\d\d(:\d\d)?(Z|[+-]\d\d:\d\d)?)?$/) ?? [];
  if (!day || Number.isNaN(Date.parse(text)) || plusDays(day, 0) !== day) throw new Fatal(`"${cut(text, 50)}" is not a time: ${WHEN}`);
  return text;
}

/** The hour that a clock of the zone has, as if it was UTC. */
const clockOf = (ms, zone) => Date.parse(`${new Date(ms).toLocaleString("sv", { timeZone: zone }).replace(" ", "T")}Z`);

/** To search, Google wants the exact moment, and not an hour of the calendar. */
function momentOf(text, zone) {
  if (/(Z|[+-]\d\d:\d\d)$/.test(text) && !isDay(text)) return new Date(text).toISOString();
  const clock = Date.parse(`${isDay(text) ? `${text}T00:00` : text}Z`);
  const near = clock - (clockOf(clock, zone) - clock);
  return new Date(near - (clockOf(near, zone) - clock)).toISOString(); // again, because the offset can change in between
}

const zoneOf = async ({ ask }) => (await ask(EVENTS, { query: { maxResults: 1, fields: "timeZone" } })).timeZone;

/** In Google a whole day ends in the next one, and here in itself. */
const endOf = ({ date, dateTime }) => date ? plusDays(date, -1) : dateTime;
const describe = ({ id, summary, start, end, location, description, attendees, status }) => JSON.stringify({
  id, title: summary, start: start?.date ?? start?.dateTime, end: end && endOf(end), place: location, text: description && cut(description, MAX_TEXT),
  guests: attendees?.map(({ email, responseStatus: said }) => `${email} (${said})`), status: status === "confirmed" ? undefined : status,
});

/** GET /google/events */
export async function list({ from, to, q }, who) {
  const account = await open(who, "see");
  const zone = await zoneOf(account);
  const start = momentOf(from ? timeOf(from) : new Date().toISOString().slice(0, 19) + "Z", zone);
  const last = to && timeOf(to);
  const end = last ? momentOf(isDay(last) ? plusDays(last, 1) : last, zone) : new Date(Date.parse(start) + USUAL_DAYS * DAY_MS).toISOString();
  if (end <= start) throw new Fatal("to has to be after from");
  const { items = [], nextPageToken: more } = await account.ask(EVENTS, { query: { timeMin: start, timeMax: end, q, singleEvents: true, orderBy: "startTime", maxResults: MAX_EVENTS } });
  const about = `The hours of the calendar are of ${zone}.`;
  if (!items.length) return `There is nothing from ${start} to ${end}. ${about}`;
  return `${asData(`Events of ${account.person}`, items.map(describe).join("\n"))}\n${about}${more ? " There is more: ask again from the last one." : ""}`;
}
