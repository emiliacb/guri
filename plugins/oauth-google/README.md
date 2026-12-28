# oauth-google

Log in to guri with an account of Google, besides the password. It has no dependencies.

Google only says who somebody is. Who comes in is decided by guri: a person who is already here and linked their account while they were logged in, with their password. Nobody is created, or found by their email.

## Turning it on

Login with Google, in the settings of the owner, has each step with its link, the exact address to paste, and what is still missing. In short:

1. In the [Google Cloud console](https://console.cloud.google.com/auth/overview), choose a project or create one, and in Google Auth Platform press Get started. In Audience, choose Internal if everybody has an account of your organization, and External if not. guri only asks for `openid` and `email`, which need no review by Google and no list of test users.
2. In [Clients](https://console.cloud.google.com/auth/clients), create one of the type Web application. In Authorized redirect URIs, add the address where you open guri with `/logins/google/callback` at the end, exactly, like `http://127.0.0.1:4821/logins/google/callback`. Add all the ones that you use. A client that you made for Gmail and Calendar works too, with this address added.
3. Paste the client ID in the settings, which keep it in `config.json`: `"plugins": { "oauth-google": { "client_id": "….apps.googleusercontent.com" } }`. It is not a secret.
4. Open the gateway again. It asks for the client secret in its terminal and keeps it in the keychain, or reads it from `GOOGLE_CLIENT_SECRET`, which is the way on a server without one. Do not paste it in any chat or file.

Google only comes back to the computer of the browser, or to an address with https and a name, which has to be in `server.url` of `config.json`: not to one like `https://192.168.1.7`. It can take from five minutes to some hours to know a new address. While the `plugins` of `config.json` have no `oauth-google`, only the owner sees something of the plugin: its steps. Do not write `domain` or `url` alone, because then people see a button that is not ready.

What `plugins.oauth-google` can have:

| Name | What it is |
|---|---|
| client_id | The one of the client. It is needed |
| domain | Only the accounts of that Google Workspace can be linked and log in, like `"example.com"`, or a list |
| url | The address, or a list, of a web of guri on a server apart, which the gateway does not know |

## Using it

- **Linking**: in Accounts of the settings. It asks for your password, takes the browser to Google, where you choose the account, and comes back. Only an account that was linked can log in.
- **Logging in**: the page and the desktop have a button. In the terminal write `/google` as your username: it opens the browser, which comes back to the terminal by itself, also when the gateway is on another computer. If the browser is the one on another computer, like over ssh, paste in the terminal the address where it ended, even if the page could not be opened.
- **With an invitation**: who opens it chooses a password and can link their account in the same step.
- **Taking it away**: Stop logging in with Google, in the same place. It closes your other sessions.

The password works as always, so nobody is locked out if Google fails, the client is deleted or the plugin is turned off.

## What a session without the password cannot do

The accounts that a person connected for the bots are encrypted with their password, and Google gives nothing that could take its place. So a session that began with Google does not open them. If nobody has opened them since the gateway did, the first message to a bot that needs one asks for the password, once in that session. The rest works from the start.

## Who can come in

- Whoever controls the account of Google of a person can log in as them, and **whoever writes to a bot can run commands as the user of the gateway**. Turn on the two-step verification of Google, and take the account away on a screen if you lose it. While the gateway has the accounts of that person open, their bots use them for that session too.
- The account is known by the number that Google gives it and never changes, and not by the email, which can be of somebody else later.
- Each account of Google is of one person, and each person has one. When one is linked, all the screens of that person say so. Another one takes its place, and closes the other sessions.
- When the password of a person changes, or the owner takes away their access, the account that was linked is forgotten. So if you think that somebody came in as you, change your password, and then link your account again.
- guri keeps the number and the email of the account, and nothing that Google could be asked with.

If the secret gets out, in the client press Add secret, open the gateway with `--key` to write the new one, and then disable the old one.
