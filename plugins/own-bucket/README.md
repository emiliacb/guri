# Bucket of your own

A bucket in the computer of the gateway, for the plugins that keep files in one, like Files. With it the computer of each agent is copied, with no account in any service and nothing to paste. [Garage](https://garagehq.deuxfleurs.fr) has it: a free program apart, that you install.

**It is not a backup of the gateway.** The bucket is on the same disk, in the folder `own-bucket` of the data: if that disk is lost, so are the copies. It is for when an agent loses its computer.

**Without an address of its own it is slow, and only for small copies.** The bucket answers only inside the computer of the gateway, where the computers of the agents do not reach, so all goes through the gateway, a piece at a time. Files copies then a home of up to 512 MB, and not of 5 GB.

## Turning it on

1. Install Garage 2.3 or later. In a Mac, `brew install garage`. In Linux it is one file, [from its releases](https://garagehq.deuxfleurs.fr/download/), in a folder of the PATH. guri never downloads it.
2. Add this to `config.json`, and open the gateway again:

```json
"plugins": { "own-bucket": {} }
```

guri makes the bucket and its keys, and starts and stops Garage with the gateway. If it falls it starts again, and the owner reads why. The settings say whether it is on. Garage asks for 1 GB of memory.

| Field | What it is |
|---|---|
| `program` | Garage, `"garage"`, or its path |
| `port` | Where it answers, 3900. It also takes the next one |
| `url` | An https address where the computers of the agents and the browsers reach it |
| `free_gb` | With less than this free in the disk nothing else is copied, 5 |

## With an address

If you have a server that gives https, like Caddy, make an address of it lead to `127.0.0.1:3900`, with the `Host` as it came, and write it in `url`. Then the computers send and get their files by themselves, with links for one object each, homes of up to 5 GB are copied, and what agents share is opened with links that last an hour, which anyone who has one can use.

A bucket in the settings of Files goes before this one. The copies do not move from one to the other: what is in the one of before stays there.

## What is where

- `own-bucket/keys.json` has the keys, only for the user of the gateway. Any program of the computer can reach the port, but without the keys it gets nothing.
- `own-bucket/data` and `own-bucket/meta` have what is in the bucket. A copy of the whole folder with the gateway closed is a copy of it, but the copies of the computers also need `files.key`, in the data folder.
- `own-bucket/garage.log` has what Garage said since it started last.

A guri that starts from zero leaves the whole folder in its copy, and makes a new one. Taking the plugin away leaves the folder where it is.

## Trying it for real

`tests/real/own-bucket.sh` does it in a Linux with docker, bun and curl: it downloads a fixed version of Garage, and runs it only if its checksum is the one that `GARAGE_SHA256` says, because its site gives none.
