/** A page and a window that go from a state to another, in a worker of run.js: it gets one at a time and says what differs in it. */
import { openBoth } from "./both.js";
import { states } from "./states.js";

const MODES = ["light", "dark"];
let both;

async function look({ name, out, width, over, wrong, steps }, world) {
  both ??= await openBoth(process.env.CHROME, world, { width });
  await both.goTo(steps, { world, out, width, mode: MODES[0] });
  if (wrong) {
    const [does, undoes, says] = wrong;
    await both.page.value(does);
    const said = await both.look(name, over);
    await both.page.value(undoes);
    return said.some((one) => one.includes(says)) ? [] : [`${name}: nothing says ${says}, but ${said.join(", ") || "nothing"}`];
  }
  const said = [];
  for (const mode of MODES) {
    await both.paint(mode);
    said.push(...(await both.look(`${name} ${mode}`, over)).map((one) => `${name}, in ${mode}: ${one}`));
  }
  return said;
}

self.postMessage({}); // what comes before all is loaded is not heard
self.onmessage = async ({ data: { i, world } }) => {
  if (i === undefined) {
    await both?.close();
    return self.postMessage({ closed: true });
  }
  const from = performance.now();
  const said = await look(states[i], world).catch((error) => [`${states[i].name}: ${error.message.split("\n")[0]}`]);
  self.postMessage({ said, ms: Math.round(performance.now() - from) });
};
