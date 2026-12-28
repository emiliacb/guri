/** How large a download is, asked before it to who has it. Nobody logs in for it. */
const WAIT_MS = 2_000; // a screen waits for it
const HUB = "registry-1.docker.io";
const INDEX = "application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json";
const KERNEL = /https:\/\/[\w./-]+\/kata-static[\w.-]+/; // the address that the container of Apple has inside

/** @type {Map<string, Promise<number>>} in bytes */
const known = new Map();

/** The registry, the name and the tag of an image, as docker reads them. */
function partsOf(image) {
  const [first, ...rest] = image.split("/");
  const isHost = rest.length > 0 && /[.:]|^localhost$/.test(first);
  const [, name, by = "latest"] = (isHost ? rest.join("/") : image).match(/^([^:@]+)(?:[:@](.+))?$/) ?? [];
  return { host: !isHost || first === "docker.io" ? HUB : first, name: name?.includes("/") || isHost && first !== "docker.io" ? name : `library/${name}`, by };
}

async function sizeOfImage(image) {
  const { host, name, by } = partsOf(image);
  const ask = (what, token) => fetch(`https://${host}/v2/${name}/manifests/${what}`, { headers: { accept: INDEX, ...(token && { authorization: `Bearer ${token}` }) } });
  let token;
  let response = await ask(by);
  if (response.status === 401) {
    const { realm, ...query } = Object.fromEntries([...(response.headers.get("www-authenticate") ?? "").matchAll(/(\w+)="([^"]*)"/g)].map(([, key, value]) => [key, value]));
    if (!realm?.startsWith("https://")) throw new Error("it asks for a login");
    ({ token } = await (await fetch(`${realm}?${new URLSearchParams(query)}`)).json());
    response = await ask(by, token);
  }
  let manifest = await response.json();
  const arch = process.arch === "arm64" ? "arm64" : "amd64";
  const mine = manifest.manifests?.find(({ platform }) => platform?.os === "linux" && platform.architecture === arch);
  if (mine) manifest = await (await ask(mine.digest, token)).json();
  return manifest.layers.reduce((sum, { size }) => sum + size, 0);
}

async function sizeOfKernel(program) {
  const [url] = Buffer.from(await Bun.file(program).arrayBuffer()).toString("latin1").match(KERNEL);
  return Number((await fetch(url, { method: "HEAD" })).headers.get("content-length"));
}

/** In words, also if nobody says it. @param {string} what an image, or the path of the program if it is its kernel */
export async function sizeOf(what, isKernel = false) {
  if (!known.has(what)) known.set(what, (isKernel ? sizeOfKernel : sizeOfImage)(what));
  try {
    const bytes = await Promise.race([known.get(what), Bun.sleep(WAIT_MS)]);
    if (bytes) return `${Math.round(bytes / 1e6)} MB`;
  } catch { known.delete(what); }
  return "of a size that is not known now";
}
