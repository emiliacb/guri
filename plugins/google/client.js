/**
 * The client of this guri in Google, which says who asks a person for access. The owner makes it once, by hand, and the settings say how. Its ID is in
 * config.json, and its secret is a key of the gateway that only the path google/client gets.
 */
import { readFileSync } from "node:fs";
import { isIP } from "node:net";
import { join } from "node:path";
import { Fatal } from "guri";
import { GIVES } from "./gives.js";

const CONSOLE = "https://console.cloud.google.com";
const CALLBACK = "/google/callback";
const HERE = ["127.0.0.1", "localhost", "[::1]"];
const PRIVATE = ["corp", "home", "internal", "lan", "local", "localhost", "test"]; // the ends of names that only work in one network
const SECRET = /^GOCSPX-/; // how the secrets start

const STEPS = [
  { name: "project", title: "1. Create a project", link: `${CONSOLE}/projectcreate`, help: "It is the place where Google keeps what you set up in these steps. Log in with your account of Google, write any name, like guri, and press Create" },
  { name: "gmail", title: "2. Turn on Gmail", link: `${CONSOLE}/apis/library/gmail.googleapis.com`, help: "The top of the page has to say the name of your project. If it says another one, press it and choose yours. Then press Enable" },
  { name: "calendar", title: "3. Turn on Calendar", link: `${CONSOLE}/apis/library/calendar-json.googleapis.com`, help: "The same as in step 2: see that your project is at the top, and press Enable" },
  { name: "app", title: "4. Say who can use it", link: `${CONSOLE}/auth/overview`, help: "Press Get started. Write a name, which people see when they connect, and choose your email. Then, in Audience, choose External, which is for any account of Google, like the ones of gmail.com. Choose Internal only if everybody has an account of the Google Workspace of your company. If there is a Personal, it is only for your own account, and you cannot change it later. At the end write your email again and press Create" },
  { name: "publish", title: "5. If you chose External, publish it", link: `${CONSOLE}/auth/audience`, help: "With Internal or Personal, go on to step 7. Press Publish app and confirm it: without this, Google makes everybody connect again after 7 days. Google does not know your app, so it warns each person when they connect. That is expected: they press Advanced and then Go to the name of your app. Up to 100 people can connect" },
  { name: "scopes", title: "6. If you chose External, list what it can ask for", link: `${CONSOLE}/auth/scopes`, help: "Press Add or remove scopes, and look for Manually add scopes at the end of what opens. Paste there the text of the next row, press Add to table, then Update, and then Save" },
  { name: "client", title: "7. Create the client", link: `${CONSOLE}/auth/clients`, help: "It is what Google knows your guri by. Press Create client, and in Application type choose Web application. Below Authorized redirect URIs press Add URI, and paste the address of the next row. Then press Create. Google shows a client ID and a client secret, which you need in steps 8 and 9: do not close that page before, because the secret is shown only once" },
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
export async function clientOf({ dir, url, call }) {
  const { plugins: { google: { client_id: id } = {} } = {} } = JSON.parse(readFileSync(join(dir, "config.json"), "utf8"));
  const { paths } = await call("GET /paths", { under: "google/client" }, { tool: true }); // a guest does not see it
  const { secret } = paths.some(({ path }) => path === "google/client") ? await call("google/client") : {};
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
    { name: "missing", type: "text", title: "What is missing", value: missing.length ? `${missing.length} ${missing.length === 1 ? "thing" : "things"}` : "Nothing", help: missing.length ? `${missing.join(", and ")}${id ? "" : ". Do the steps in order: guri cannot see what you did in Google"}` : "It is ready. Now each person connects their own account, in Accounts" },
    ...STEPS.flatMap((one) => one.name === "scopes" ? [step(one), step({ name: "list", title: "The text to paste in step 6", help: "It is all that guri can ask for. Each person chooses what to give of it" }, "Copy it")] : [step(one)]),
    ...(redirect ? [step({ name: "address", title: "The address to paste in step 7", help: redirect }, "Copy it")] : []),
    { name: "id", type: "write", kind: "line", title: "8. Paste here the client ID", help: "From the page of step 7. It ends in .apps.googleusercontent.com, and it is not a secret", value: id ?? "", change: { path: "PUT /google/client", field: "id" } },
    { name: "secret", type: "text", title: "9. Give the client secret to guri", value: secret ? "guri has it" : "Missing", help: "Not in this page, and never in a message: only in the terminal where guri gateway is open. After step 8, close it there with Ctrl+C and open it again with guri gateway. It asks for the secret: paste it and press Enter. To change it another day, open it with guri gateway --key" },
  ];
  return { options: [{ name: "setup", type: "list", title: "Set up Gmail and Calendar", items: [{ name: "client", title: "The steps, once for everybody", help: missing.length ? "not ready" : "ready", options }] }] };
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
  await call("config/save", { name: "google", values: { client_id: written } });
  return { text: written ? "Kept. Go on with step 9." : "It was taken away." };
}
