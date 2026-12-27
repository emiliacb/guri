/**
 * `bun build.js` makes two binaries for this computer in dist/: guri-core, without plugins, and guri-full, with the ones in plugins/.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const CORE = ["src/ui.js", "src/client.js", "src/navigation.js", "src/keys.js", "src/alerts.js", "src/sidebar.js", "src/inside.js", "src/view.js", "src/jobs.js", "src/words.js", "src/center.js", "src/question.js", "src/editing.js", "src/quoting.js", "src/changes.js", "src/places.js", "src/secrets.js", "src/panel.js", "src/seek.js", "src/options.js", "src/machines.js", "src/thread.js", "src/markdown.js", "src/who.js", "src/peeks.js", "src/works.js", "src/schema.sql", "src/loop.js", "src/in-machine.js", "src/follow.js", "skills/**/*"]; // what a browser, a script or a bot reads as a file
const BINARIES = { "guri-core": CORE, "guri-full": [...CORE, "plugins/**/*"] };

for (const [name, globs] of Object.entries(BINARIES)) {
  const paths = globs.flatMap((glob) => [...new Bun.Glob(glob).scanSync(import.meta.dir)]).filter((path) => !path.includes("node_modules/"));
  const files = Object.fromEntries(paths.map((path) => [path, readFileSync(join(import.meta.dir, path), "utf8")]));

  await Bun.build({
    entrypoints: [join(import.meta.dir, "src", "main.js")],
    define: { FILES: JSON.stringify(files) },
    // By default it would also run what the folder where it is opened says in .env and bunfig.toml.
    // `trim` halves the size. It is experimental: what a plugin can still use is in tests/unit/plugins.test.js.
    compile: { outfile: join(import.meta.dir, "dist", name), autoloadDotenv: false, autoloadBunfig: false, trim: true },
  });
  console.log(`dist/${name}`);
}
