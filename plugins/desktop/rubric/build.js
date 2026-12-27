/** Makes the rest of this folder from a copy of Rubric, but build.rs and without.rs, with `bun build.js <its folder> <its revision> [target…]`. Each target, as Rust calls it, gets its library in lib/, and the window uses the one of its computer. It needs Blood and a Mac with Apple silicon. What it makes is in the repository, so to build the desktop only Rust is needed. */
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const [, , from, revision, ...targets] = process.argv;
const says = `// Rubric ${revision}, MIT (LICENSE). Made by build.js\n`;
const read = (path) => Bun.file(join(from, path)).text();
const write = (path, text) => Bun.write(join(import.meta.dir, path), text);

/** Changes what is not in Rubric yet. */
function changed(text, changes) {
  for (const [before, after] of changes) {
    if (text.split(before).length !== 2) throw new Error(`Rubric does not have this once: ${before}`);
    text = text.replace(before, () => after);
  }
  return text;
}

// A line that is too long is hard to read, but a code needs the room.
const CHANGES = {
  "style.rs": [
    ["    pub padding: f32,\n", "    pub padding: f32,\n    /// The widest that a line can be, if it is not of a code or of a table.\n    pub widest: f32,\n"],
    ["padding: 20.0,", "padding: 20.0, widest: f32::INFINITY,"],
  ],
  "field.rs": [["let room = [if self.width > 0.0 { self.width } else { f32::INFINITY },", "let room = [if self.width > 0.0 { self.width } else { f32::INFINITY }.min(self.theme.widest),"], ["&whole, &theme, colors).w_full();\n    for (at, sign)", "&whole, &theme, colors).w_full().max_w(if whole.fill.is_some() { f32::INFINITY } else { theme.widest });\n    for (at, sign)"]],
};

for (const target of targets.length ? targets : ["aarch64-apple-darwin"]) {
  const folder = join(import.meta.dir, "lib", target);
  const library = join(folder, "librubric.a");
  mkdirSync(folder, { recursive: true });
  await Bun.$`blood build editor --release --emit staticlib --target ${target} -o ${library}`.cwd(from);
  if (target.includes("apple")) await Bun.$`strip -x -S ${library}`;
}
for await (const file of new Bun.Glob("*.rs").scan(join(from, "window/src"))) if (file !== "main.rs") await write(`src/${file}`, `${says}${changed(await read(`window/src/${file}`), CHANGES[file] ?? [])}`);
await write("src/markdown.rs", `${says}${await read("plugins/markdown/markdown.rs")}`);
await write("src/lib.rs", `${says}${(await read("window/src/lib.rs")).replace(/#\[path = .*\]\n/, "")}#[cfg(not(has_core))]
#[path = "../without.rs"]
mod without;

/// Whether there is an editor for this computer.
pub const HAS_CORE: bool = cfg!(has_core);
`);
await write("Cargo.toml", (await read("window/Cargo.toml")).replace(/\n# Without[^]*$/, "")); // the desktop is its workspace
await write("LICENSE", await read("LICENSE"));
