/** What systemd runs for each connection of the gateway, as root. The agents run as users of their own, in places that guri-agent@.service closes. */
import { execFile } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import { promisify } from "node:util";
import { serve } from "./serve.js";

const ask = promisify(execFile);
const AGENT = "/usr/local/lib/guri/agent.sh";
const NONO = "/var/tmp/guri-nono"; // where src/nono.js looks for its release before it downloads it

// It goes into the group of the place, so it ends with it, and then into what the place has of its own.
const ENTER = `echo $$ > "/sys/fs/cgroup$1/inside/cgroup.procs" && exec nsenter --target "$2" --all --wdns=/home/agent setpriv --reuid "$3" --regid "$3" --clear-groups --no-new-privs --inh-caps=-all --bounding-set=-all /bin/sh -c '[ -d "$0" ] || { mkdir -m 700 "$0" && cp /usr/local/lib/guri/nono-*.tar.gz "$0"; }; exec "$@"' "$4" "\${@:5}"`;

async function enter(id) {
  const { stdout } = await ask(AGENT, ["open", id]).catch(({ stderr, message }) => { throw new Error(`the place of the agent did not open: ${stderr.trim() || message}`); });
  return ["/bin/bash", "-c", ENTER, "guri", ...stdout.trim().split(" "), NONO];
}

/** Nothing else gives the time to this machine, which stops when the computer sleeps. */
const clock = async (now) => { if (Math.abs(Date.now() - now) > 2_000) await ask("date", ["--set", `@${now / 1_000}`]); };

// An agent can connect too, from this same machine: 2 is the computer outside.
if (!/^vsock:2(:|$)/.test(process.env.REMOTE_ADDR)) process.exit(1);
// process.stdin does not know this kind of socket.
const [input, output] = [createReadStream("", { fd: 0 }), createWriteStream("", { fd: 1 })];
await serve(input, output, { enter, end: (id) => ask(AGENT, ["close", id]), off: () => ask("systemctl", ["poweroff"]), clock });
output.end(() => process.exit(0));
