/**
 * How the program of a bot runs in a machine with bash, for the plugins that have one: its whole text is one command, and another one ends it
 * from outside, because closing the connection to a machine leaves alone what runs in it.
 */
export const quote = (word) => `'${word.replaceAll("'", "'\\''")}'`;
/** Goes to the folder where a bot works, and its home has it, so its tools find their settings. */
export const WORKSPACE = 'mkdir -p "$HOME/workspace" && cd "$HOME/workspace" || exit 1';

/**
 * The start of each script that runs what is guri's in the machine of an agent: the programs that run outside of the sandbox of a turn, with its
 * keys, are the ones of the system, not ones that an agent put somewhere.
 */
export const CLEAN = 'export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:"$PATH"; unset BASH_ENV; export NODE_OPTIONS=--disable-sigusr1'; // or a command could make a node with a key listen for a debugger
/** In a script, the node of the machine: GURI_NODE is the one that its host chose, where `node` can be a script that reads what an agent wrote in its home. */
export const NODE = '"${GURI_NODE:-node}"';
/** The command of a node that runs a script of guri which gets keys, with its debugger closed to a signal if that node can: not all have the flag. */
export const nodeOf = (script) => ["/bin/sh", "-c", 'f=--disable-sigusr1; n=${GURI_NODE:-node}; "$n" $f -e 0 >/dev/null 2>&1 || f=; exec "$n" $f -e "$1"', "node", script];
const THEIRS = "/home/*|/root/*|/tmp/*|/var/tmp/*|/dev/shm/*"; // where an agent can write
/** Leaves in `bin` the whole path of a program that gets a key, or ends if the agent could have put it there. */
const safe = (name) => `bin=$(command -v ${quote(name)}) && for one in "$bin" "$(readlink -f "$bin")"; do case $one in ${THEIRS}) false ;; /*) ;; *) false ;; esac || { echo "$one can be written by the agent, so it gets no key" >&2; exit 1; }; done || { echo ${quote(`${name} is not there to run`)} >&2; exit 1; }`;

const KILLED = 137; // how a program ends when it is stopped by force
const LATE_MS = 1_000; // what the news of the start of a command can take

/**
 * @param {import("./gateway.js").Program} program
 * @param {string} [place] goes to the folder of the bot
 * @param {boolean} [ran] nono ran in this machine: a program that gets a key with a home of its own has to be one that the agent cannot write, and `under` goes before it.
 * One without `under` is of guri itself, which runs outside of nono
 * @returns {{ script: string, stop: string }} `stop` ends it with its children, and does nothing if it is not running
 */
export function scriptOf({ command, input, seconds, maxChars, home, under }, place = WORKSPACE, ran = false) {
  const guarded = Boolean(home);
  const checked = guarded && ran;
  const before = (ran && under) || [];
  // What runs outside of nono is of the system. A program of guri sets its own flags of node, if that node has them.
  const clean = !under ? `${CLEAN}; unset NODE_OPTIONS; ` : before.length ? `${CLEAN}; ` : "";
    const pid = `/tmp/guri-${crypto.randomUUID()}`;
  // In the machine of an agent its commands can write /tmp, so this home, with the settings of a program that gets a key, is not there.
  // A program that gets a key has the flag only if its node takes it, because an older one does not start with it. Under nono, under.js drops NODE_OPTIONS.
  const own = home && `${guarded ? `${CLEAN}; unset NODE_OPTIONS; ` : ""}${checked ? `${safe(command[0])}; ` : ""}umask 077; home=$(mktemp -d${guarded ? " /var/tmp/guri-home-XXXXXX" : ""}) && cd "$home" || exit 1; trap 'rm -rf "$home"' EXIT; export ${home.map((name) => `${name}="$home"`).join(" ")}${guarded ? "; flag=$(node --disable-sigusr1 -e 0 2>/dev/null && echo NODE_OPTIONS=--disable-sigusr1)" : ""}`;
  // timeout is the first of a group with all that the program starts. The inner cat waits for whoever still has the output. The machine keeps only the end of it, in bytes.
  const program = `/bin/bash -c 'echo $$ > "$0"; exec "$@"' ${pid} timeout -s KILL ${seconds} /bin/bash -c '"$@" | cat; exit \${PIPESTATUS[0]}' run ${[...before.map(quote), ...(guarded ? ["/usr/bin/env $flag"] : []), ...command.map((word, at) => checked && !at ? '"$bin"' : quote(word))].join(" ")}${input === undefined ? " < /dev/null" : ""}`;
  return {
    script: `${own ?? `${clean}${place}`}; ${program}${maxChars ? ` | tail -c ${maxChars * 4}` : ""}; code=\${PIPESTATUS[0]}; rm -f ${pid}; exit $code`,
    stop: `${clean}[ ! -e ${pid} ] || kill -KILL -- "-$(cat ${pid})"`,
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
