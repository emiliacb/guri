/**
 * `bun build.js` makes two binaries for this computer in dist/: guri-core, without plugins, and guri-full, with the ones in plugins/.
 */
import { isUtf8 } from "node:buffer";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SENT } from "./src/outside.js";
import { SHARED } from "./src/plugins.js";

const CORE = [...[...SHARED, ...SENT].map((name) => `src/${name}`), "src/schema.sql", "skills/**/*"]; // what a browser, a script or a bot reads as a file
const BINARIES = { "guri-core": CORE, "guri-full": [...CORE, "plugins/**/*"] };

/** A text as it is, and what is not one in base64. */
const packed = (bytes) => isUtf8(bytes) ? bytes.toString() : { base64: bytes.toString("base64") };

for (const [name, globs] of Object.entries(BINARIES)) {
  const paths = globs.flatMap((glob) => [...new Bun.Glob(glob).scanSync(import.meta.dir)]).filter((path) => !path.includes("node_modules/"));
  const files = Object.fromEntries(paths.map((path) => [path, packed(readFileSync(join(import.meta.dir, path)))]));

  await Bun.build({
    entrypoints: [join(import.meta.dir, "src", "main.js")],
    define: { FILES: JSON.stringify(files) },
    sourcemap: "linked", // or an error would only say a line of the binary
    // By default it would also run what the folder where it is opened says in .env and bunfig.toml.
    // `trim` halves the size. It is experimental: what a plugin can still use is in tests/unit/plugins.test.js.
    compile: { outfile: join(import.meta.dir, "dist", name), autoloadDotenv: false, autoloadBunfig: false, trim: true },
  });
  console.log(`dist/${name}`);
}
