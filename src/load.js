/** How loaded a Linux machine or container is, read from inside it, so every host that has one can say it the same way. */

/** The limit of each measure, so a computer that hangs leaves the others theirs: src/overview.js gives all of a host 4 s. */
export const LOAD_MS = 3_000;

/** A bash script. In a container the files of cgroup are its own ones, and /proc has the ones of the whole computer. Its disk is only said if it is its own. */
export const LOAD = `
group=/sys/fs/cgroup
busy() { if [ -r $group/memory.current ]; then awk '/^usage_usec/{print $2}' $group/cpu.stat; else awk -v hz="$(getconf CLK_TCK)" '/^cpu /{printf "%.0f", ($2+$3+$4+$7+$8+$9)*1000000/hz}' /proc/stat; fi; }
a=$(busy); from=$(date +%s%N); sleep 0.5; b=$(busy); to=$(date +%s%N)
cores=$(nproc)
[ -r $group/cpu.max ] && cores=$(awk -v all="$cores" '{print $1 == "max" ? all : $1 / $2}' $group/cpu.max)
awk -v used="$((b - a))" -v ns="$((to - from))" -v cores="$cores" 'BEGIN { print "cpu", used * 1000 / ns / cores }'
if [ -r $group/memory.current ]; then
  total=$(cat $group/memory.max)
  [ "$total" = max ] && total=$(awk '/^MemTotal/{printf "%.0f", $2 * 1024}' /proc/meminfo)
  echo memory "$(( $(cat $group/memory.current) - $(awk '/^inactive_file /{print $2}' $group/memory.stat) ))" "$total"
else
  awk '/^MemTotal/{total=$2} /^MemAvailable/{free=$2} END { printf "memory %.0f %.0f\\n", (total - free) * 1024, total * 1024 }' /proc/meminfo
fi
awk '$2 == "/" && $3 == "overlay" {exit 1}' /proc/mounts && df -Pk "$HOME" | awk 'NR == 2 { printf "disk %.0f %.0f\\n", $3 * 1024, ($3 + $4) * 1024 }'
`;

/** What the script printed. What it could not read is not there. */
export function loadOf(output = "") {
  const read = Object.fromEntries(output.trim().split("\n").map((line) => line.split(" ")).map(([name, ...numbers]) => [name, numbers.map(Number)]));
  const pair = ([used, total] = []) => used >= 0 && total > 0 ? [used, total] : undefined;
  return { cpu: read.cpu?.[0] >= 0 ? Math.min(1, read.cpu[0]) : undefined, memory: pair(read.memory), disk: pair(read.disk) };
}
