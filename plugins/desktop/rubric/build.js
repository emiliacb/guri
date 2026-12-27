/** Makes the rest of this folder from a copy of Rubric, with `bun build.js <its folder> <its revision>`. It needs Blood and a Mac with Apple silicon, which is what the library is for. What it makes is in the repository, so to build the desktop only Rust is needed. */
import { join } from "node:path";

const [, , from, revision] = process.argv;
const says = `// Rubric ${revision}, MIT (LICENSE). Made by build.js\n`;
const read = (path) => Bun.file(join(from, path)).text();
const write = (path, text) => Bun.write(join(import.meta.dir, path), text);

const library = join(import.meta.dir, "librubric.a");
await Bun.$`blood build editor --release --emit staticlib -o ${library} && strip -x -S ${library}`.cwd(from);
for await (const file of new Bun.Glob("*.rs").scan(join(from, "window/src"))) if (file !== "main.rs") await write(`src/${file}`, `${says}${await read(`window/src/${file}`)}`);
await write("src/markdown.rs", `${says}${await read("plugins/markdown/markdown.rs")}`);
await write("src/lib.rs", `${says}${(await read("window/src/lib.rs")).replace(/#\[path = .*\]\n/, "")}`);
await write("Cargo.toml", (await read("window/Cargo.toml")).replace(/\n# Without[^]*$/, "")); // the desktop is its workspace
await write("LICENSE", await read("LICENSE"));
