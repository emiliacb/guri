/** The people and the bots that are kept in memory. */
import { expect, test } from "bun:test";
import { seenBy } from "../../src/rows.js";
import { close, createGuri } from "../setup.js";

test("they are read once for any number of questions, and again after each write", () => {
  const guri = createGuri();
  const { query } = guri.db;
  let reads = 0;
  guri.db.query = (text) => {
    if (/FROM agents ORDER BY position/.test(text)) reads++;
    return query.call(guri.db, text);
  };
  for (const name of ["emilia", "ana", "emilia"]) seenBy(guri, name);
  guri.sql("UPDATE agents SET color = 'red' WHERE name = 'ana'");
  expect(guri.agent("ana").color).toBe("red");
  for (const name of ["emilia", "ana"]) seenBy(guri, name);
  expect(reads).toBeLessThanOrEqual(2);

  const position = () => guri.agents().map(({ name }) => name).indexOf("ana");
  guri.place("agents", "ana", guri.agents()[0].name);
  expect(position()).toBe(0);
  guri.saveAgent({ name: "bruno", model: null, password: null });
  expect(guri.agent("bruno").name).toBe("bruno");
  guri.sql("DELETE FROM seen WHERE agent = 'bruno'");
  guri.sql("DELETE FROM agents WHERE name = 'bruno' RETURNING name");
  expect(guri.agent("bruno")).toBeUndefined();
  expect(guri.owner()).toBe("emilia");
  guri.sql("UPDATE agents SET password = NULL");
  expect(guri.owner()).toBeUndefined();
  close(guri);
});

test("what a transaction that fails wrote is not kept, and nobody can change what the others get", () => {
  const guri = createGuri();
  expect(() => guri.db.transaction(() => {
    guri.sql("UPDATE agents SET color = 'red' WHERE name = 'ana'");
    expect(guri.agent("ana").color).toBe("red");
    throw new Error("it failed");
  })()).toThrow("it failed");
  expect(guri.agent("ana").color).toBeNull();
  expect(() => { guri.agent("ana").color = "red"; }).toThrow();
  expect(() => guri.agents().reverse()).toThrow();
  close(guri);
});
