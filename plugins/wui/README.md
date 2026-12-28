# wui

guri in a browser. The gateway serves it, on http://127.0.0.1:4821.

## From another computer

It is plain HTTP: outside your computer, put TLS in front or keep it in a private network. The browser only shows notifications on this computer or over HTTPS.

In `server` of `config.json`:

- `listen`: the address and the port of the gateway, like `0.0.0.0:4821`. `GURI_LISTEN` says it for one run
- `url`: the address that people open, like `https://guri.example.com`. `GURI_URL` says it for one run
- `proxies`: the addresses of the servers in front, which guri believes about who asks. Each address has the same chance of being the next to log in. Behind a server that is not here everybody has the same one, so somebody who guesses passwords makes the others wait more
- `web: false`: the gateway goes on without the web

## On a server apart

`guri wui --url http://server:4821` serves only the web, and keeps nothing. It has its own `listen`, `url` and `proxies` in `plugins.wui` of its `config.json`. The gateway has to have the address of this server in its `server.proxies`.
