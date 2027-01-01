# wui

guri in a browser. The gateway serves it, on http://127.0.0.1:4821.

## As an app

Chrome and Edge install it from the address bar or their menu, and Safari on an iPhone with Share, Add to Home Screen. There you log in once more, inside of the app. It stays logged in until you log out or do not use it for 30 days. From another device it needs HTTPS.

An iPhone needs iOS 18.2 or later.

## Notifications with guri closed

Turn on "Notify me when guri is closed" in the menu of your name, in each browser where you want it. It says who wrote and where, never what they said. On an iPhone only the app of the Home Screen can. Log out ends it in that browser: closing the tab does not. For Chrome, Firefox, Safari and Edge the gateway has to reach the internet, and its key for them is in `push.json`, in the folder of the data.

## From another computer

It is plain HTTP, so it only answers on this computer until you put HTTPS in front, like Caddy or `tailscale serve`, and write that address in Advanced of the settings. With an address without HTTPS the gateway does not open the port, because anybody on the way could read the passwords.

In `server` of `config.json`:

- `listen`: the address and the port of the gateway, like `0.0.0.0:4821`. `GURI_LISTEN` says it for one run
- `url`: the address that people open, like `https://guri.example.com`, also in Advanced of the settings. `GURI_URL` says it for one run
- `proxies`: the addresses of the servers in front, which guri believes about who asks. Each address, and of IPv6 each /64, has the same chance of being the next to log in. When too many wait, one of those with the most tries is refused, so somebody with many addresses can get others refused. Behind a server that is not here everybody has the same one, so somebody who guesses passwords makes the others wait more
- `GURI_PROXIED`, in the environment: for a proxy in front whose address nobody knows. `1` believes the last address of its `X-Forwarded-For`, and the name of another header, like `x-real-ip`, believes that one. Only when nothing else reaches the port, or whoever does says any address. On Render and Railway it is already set
- `web: false`: the gateway goes on without the web

## On a server apart

`guri wui --url https://guri.example.com` serves only the web, and keeps nothing. It has its own `listen`, `url` and `proxies` in `plugins.wui` of its `config.json`. The gateway has to have the address of this server in its `server.proxies`.

## Without a connection

Once it was opened in a browser, that browser says it when guri does not answer or there is no internet, and opens it when it is back. For that `worker.js` stays in the browser: only that page, never a copy of the messages. Firefox needs version 147.
