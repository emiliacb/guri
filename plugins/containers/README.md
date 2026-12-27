# containers

One Linux container for each agent in each channel, in the computer where the gateway runs. It is only for the owner, the first person: one more place to choose next to where they write, and the one that is used if they do not choose, unless Advanced in the settings says another. For who wants the agents apart from their files and pays for no service.

- The first command of an agent makes its container, and the next ones use it. If it is on, the whole turn of the agent runs in it.
- It stops when nobody used it for `idle_seconds`, and starts again with its files, except the ones in `/tmp`. If the gateway closes it stays on, and the next gateway stops it.
- If one does not start nothing runs in the computer instead: the agent gets the error, and the screens say it.

## Turning it on

Install docker, podman or [the container of Apple](https://github.com/apple/container), open it, and add this to `config.json`:

```json
"plugins": { "containers": { "program": "docker", "image": "node:24", "idle_seconds": 1800 } }
```

All three are optional, so `"plugins": { "containers": {} }` is enough. `program` is `docker`, `podman`, `container`, or the path of one. The first time it downloads the `image`, which can be any one with bash, the `timeout` of coreutils and node. The commands run as the user of the image, and never as root: see below. An agent that is a program, like a coding CLI, needs an image that has it.

The one of Apple gives 1 GB of memory to each container, unless its own settings say another thing.

A new `image` is only for the containers that are made after it.

## Who can read what

- Nothing of the computer is inside: no folder of it, and none of its variables. The agent has its own disk.
- It has the whole network. So it can reach the internet, the router and the other computers of the local network, the open ports of the other containers, and what this computer offers on any address that is not 127.0.0.1, like a development server. Docker Desktop and podman also have a name for its 127.0.0.1, like `host.docker.internal`, where a database can have no password, and the gateway, which asks for a login. The one of Apple does not, unless an administrator makes one. That is why only the owner can use this place.
- No container is shared: each agent has another one in each channel.
- A turn that runs whole in one runs its commands and its program under [nono](https://github.com/nolabs-ai/nono) where the kernel lets it, so they cannot read the key of the model; once it ran in a container, a turn there does not go on without it. Turns with *Only its commands* are not protected and may leave programs that read a later key.
- Without that, an agent can read all that is in its container, also a secret that a program gets there. A secret goes in the environment, never in the text of a command.
- Nothing of an agent runs as root: if the user of the image is root, it is its user `node`, or one named `guri`, which gets the home of root, also in a container that was there before. So there is no `apt`: build an image with what the agents need and set it in `image`, or let them install in their home, which stays.
- Docker and podman share the kernel with the computer, or with their virtual machine. The one of Apple gives a virtual machine to each container.

## Taking them away

guri never deletes a container or an image. Its containers have the label `guri`, and `agent`, `channel` and `person` say whose each one is. With docker, `docker ps -a --filter label=guri` shows them, and `docker rm` deletes one with its files: the next command of its agent makes another one. `containers.json`, in the folder of the data, has which ones are on.
