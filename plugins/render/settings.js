/** The page of Render in the settings of the owner. */
import { Fatal } from "guri";
import { workspaces } from "./api.js";
import { memoryOf } from "./service.js";

const ANSWER_MS = 2_000; // guri shows no option of a plugin that takes 3 s

/** GET /render/settings. The workspace is only asked for if there is more than one. */
export async function settings(_, who) {
  const { apart } = memoryOf(who.dir);
  const [value, help] = apart === undefined ? ["Not known yet", "It is tried with the first command"]
    : apart ? ["No, so nothing runs there", `${apart}. It is tried again when the gateway opens`]
      : ["Yes", "Each one has a user of its own, closed with nono"];
  const options = [{ name: "apart", type: "text", title: "Agents kept apart", value, help }];
  if (!who.key) return { options };
  const late = Bun.sleep(ANSWER_MS).then(() => "Render does not answer");
  const all = await Promise.race([workspaces(who).catch(({ message }) => message), late]);
  if (typeof all === "string") options.push({ name: "workspace", type: "text", title: "Workspace", value: "Not known", help: all });
  else if (all.length > 1) options.push({
    name: "workspace", type: "choice", title: "Workspace", value: who.settings.workspace ?? "",
    choices: all.map(({ id, name }) => ({ value: id, title: name })),
    help: "Where the services are made. Better one only for this",
    change: { path: "PATCH /render/settings", field: "workspace" },
  });
  return { options };
}

export async function saveSettings({ workspace }, who) {
  if (!(await workspaces(who)).some(({ id }) => id === workspace)) throw new Fatal("the key of Render does not reach that workspace", 400);
  await who.call("config/save", { values: { workspace } });
  return {};
}
