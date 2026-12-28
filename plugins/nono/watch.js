/**
 * A program of its own, which outlives the gateway: a turn goes on while that is closed, but not for ever. Its input closes when the gateway
 * ends, also when it is killed, and if no other one comes in some time it ends all that the agents left running.
 */
import { endLeft, isReplaced } from "./left.js";

const [all, closed, id, wait] = process.argv.slice(2);
await Bun.stdin.text();
await Bun.sleep(Number(wait));
if (!isReplaced(all, id)) await endLeft(all, closed, () => isReplaced(all, id));
process.exit(0);
