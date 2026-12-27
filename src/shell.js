/**
 * How the program of a bot runs in a machine with bash, for the plugins that have one: its whole text is one command, and another one ends it
 * from outside, because closing the connection to a machine leaves alone what runs in it.
 */
export const quote = (word) => `'${word.replaceAll("'", "'\\''")}'`;
/** Goes to the folder where a bot works, and its home has it, so its tools find their settings. */
export const WORKSPACE = 'mkdir -p "$HOME/workspace" && cd "$HOME/workspace" || exit 1';

const KILLED = 137; // how a program ends when it is stopped by force
const LATE_MS = 1_000; // what the news of the start of a command can take

/**
 * @param {import("./gateway.js").Program} program
 * @param {string} place goes to the folder of the bot
 * @returns {{ script: string, stop: string }} `stop` ends it with its children, and does nothing if it is not running
 */
export function scriptOf({ command, input, seconds, maxChars, home }, place = WORKSPACE) {
  const pid = `/tmp/guri-${crypto.randomUUID()}`;
  const own = home && `umask 077; home=$(mktemp -d) && cd "$home" || exit 1; trap 'rm -rf "$home"' EXIT; export ${home.map((name) => `${name}="$home"`).join(" ")}`;
  // timeout is the first of a group with all that the program starts. The inner cat waits for whoever still has the output. The machine keeps only the end of it, in bytes.
  const program = `/bin/bash -c 'echo $$ > "$0"; exec "$@"' ${pid} timeout -s KILL ${seconds} /bin/bash -c '"$@" | cat; exit \${PIPESTATUS[0]}' run ${command.map(quote).join(" ")}${input === undefined ? " < /dev/null" : ""}`;
  return {
    script: `${own ?? place}; ${program}${maxChars ? ` | tail -c ${maxChars * 4}` : ""}; code=\${PIPESTATUS[0]}; rm -f ${pid}; exit $code`,
    stop: `[ ! -e ${pid} ] || kill -KILL -- "-$(cat ${pid})"`,
  };
}

/** What a program returned, which was `stopped` if it took all its time. @returns {import("./gateway.js").Ran} */
export const ranOf = (ran, code, began, seconds) => ({ ...ran, ...((code ?? KILLED) === KILLED && Date.now() - began >= seconds * 1_000 - LATE_MS ? { stopped: seconds } : { code: code ?? KILLED }) });

/** Gives whole lines of a text that comes in pieces. */
export function linesTo(heard) {
  let rest = "";
  return (text) => {
    const lines = (rest + text).split("\n");
    rest = lines.pop();
    lines.forEach((line) => heard(line));
  };
}
