/** The routines when the clock of the computer goes back. */
import { afterEach, expect, setSystemTime, test } from "bun:test";
import { attendRoutines, close, createGuri, settle, until } from "../setup.js";

const at = (text) => setSystemTime(new Date(`${text}Z`));
const count = (guri, name) => guri.find("c.path = ? AND m.content ->> '$.asked' IS NOT NULL", `routines/${name}`).length;
const routine = (guri, first, every, text) => guri.call("POST /routines", { first, every, text }, { person: "emilia" });

afterEach(() => setSystemTime());

test("a clock that was ahead and goes back does not silence them, and one that is corrected a little writes nothing twice", async () => {
  at("2030-01-01T08:00");
  const guri = createGuri();
  await routine(guri, "09:00", "1h", "x");
  await routine(guri, "2030-01-02T09:30", "once", "y");
  for (const [time, x, y] of [
    ["2030-01-01T10:00:00.500", 1, 0], ["2030-01-01T09:59:58", 1, 0], ["2030-01-01T10:00:01", 1, 0],
    ["2030-01-02T10:00", 2, 1], ["2030-01-02T11:00", 3, 1], // a day ahead
    ["2030-01-01T10:30", 4, 1], ["2030-01-01T10:31", 4, 1], ["2030-01-01T11:00", 5, 1],
    ["2030-01-02T10:00", 6, 1], ["2030-01-02T11:00", 7, 1],
  ]) {
    at(time);
    await attendRoutines(guri);
    await settle(guri);
    expect([time, count(guri, "x"), count(guri, "y")]).toEqual([time, x, y]);
  }
  close(guri);
});

test("the service looks again when the clock goes back while it waits", async () => {
  at("2030-01-01T08:00");
  const guri = createGuri();
  const ended = new AbortController();
  await routine(guri, "09:00", "1h", "x");
  at("2030-01-02T09:59:59.800");
  const service = guri.call("service/routines/open", {}, { signal: ended.signal });
  await until(() => count(guri, "x") === 1);
  at("2030-01-01T10:30");
  await until(() => count(guri, "x") === 2);
  ended.abort();
  await service;
  close(guri);
});
