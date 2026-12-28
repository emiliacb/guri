/** What the owner does once, in the settings, so that people can log in with Google: each step, with its link, and what is still missing. */
import { Fatal } from "guri";
import { CALLBACK, sitesOf } from "./sites.js";

const CONSOLE = "https://console.cloud.google.com";
const SECRET = /^GOCSPX-/; // how the secrets start

const STEPS = [
  { name: "project", title: "1. Create a project", link: `${CONSOLE}/projectcreate`, help: "Where Google keeps the rest of the steps. Any name works, like guri. If you have a client for another part of guri, use that one, and go to step 4" },
  { name: "app", title: "2. Say who can log in", link: `${CONSOLE}/auth/overview`, help: "Press Get started, and write a name and your email. In Audience choose External, or Internal if everybody is in the Google Workspace of your company" },
  { name: "client", title: "3. Create the client", link: `${CONSOLE}/auth/clients`, help: "Press Create client and choose Web application. Do not press Create until step 4 is done" },
];

/** With what is still `missing`, for the owner to read. */
async function stateOf({ origins, settings = {}, call }) {
  const id = settings.client_id;
  const { hasSecret } = await call("oauth-google/client").catch(() => ({})); // it is not there yet
  const sites = sitesOf(origins, settings);
  const missing = [
    !sites.length && 'An address that Google takes, in "server.url" of config.json: one with https and a name, like https://guri.example.com. Then open the gateway again',
    !id && "The client ID (step 5)",
    !hasSecret && (id ? "The client secret (step 6)" : "the client secret (step 6)"),
  ].filter(Boolean);
  return { id, hasSecret, sites, missing };
}

/** oauth-google/client. It is only there once the gateway opened with the ID, which is also when it asks for the secret. */
export const client = (_, { key }) => ({ hasSecret: Boolean(key) });

/** GET /logins/google/setup */
export async function setup(_, who) {
  const { id, hasSecret, sites, missing } = await stateOf(who);
  const step = ({ name, title, help }, label = "Get the link") => ({ name, type: "action", title, help, label, change: { path: "GET /logins/google/setup/:step", input: { step: name } } });
  const options = [
    { name: "missing", type: "text", title: "What is missing", value: missing.length ? `${missing.length} ${missing.length === 1 ? "thing" : "things"}` : "Nothing", help: missing.length ? missing.join(", and ") : "Each person links their own account, in Accounts" },
    ...STEPS.map((one) => step(one)),
    ...sites.map((site, i) => step({ name: `address${i || ""}`, title: i ? "Another address of this guri, for the same place" : "4. Paste this address in the client", help: `In Authorized redirect URIs press Add URI and paste ${site}${CALLBACK}. ${i ? "Only if you open guri there too" : "Then press Create, and keep that page open until step 6: the secret is shown only once. Google can take some hours to know a new address"}` }, "Copy it")),
    { name: "id", type: "write", kind: "line", title: "5. Paste here the client ID", help: "It ends in .apps.googleusercontent.com, and it is not a secret", value: id ?? "", change: { path: "PUT /logins/google/client", field: "id" } },
    { name: "secret", type: "text", title: "6. Give the client secret to guri", value: hasSecret ? "guri has it" : "Missing", help: "Never here or in a message. Close guri gateway in its terminal with Ctrl+C, open it again, and paste the secret when it asks. Without a keychain, it goes in a variable that the README of this plugin says" },
  ];
  return { options };
}

/** GET /logins/google/setup/:step */
export async function step({ step: name }, who) {
  const { sites } = await stateOf(who);
  const site = /^address\d*$/.test(name) && sites[Number(name.slice("address".length))];
  if (site) return { text: `Paste this in Authorized redirect URIs, exactly as it is: ${site}${CALLBACK}`, copy: site + CALLBACK };
  const { help, link } = STEPS.find((one) => one.name === name) ?? {};
  if (!link) throw new Fatal(`there is no step ${name}`, 404);
  return { text: `${help}. Open this in your browser: ${link}`, copy: link };
}

/** PUT /logins/google/client */
export async function saveClient({ id = "" }, { call }) {
  const written = String(id).trim();
  if (SECRET.test(written)) throw new Fatal("that is the client secret, and it was not kept. The client ID ends in .apps.googleusercontent.com", 400);
  if (written && !/^[\w-]+\.apps\.googleusercontent\.com$/.test(written)) throw new Fatal("a client ID ends in .apps.googleusercontent.com", 400);
  await call("config/save", { values: { client_id: written } });
  return { text: written ? "Kept. Go on with step 6." : "It was taken away. Google stops being a way to log in when the gateway opens again." };
}
