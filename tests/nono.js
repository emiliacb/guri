/** A release of nono that is a script, from a server on this computer. It writes down how it was run, and runs what it is asked without a sandbox. */
import { createHash } from "node:crypto";
import { chmodSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RELEASE } from "../src/nono.js";
import { newFolder } from "./folders.js";

/** The release as guri has it. The tests have none, so no machine of theirs downloads the real one. */
export const REAL = { ...RELEASE };
RELEASE.files = {};

export function openNono({ broken = false, slow = false } = {}) {
  const folder = newFolder();
  const log = join(folder, "log");
  writeFileSync(log, "");
  writeFileSync(join(folder, "nono"), `#!/bin/sh
[ "$1" = -s ] && shift
if [ "$1" = run ]; then
  echo "$* updates=\${NONO_NO_UPDATE_CHECK:-asked}" >> "${log}"
  if ${broken ? "true" : `[ -e "${join(folder, "broken")}" ]`}; then echo "no Landlock here" >&2; exit 1; fi
  while [ "$1" != -- ]; do shift; done; shift
  GURI_WRAPPED=1 exec "$@"
fi
echo "$* updates=\${NONO_NO_UPDATE_CHECK:-asked} key=$GURI_MODEL_KEY pass=$NONO_PROXY_PASS pid=$$" >> "${log}"
${slow ? "exec sleep 30" : ":"}
[ -e "${join(folder, "no-proxy")}" ] && exit 1
exec "${process.execPath}" -e "require('net').createServer().listen($5, '127.0.0.1')"
`);
  chmodSync(join(folder, "nono"), 0o755);
  Bun.spawnSync(["tar", "-czf", "nono.tar.gz", "nono"], { cwd: folder });
  const archive = readFileSync(join(folder, "nono.tar.gz"));
  const downloads = [];
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: ({ url }) => (downloads.push(url), new Response(archive)) });
  const file = ["nono.tar.gz", createHash("sha256").update(archive).digest("hex")];
  return {
    release: { url: `http://127.0.0.1:${server.port}/`, dir: join(folder, "kept"), ...(process.platform === "linux" && { writable: [] }) /* there the folders of the tests are in /tmp */, files: { [`${process.platform}-${process.arch}`]: file } },
    downloads,
    ran: () => readFileSync(log, "utf8"),
    /** Whether a proxy that it started still runs. */
    proxying: () => [...readFileSync(log, "utf8").matchAll(/pid=(\d+)/g)].some(([, pid]) => Bun.spawnSync(["kill", "-0", pid]).exitCode === 0),
    break: (now = true) => now ? writeFileSync(join(folder, "broken"), "") : rmSync(join(folder, "broken")),
    breakProxy: (broken = true) => broken ? writeFileSync(join(folder, "no-proxy"), "") : rmSync(join(folder, "no-proxy")),
    close: () => server.stop(true),
  };
}
