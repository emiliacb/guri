# guri on a server

One container with 512 MB, and a disk in `/data` with everything that has to stay. A platform without a disk that stays does not serve, like the free servers of Render: each new version would start from nothing.

| | Each month | How |
|---|---|---|
| **Render** | [$7](https://render.com/pricing) for the server and [$0.25](https://render.com/pricing) for 1 GB of disk | The button of the [README](../README.md), which reads `render.yaml` |
| **Railway** | [$5](https://docs.railway.com/pricing/plans), with $5 of use included, which should be enough for guri alone. The free plan [sleeps](https://docs.railway.com/pricing/free-plan), and a routine would not run | New project from this repository, a volume in `/data`, a public domain, and the variables. `railway.json` says the rest |
| **Vultr** | [$5](https://api.vultr.com/v2/plans?type=vc2) for a server with 1 GB | Paste [`vultr.sh`](vultr.sh) when you create it, as below. It gives itself HTTPS, without a domain |

**The first time.** The logs have a link that works once and for a day: who opens it is the owner, with the username and the password that they choose there. Nobody else can be, so do not share it. If the day passed, restart the server and it writes another. On Railway add the public domain first: if the link says 127.0.0.1, add it and restart.

**The variables.** `ANTHROPIC_API_KEY`, without which the bots do not answer, and `TZ`, like `Europe/Madrid`, for the hours of the routines. With a domain of your own, `GURI_URL` is its address, like `https://guri.example.com`.

**Who asks.** guri believes what the platform says about the address of each client. Your other services in its private network do not pass through its proxy, so they can say any address.

**What the bots can reach.** Their commands run in the same container, so they can read the data and the key. The plugin `boat` gives them a machine of their own. The agent @claude needs Claude Code, which is not here.

**On Vultr.** Create a server with Debian 13 or Ubuntu 24.04, 1 GB of memory and an IPv4 address, and as its startup script paste `vultr.sh` with your key of Claude in its line. In some minutes, log in as root, with SSH and the password in the panel: it shows the link of the first time.

- The key stays in the script, which your panel of Vultr shows, and which anything that runs in the server can read at the metadata address: use a key only for guri.
- `guri-update` brings a new version. To change the key, edit `/usr/local/sbin/guri-update` and run it. `docker restart guri` writes another link, and `docker exec guri copy-data > guri.tar.gz` makes a copy of the data.
- The certificate lasts six days and renews itself, so ports 80 and 443 have to stay open to everybody, also in a firewall group of Vultr. If the link does not open, `docker logs caddy` says why, and if there is no link, `/var/log/cloud-init-output.log`.

**A new version.** On Render, Manual Deploy and then Deploy latest commit. On Railway, [Deploy Latest Commit](https://docs.railway.com/deployments/deployment-actions), which is in Cmd+K; Redeploy would use the same version again. It is closed for a moment, and the data stays.

**A copy of the data.** Render keeps [one of each day for a week](https://render.com/docs/disks), and Railway the ones that you turn on in [Backups](https://docs.railway.com/volumes/backups). To have one yourself, write `copy-data > /tmp/guri.tar.gz` in the shell of the server, and bring it with the address of SSH that the platform gives, once it has your key ([Render](https://render.com/docs/ssh), [Railway](https://docs.railway.com/cli/ssh)):

```sh
scp -s <address>:/tmp/guri.tar.gz .
tar -tzf guri.tar.gz           # it is whole if this lists chat.db
mkdir guri-copy && tar -xzf guri.tar.gz -C guri-copy
guri gateway --dir guri-copy   # it opens on any computer
```
