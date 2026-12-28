/**
 * The client of this guri in Google, which says who asks a person for access. The owner makes it once, by hand, and the settings say how. Its ID is in
 * config.json, and its secret is a key of the gateway that only the path google/client gets.
 */
import { isIP } from "node:net";
import { Fatal } from "guri";
import { GIVES } from "./gives.js";

const CONSOLE = "https://console.cloud.google.com";
const CALLBACK = "/google/callback";
const HERE = ["127.0.0.1", "localhost", "[::1]"];
const PRIVATE = ["corp", "home", "internal", "lan", "local", "localhost", "test"]; // the ends of names that only work in one network
const SECRET = /^GOCSPX-/; // how the secrets start

const STEPS = [
  { name: "project", title: "1. Create a project", link: `${CONSOLE}/projectcreate`, help: "Where Google keeps the rest of the steps. Any name works, like guri" },
  { name: "gmail", title: "2. Turn on Gmail", link: `${CONSOLE}/apis/library/gmail.googleapis.com`, help: "Check that your project is at the top of the page, and press Enable" },
  { name: "calendar", title: "3. Turn on Calendar", link: `${CONSOLE}/apis/library/calendar-json.googleapis.com`, help: "The same as in step 2" },
  { name: "app", title: "4. Say who can use it", link: `${CONSOLE}/auth/overview`, help: "Press Get started, and write a name and your email. In Audience choose External, or Internal if everybody is in the Google Workspace of your company. Not Personal: it is only for you, and you cannot change it later" },
  { name: "publish", title: "5. If you chose External, publish it", link: `${CONSOLE}/auth/audience`, help: "Press Publish app, or everybody has to connect again every 7 days. Google warns each person that it does not know the app: they press Advanced, and then Go to its name. Up to 100 people can connect" },
  { name: "scopes", title: "6. If you chose External, list what it can ask for", link: `${CONSOLE}/auth/scopes`, help: "Press Add or remove scopes. In Manually add scopes paste the text of the next row, and press Add to table, Update and Save" },
  { name: "client", title: "7. Create the client", link: `${CONSOLE}/auth/clients`, help: "Press Create client and choose Web application. In Authorized redirect URIs press Add URI, paste the address of the next row, and press Create. Keep that page open until step 9: the secret is shown only once" },
];

/** Google sends a browser back only to https with a name that could be on the internet, or to the computer where it is. */
function isTaken(url) {
  const { protocol, hostname } = new URL(url);
  const isPublic = hostname.includes(".") && !isIP(hostname.replace(/^\[|\]$/g, "")) && !PRIVATE.includes(hostname.split(".").at(-1));
  return HERE.includes(hostname) || (protocol === "https:" && isPublic);
}

/** google/client. It is only there once the gateway opened with the ID, which is also when it asks for the secret. */
export const client = (_, { key }) => ({ secret: key });

/** @returns {Promise<{ id?: string, secret?: string, redirect?: string, missing: string[] }>} with what is still missing, for the owner to read */
export async function clientOf({ url, settings: { client_id: id } = {}, call }) {
  const { secret } = await call("google/client").catch(() => ({})); // it is not there yet
  const missing = [
    !url && 'An address for the browser, in "server.listen" of config.json',
    url && !isTaken(url) && `An address that Google takes, in "server.url" of config.json: one with https and a name, or this computer. ${url} is not`,
    !id && "The client ID (step 8)",
    !secret && (id ? "The client secret (step 9)" : "the client secret (step 9)"),
  ].filter(Boolean);
  return { id, secret, redirect: url && url + CALLBACK, missing };
}

/** GET /google/setup */
export async function setup(_, who) {
  const { id, secret, redirect, missing } = await clientOf(who);
  const step = ({ name, title, help }, label = "Get the link") => ({ name, type: "action", title, help, label, change: { path: "GET /google/setup/:step", input: { step: name } } });
  const options = [
    { name: "missing", type: "text", title: "What is missing", value: missing.length ? `${missing.length} ${missing.length === 1 ? "thing" : "things"}` : "Nothing", help: missing.length ? missing.join(", and ") : "Each person connects their own account, in their settings" },
    ...STEPS.flatMap((one) => one.name === "scopes" ? [step(one), step({ name: "list", title: "The text to paste in step 6", help: "All that guri can ask for. Each person chooses what to give" }, "Copy it")] : [step(one)]),
    ...(redirect ? [step({ name: "address", title: "The address to paste in step 7", help: redirect }, "Copy it")] : []),
    { name: "id", type: "write", kind: "line", title: "8. Paste here the client ID", help: "It ends in .apps.googleusercontent.com, and it is not a secret", value: id ?? "", change: { path: "PUT /google/client", field: "id" } },
    { name: "secret", type: "text", title: "9. Give the client secret to guri", value: secret ? "guri has it" : "Missing", help: "Never here or in a message. Close guri gateway in its terminal with Ctrl+C, open it again, and paste the secret when it asks" },
  ];
  return { options };
}

/** GET /google/setup/:step */
export async function step({ step: name }, who) {
  const { redirect } = await clientOf(who);
  if (name === "address" && redirect) return { text: `Paste this in Authorized redirect URIs, exactly as it is: ${redirect}`, copy: redirect };
  const scopes = Object.values(GIVES).map(({ scope }) => scope).join("\n");
  if (name === "list") return { text: `Paste this in Manually add scopes:\n${scopes}`, copy: scopes };
  const { help, link } = STEPS.find((one) => one.name === name) ?? {};
  if (!link) throw new Fatal(`there is no step ${name}`, 404);
  return { text: `${help}. Open this in your browser: ${link}`, copy: link };
}

/** PUT /google/client */
export async function saveClient({ id = "" }, { call }) {
  const written = String(id).trim();
  if (SECRET.test(written)) throw new Fatal("that is the client secret, and it was not kept. The client ID ends in .apps.googleusercontent.com", 400);
  if (written && !/^[\w-]+\.apps\.googleusercontent\.com$/.test(written)) throw new Fatal("a client ID ends in .apps.googleusercontent.com", 400);
  await call("config/save", { values: { client_id: written } });
  return { text: written ? "Kept. Go on with step 9." : "It was taken away." };
}
