/** What the owner does once, in the settings, so that people can log in with Google: each step, with its link, and what is still missing. */
import { Fatal } from "guri";
import { CALLBACK, sitesOf } from "./sites.js";

const CONSOLE = "https://console.cloud.google.com";
const NAME = "oauth-google"; // in config.json
const SECRET = /^GOCSPX-/; // how the secrets start

const STEPS = [
  { name: "project", title: "1. Create a project", link: `${CONSOLE}/projectcreate`, help: "It is the place where Google keeps what you set up in these steps. Log in with your account of Google, write any name, like guri, and press Create. If you already made a client for another part of guri, use the same one: go on to step 4, open that client and only add the address" },
  { name: "app", title: "2. Say who can log in", link: `${CONSOLE}/auth/overview`, help: "The top of the page has to say the name of your project. Press Get started. Write a name, which people see when they log in, and choose your email. Then, in Audience, choose Internal if everybody has an account of the Google Workspace of your company, and External if not. At the end write your email again and press Create. guri only asks Google who somebody is, so there is nothing to review" },
  { name: "client", title: "3. Create the client", link: `${CONSOLE}/auth/clients`, help: "It is what Google knows your guri by. Press Create client, and in Application type choose Web application. Do not press Create until step 4 is done" },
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
    { name: "missing", type: "text", title: "What is missing", value: missing.length ? `${missing.length} ${missing.length === 1 ? "thing" : "things"}` : "Nothing", help: missing.length ? `${missing.join(", and ")}${id ? "" : ". Do the steps in order: guri cannot see what you did in Google"}` : "It is ready. Now each person links their own account, in Accounts, and from then on can log in with it" },
    ...STEPS.map((one) => step(one)),
    ...sites.map((site, i) => step({ name: `address${i || ""}`, title: i ? "Another address of this guri, for the same place" : "4. Paste this address in the client", help: `Below Authorized redirect URIs press Add URI and paste it exactly as it is: ${site}${CALLBACK}. ${i ? "Add it if you open guri there too" : "Then press Create. Google shows a client ID and a client secret: do not close that page before step 6, because the secret is shown only once. Google can take from five minutes to some hours to know a new address"}` }, "Copy it")),
    { name: "id", type: "write", kind: "line", title: "5. Paste here the client ID", help: `It ends in .apps.googleusercontent.com, and it is not a secret. guri keeps it in config.json, as client_id in "plugins.${NAME}"`, value: id ?? "", change: { path: "PUT /logins/google/client", field: "id" } },
    { name: "secret", type: "text", title: "6. Give the client secret to guri", value: hasSecret ? "guri has it" : "Missing", help: "Not in this page, and never in a message: only in the terminal where guri gateway is open. After step 5, close it there with Ctrl+C and open it again with guri gateway. It asks for the secret: paste it and press Enter. On a server without a keychain it goes in a variable, which the README of plugins/oauth-google says. To change it another day, open it with guri gateway --key" },
  ];
  return { options: [{ name: "setup", type: "list", title: "Set up the login with Google", items: [{ name: "client", title: "The steps, once for everybody", help: missing.length ? "not ready" : "ready", options }] }] };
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
