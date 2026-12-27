/** Many random changes to who reads each channel of a sealed database: after each one, everybody together still reads all that was said. */
import { expect, test } from "bun:test";
import { join } from "node:path";
import { revert } from "../../src/locks.js";
import { newKey } from "../../src/sealed.js";
import { newFolder } from "../folders.js";
import { PEOPLE, close, create, out, say, settle } from "../sealed.js";

const SEEDS = Number(process.env.SEEDS ?? 20); // more of them look for more combinations

/** A world that changes at random: who has a password, who is in each channel, which ones are private and where the bot reads. */
function randomWorld(seed) {
  const random = (many) => { seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0; return Math.floor(seed / 2 ** 32 * many); };
  const some = (list) => list[random(list.length)];
  const paths = ["top", "top/mid", "top/mid/low", "top/side", "ana/emilia"];
  const above = (path) => path.slice(0, path.lastIndexOf("/"));
  const isOwn = (path) => !path.includes("/") || path === "ana/emilia" || world.fences.has(path);
  const world = {
    goals: new Map(), fences: new Set(["top/mid", "top/mid/low", "top/side"].filter(() => random(2))), bots: new Set(), said: new Map(), done: [],
    members: Object.fromEntries(paths.map((path) => [path, new Set(path === "ana/emilia" ? ["ana", "emilia"] : [some(PEOPLE), some(PEOPLE)])])),
    pass: Object.fromEntries(PEOPLE.map((name) => [name, newKey()])), codes: {}, out: new Set(),
    isIn: (name, path) => world.members[path].has(name) || (!isOwn(path) && world.isIn(name, above(path))),
  };
  const rule = (db) => Object.assign(db, { fenced: (path) => world.fences.has(path), byItself: (path) => world.bots.has(path), isIn: world.isIn });
  const start = (dir) => rule(create(dir));
  let db = start();
  const login = (name) => {
    db.locks.unlock(name, world.pass[name]);
    world.codes[name] ??= db.locks.code(name);
  };
  const recover = (to, name) => { if (to.locks.needsCode(name)) to.locks.recover(name, world.codes[name], world.pass[name]); };
  const giveAnother = (to, name) => {
    to.sql("UPDATE agents SET password = 'a hash' WHERE name = ?", name);
    to.locks.unlock(name, world.pass[name]);
  };
  PEOPLE.forEach(login);
  for (const path of paths.filter((path) => path !== "top/side")) world.said.set(say(db, path, `first in ${path}`).id, { path, text: `first in ${path}` });
  const steps = {
    say(path) {
      const text = `said ${world.said.size}`;
      try { world.said.set(say(db, path, text).id, { path, text }); } catch (error) { if (error.status !== 423) throw error; }
    },
    goal(path) {
      const goal = `goal ${world.done.length}`;
      try { db.editRow("channels", db.channelId(path), { goal }, "emilia"); } catch (error) { if (error.status === 423) return; throw error; }
      world.goals.set(path, goal);
    },
    date(path) { db.editRow("channels", db.channelId(path), { deadline: String(world.done.length) }, "emilia"); },
    fence(path) { if (path.includes("/") && path !== "ana/emilia") world.fences.has(path) ? world.fences.delete(path) : world.fences.add(path); db.locks.settle(); },
    enter(path, name) { if (path !== "ana/emilia") world.members[path].add(name); db.locks.settle(); },
    leave(path, name) { if (path !== "ana/emilia" && world.members[path].size > 1) world.members[path].delete(name); db.locks.settle(); },
    bot(path) { world.bots.has(path) ? world.bots.delete(path) : world.bots.add(path); db.locks.settle(); },
    login(_, name) { if (!world.out.has(name)) login(name); },
    reset(_, name) {
      world.out.delete(name);
      world.pass[name] = newKey();
      giveAnother(db, name);
    },
    recover(_, name) { if (!world.out.has(name)) { login(name); recover(db, name); } },
    code(_, name) { if (!world.out.has(name)) { login(name); if (!db.locks.needsCode(name)) world.codes[name] = db.locks.code(name); } },
    fresh(_, name) { if (!world.out.has(name)) { login(name); recover(db, name); world.codes[name] = db.locks.fresh(name, world.pass[name]); } },
    out(_, name) {
      if (name === "emilia" || world.out.has(name)) return;
      world.out.add(name);
      out(db, name);
    },
    again() { close(db); db = start(db.dir); },
  };
  return {
    world, end: () => close(db),
    step() {
      const [name, path, person] = [some([...Object.keys(steps), "say", "say", "fence", "fence", "fence", "leave", "again", "again", "login"]), some(paths), some(PEOPLE)];
      world.done.push(`${name} ${path} ${person}`);
      steps[name](path, person);
    },
    /** What is not read in a copy of the file after everybody comes back, each one with what they have. */
    missing() {
      const dir = newFolder();
      db.sql("VACUUM INTO ?", join(dir, "chat.db"));
      const copy = start(dir);
      for (const name of PEOPLE) giveAnother(copy, name);
      for (const name of PEOPLE) recover(copy, name);
      const read = new Map(copy.find("TRUE").map(({ id, content }) => [id, content.text]));
      const lost = [...world.said].filter(([id, { text }]) => read.get(id) !== text).map(([, { path, text }]) => `${path}: ${text}`);
      const goals = new Map(copy.channelRows().map(({ path, goal }) => [path, goal]));
      lost.push(...[...world.goals].filter(([path, goal]) => goals.get(path) !== goal).map(([path, goal]) => `${path}: ${goal}`));
      const before = copy.find("TRUE");
      const apart = copy.channels().filter((path) => copy.locks.rootOf(path) !== copy.locks.ruleOf(path));
      if (!lost.length) revert(copy);
      const isSame = JSON.stringify(copy.find("TRUE")) === JSON.stringify(before);
      close(copy);
      return [...lost, ...apart, ...(isSame ? [] : ["not the same after the way back"])];
    },
  };
}

test("whatever happens to who reads each channel, nothing is lost", () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { world, step, missing, end } = randomWorld(seed);
    for (let i = 0; i < 40; i++) {
      try { step(); } catch (error) { throw new Error(`seed ${seed}: ${error.message}\n${world.done.join("\n")}`, { cause: error }); }
      expect(missing(), `seed ${seed}\n${world.done.join("\n")}`).toEqual([]);
    }
    end();
  }
}, 60_000);
