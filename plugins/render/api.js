/** The requests to the API of Render: https://api-docs.render.com. Its key reaches all of the account, so it is only here, never in a service or in what is said. */
import { Fatal, cut } from "guri";

const API = "https://api.render.com/v1";
const REQUEST_MS = 60_000;
/** The official image of Node, with git, Python and compilers. By its digest, so it is always the same one. */
export const IMAGE = "docker.io/library/node@sha256:d1ad65ef0c4244223de9fb5fb5752cf756231585484fd1de67e1d66e156ca4c5"; // 24.24.0-trixie
/** The shell stays as the first process, which takes away what the commands leave behind when they end. */
export const START = '/bin/sh -c "node /etc/secrets/main.js; exit 1"';
const WHY = {
  401: "Render rejected the API key. The owner has to write another one in the settings, in Render",
  402: "Render asks for a way to pay in the account before it gives a free service",
  429: "Render takes no more requests for now. Try again later",
};

async function ask({ key, settings }, method, path, body) {
  if (!key) throw new Fatal("the Render API key is missing");
  const response = await fetch((settings?.url ?? API) + path, {
    method,
    redirect: "error", // the key is only for Render
    signal: AbortSignal.timeout(REQUEST_MS),
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: body && JSON.stringify(body),
  }).catch((error) => { throw new Error(`Render does not answer: ${error.message}`); });
  if (response.ok) return response.status === 204 ? undefined : response.json();
  const { message } = await response.json().catch(() => undefined) ?? {}; // Bun gives null for an empty one
  const passing = response.status === 429 || response.status >= 500;
  throw Object.assign(new (passing ? Error : Fatal)(WHY[response.status] ?? `Render: ${cut(String(message ?? "something I do not understand"), 300)} (${response.status})`), { status: response.status });
}

/** The workspaces that the key reaches. */
export const workspaces = async (who) => (await ask(who, "GET", "/owners?limit=100")).map(({ owner: { id, name } }) => ({ id, name }));

async function workspaceOf(who) {
  if (who.settings?.workspace) return who.settings.workspace;
  const all = await workspaces(who);
  if (all.length !== 1) throw new Fatal("the key of Render reaches more than one workspace, or none. The owner has to choose one in the settings, in Render");
  return all[0].id;
}

const seen = ({ id, suspended, serviceDetails }) => ({ id, url: serviceDetails.url, suspended: suspended === "suspended" });
const orNothing = (error) => { if (![404, 410].includes(error.status)) throw error; };

/** The service with that id or, if the answer that had it was lost, with that name. Nothing if it is not there. */
export async function find(who, { id, name }) {
  if (id) return ask(who, "GET", `/services/${id}`).then(seen, orNothing);
  const [found] = await ask(who, "GET", `/services?${new URLSearchParams({ name, limit: "1" })}`);
  return found && seen(found.service);
}

/** @param {{ name: string, hash: string, files: Record<string, string> }} what `hash` is the one of the token, which the service never has */
export async function create(who, { name, hash, files }) {
  const ownerId = await workspaceOf(who);
  const { service } = await ask(who, "POST", "/services", {
    type: "web_service", name, ownerId,
    image: { ownerId, imagePath: IMAGE },
    envVars: [{ key: "GURI_HASH", value: hash }],
    secretFiles: Object.entries(files).map(([name, content]) => ({ name, content })),
    serviceDetails: { runtime: "image", plan: "free", healthCheckPath: "/", maxShutdownDelaySeconds: 1, envSpecificDetails: { dockerCommand: START } },
  });
  return seen(service);
}

export const remove = (who, { id }) => ask(who, "DELETE", `/services/${id}`).catch(orNothing);
