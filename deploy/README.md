# guri on a server

One container with 512 MB, and a disk in `/data` with everything that has to stay. Without it, like in the free servers of Render, each new version starts from nothing.

| | Each month | How |
|---|---|---|
| **Render** | [$7](https://render.com/pricing) for the server and [$0.25](https://render.com/pricing) for 1 GB of disk | The button of the [README](../README.md), which reads `render.yaml` |
| **Railway** | [$5](https://docs.railway.com/pricing/plans), with $5 of use included, which should be enough for guri alone. The free plan [sleeps](https://docs.railway.com/pricing/free-plan), and a routine would not run | New project from this repository, a volume in `/data`, a public domain, and the variables. `railway.json` says the rest |

**The first time.** The logs have a link that works once and for a day: who opens it is the owner, with the username and the password that they choose there. Nobody else can be, so do not share it. If the day passed, restart the server and it writes another. On Railway add the public domain first, or the link says 127.0.0.1 until you add it and restart.

**The variables.** `ANTHROPIC_API_KEY`, without which guri does not answer, and `TZ`, like `Europe/Madrid`, for the hours of the routines. With a domain of your own, `GURI_URL` is its address, like `https://guri.example.com`.

**Encryption.** A server has no keychain. To encrypt the messages, Settings, Encryption gives you first a key: put it in `GURI_KEY`, and when guri opens again come back there. From then on guri does not open without it. If you lost it, put the recovery code of the owner in `GURI_CODE`.

**Who asks.** guri believes what the platform says about the address of each client. Your other services in its private network do not pass through its proxy, so they can say any address.

**Where the agents run commands.** Never on this server. Without one of these they answer but run nothing, and @claude, which is a program, does not answer:

- **A Mac with an Apple processor**, only for the agents of who adds it. Computers, in the settings, gives a code and the `guri join` to leave open there, with guri. [More](../plugins/computers/README.md)
- **[Boat](../plugins/boat/README.md)**, a paid machine for each agent. Put its key in `BOAT_API_KEY`, turn it on in Plugins, in the settings, and restart.
- **[Render](../plugins/render/README.md)**, a free and slow service for each person, which loses its files when it sleeps, unless a plugin copies them. @claude does not run there.

**A new version.** On Render, Manual Deploy and then Deploy latest commit. On Railway, [Deploy Latest Commit](https://docs.railway.com/deployments/deployment-actions), in Cmd+K, because Redeploy uses the same version. It is closed for a moment, and the data stays.

**A copy of the data.** Render keeps [one of each day for a week](https://render.com/docs/disks), and Railway the ones that you turn on in [Backups](https://docs.railway.com/volumes/backups). For your own, write `copy-data > /tmp/guri.tar.gz` in the shell of the server, and bring it with the address of SSH that the platform gives, once it has your key ([Render](https://render.com/docs/ssh), [Railway](https://docs.railway.com/cli/ssh)):

```sh
scp -s <address>:/tmp/guri.tar.gz .
tar -tzf guri.tar.gz           # it is whole if this lists chat.db
mkdir guri-copy && tar -xzf guri.tar.gz -C guri-copy
guri gateway --dir guri-copy   # on any computer, with GURI_KEY if you encrypted the messages
```
