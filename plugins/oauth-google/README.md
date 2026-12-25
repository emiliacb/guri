# oauth-google

Log in to guri with an account of Google, besides the password. It has no dependencies.

Google only says who somebody is. Who comes in is decided by guri: a person who is already here and linked their account while they were logged in, with their password. Nobody is created, or found by their email.

## Turning it on

guri has to be open on the computer of the browser, like `http://127.0.0.1:4821`, or have an address with https and a name in `url` of `config.json`. Google does not come back to another one, like `http://server:4821`.

1. In the [Google Cloud console](https://console.cloud.google.com/auth/overview), choose a project or create one, and in Google Auth Platform press Get started. Write a name for the app, like guri, and an email.
2. In Audience, choose Internal if only the accounts of your organization will log in, and External if not. guri only asks for `openid` and `email`, which need no review by Google and no list of test users.
3. In [Clients](https://console.cloud.google.com/auth/clients), press Create client and choose the type Web application.
4. In Authorized redirect URIs, add the address where you open guri with `/logins/google/callback` at the end, exactly. Add all the ones that you use:
   - `http://127.0.0.1:4821/logins/google/callback`
   - `https://guri.example.com/logins/google/callback`
5. Press Create. Copy the client ID, and the client secret, which Google shows only then. Do not paste the secret in any chat or file.
6. In `config.json` write the client ID, which is not a secret: `"oauth-google": { "client_id": "….apps.googleusercontent.com" }`.
7. Open the gateway again. It asks for the secret in its terminal and keeps it in the keychain, or reads it from `GOOGLE_CLIENT_SECRET`, which is the way on a server without one.

Google can take from five minutes to some hours to know a new address. Without `client_id` the plugin does nothing, asks for nothing and is not seen.

What `"oauth-google"` can have:

| Name | What it is |
|---|---|
| client_id | The one of the client. It is needed |
| domain | Only the accounts of that Google Workspace can be linked and log in, like `"example.com"`, or a list |
| url | The address, or a list, of a web of guri on a server apart, which the gateway does not know |

## Using it

- **Linking**: in Accounts of the settings. It asks for your password, takes the browser to Google, where you choose the account, and comes back. Only an account that was linked can log in.
- **Logging in**: the page has a button. In the terminal write `/google` as your username: it opens the browser, which comes back to the terminal by itself, also when the gateway is on another computer. If the browser is the one on another computer, like over ssh, paste in the terminal the address where it ended, even if the page could not be opened.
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

## Gmail and Calendar

They are not part of this. They would be another plugin, with its own permission and a key for each person that has to be kept encrypted.
