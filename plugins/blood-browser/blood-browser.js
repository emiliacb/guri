/** A browser for the bots, https://bloodbrowser.context.dev, which runs as any other program of theirs: in the host of their turn. */
import { Fatal } from "guri";

const VERSION = "v0.1.6";
const INSTALLER = `https://github.com/context-dot-dev/blood-browser/releases/download/${VERSION}/install.sh`;
const MAX_BYTES = 20_000; // that the bot gets of a page
const SECONDS = 300; // the first time it also downloads the browser

// The installer writes in the startup files of the user unless its folder is already in PATH.
// What is over the limit is read and thrown away, so the browser ends as it would.
const SCRIPT = `exec 2>&1
export PATH="$HOME/.local/bin:$PATH"
if ! command -v blood-browser >/dev/null; then
  said=$(exec 2>&1; set -o pipefail; curl -fsSL ${INSTALLER} | sh -s -- --prefix "$HOME/.local" --version ${VERSION}) || { echo "Blood Browser could not be installed:"; printf '%s\\n' "$said" | tail -n 5; exit 1; }
fi
blood-browser agent --no-llm --url "$1" | { head -c ${MAX_BYTES + 1}; cat >/dev/null; }
exit \${PIPESTATUS[0]}`;

/** browser/open */
export async function open({ url, steps = "/markdown" }, { call }) {
  if (!/^https?:\/\//i.test(url)) throw new Fatal("url is a whole address, like https://example.com");
  const input = `${[steps, "/quit"].flat().join("\n")}\n`;
  const { output, code, stopped } = await call("program/run", { command: ["/bin/bash", "-c", SCRIPT, "bash", url], input, seconds: SECONDS, maxChars: MAX_BYTES + 1 });
  const long = Buffer.byteLength(output) > MAX_BYTES;
  const said = long ? `${output.slice(0, MAX_BYTES).trimEnd()}\n[cut: ask for a part, like /markdown selector=main, or /markdown offset=10000 limit=10000]` : output.trimEnd();
  const ending = stopped ? `[stopped after ${stopped} s]` : code ? `[ended with code ${code}]` : "";
  return [said, ending].filter(Boolean).join("\n") || "(no output)";
}
