/** Makes ../rubric.js and ../rubric.css from a copy of Rubric, with `bun build.js <its folder> <its revision>`. It needs Blood. What it makes is in the repository, so the web opens without installing anything. */
import { join } from "node:path";

const [, , from, revision] = process.argv;
const wui = join(import.meta.dir, "..");
const says = `/* Rubric ${revision}, MIT (rubric/LICENSE). Made by rubric/build.js */\n`;
const read = (path) => Bun.file(join(from, path)).text();

await Bun.$`mkdir -p dist && blood build editor --release --target wasm32-unknown-unknown --emit cdylib -o dist/rubric.wasm`.cwd(from);
const { outputs: [bundle] } = await Bun.build({ entrypoints: [join(from, "web", "rubric.js")], minify: true, target: "browser" });
const core = Buffer.from(await Bun.file(join(from, "dist", "rubric.wasm")).arrayBuffer()).toString("base64");
await Bun.write(join(wui, "rubric.js"), `${says}${(await bundle.text()).trim()}\nexport const core = "${core}";\n`);
await Bun.write(join(wui, "rubric.css"), `${says}${await read("web/rubric.css")}${await read("plugins/markdown/markdown.css")}`);
await Bun.write(join(import.meta.dir, "LICENSE"), await read("LICENSE"));
