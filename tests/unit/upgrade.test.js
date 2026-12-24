import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { close, createData, createGuri } from "../setup.js";

const OLD = `
  CREATE TABLE statuses (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, key TEXT UNIQUE, pinned INTEGER NOT NULL DEFAULT 0, collapsed INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL);
  CREATE TABLE channels (id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE, status INTEGER REFERENCES statuses(id) ON DELETE SET NULL, goal TEXT, description TEXT, deadline TEXT, position INTEGER);
  CREATE TABLE agents (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, model TEXT, password TEXT, channels TEXT NOT NULL DEFAULT '[]', color TEXT);
  CREATE TABLE messages (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, channel INTEGER NOT NULL REFERENCES channels(id), author INTEGER NOT NULL REFERENCES agents(id), content TEXT NOT NULL, read INTEGER REFERENCES messages(id));
  CREATE TABLE models (name TEXT);
  CREATE TABLE ui (ui TEXT, feature TEXT, plugin TEXT, function TEXT);
  INSERT INTO ui VALUES ('tui', 'ui/open', 'tui', 'start');
  INSERT INTO channels (id, path) VALUES (1, 'terminal'), (7, 'terminal/trip');
  INSERT INTO agents (id, name, model, channels) VALUES (1, 'guri', 'sonnet', '[]'), (2, 'emilia', NULL, '["terminal","terminal/trip"]');
  INSERT INTO messages VALUES (1, 5, 1, 2, '{"text":"opened a subchannel","child":"terminal/trip"}', NULL), (2, 6, 7, 2, '{"text":"hello"}', NULL);`;

test("the database of an older guri is changed once, and a copy stays", () => {
  const dir = createData();
  const old = new Database(join(dir, "chat.db"), { create: true });
  old.exec(OLD);
  old.close();
  const copies = () => readdirSync(dir).filter((name) => name.startsWith("chat-version-0-"));

  for (let i = 0; i < 2; i++) {
    const guri = createGuri(dir);
    expect(JSON.parse(guri.sql("SELECT channels FROM agents WHERE name = 'emilia'")[0].channels)).toEqual([1, 7]);
    expect(guri.agent("emilia").channels).toEqual(["terminal", "terminal/trip"]);
    expect(guri.find("TRUE").map(({ content }) => content)).toEqual([{ text: "opened a subchannel", child: 7 }, { text: "hello" }]);
    expect(guri.sql("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").map(({ name }) => name)).toEqual(["agents", "channels", "messages", "statuses", "ui"]);
    expect(guri.sql("SELECT * FROM ui")).toEqual([]);
    close(guri);
    expect(copies()).toHaveLength(1);
  }
  const copy = new Database(join(dir, copies()[0]), { readonly: true });
  expect(copy.query("SELECT channels FROM agents WHERE id = 2").get().channels).toContain("terminal/trip");
});
