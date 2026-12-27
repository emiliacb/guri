# containers

One Linux container for each agent in each channel and for each person, in the computer where the gateway runs. It is one more place to choose next to where a person writes, and the one that is used if nobody chooses, unless Advanced in the settings says another. For who wants the agents apart from their files and pays for no service.

- The first command of an agent makes its container, and the next ones use it. If it is on, the whole turn of the agent runs in it.
- It stops when nobody used it for `idle_seconds`, and starts again with its files, except the ones in `/tmp`. If the gateway closes it stays on, and the next gateway stops it.
- If one does not start nothing runs in the computer instead: the agent gets the error, and the screens say it.

## Turning it on

Install docker, podman or [the container of Apple](https://github.com/apple/container), open it, and add this to `config.json`:

```json
"plugins": { "containers": { "program": "docker", "image": "node:24", "idle_seconds": 1800 } }
```

All three are optional, so `"plugins": { "containers": {} }` is enough. `program` is `docker`, `podman`, `container`, or the path of one. The first time it downloads the `image`, which can be any one with bash, the `timeout` of coreutils and node. The commands run as the user of the image. An agent that is a program, like a coding CLI, needs an image that has it.

A new `image` is only for the containers that are made after it.

## In your own computer

The gateway can be in a server, and the containers in the computer of each person. Add this to its `config.json`, with or without `containers`:

```json
"plugins": { "computers": {} }
```

Each person then has "Add a computer" in Accounts, in the settings. It gives a code, and on the other computer, with guri and docker, podman or the container of Apple:

```sh
guri computer --url https://guri.example.com
```

- It asks for the code only the first time. While it is open, "My computer" is one more place to choose, only for who added it. An agent stays in the computer where its files are.
- The computer opens the connections, so nothing has to be open in it. The address needs `https`, except in the same computer.
- If it goes away an agent waits for it for 3 minutes, and then says so. What was running goes on, and the gateway gets what it said when it is back.
- The gateway says which program to run and for whom, and nothing else. The image and the rest are said by the computer, in `"plugins": { "computer": { "image": "node:24" } }` of its own `~/.guri/config.json`, with the same names as `containers`.
- Disconnect it in the same place. Its containers stay in it, turned off after their time.

Whoever has the gateway can run anything in those containers. They have the network, and nobody proved that one cannot reach the other computers of the local network: do not add a computer where that matters.

## Who can read what

- Nothing of the computer is inside: no folder of it, and none of its variables. The agent has its own disk, and the network, so it can reach what the computer offers to its own containers.
- No container is shared: the account of one person is never in the one of another, also with the same agent in the same channel.
- An agent can read all that is in its container, also a secret that a program gets there. A secret goes in the environment, never in the text of a command.
- Docker and podman share the kernel with the computer, or with their virtual machine. The one of Apple gives a virtual machine to each container.

## Taking them away

guri never deletes a container or an image. Its containers have the label `guri`, and `agent`, `channel` and `person` say whose each one is. With docker, `docker ps -a --filter label=guri` shows them, and `docker rm` deletes one with its files: the next command of its agent makes another one. `containers.json`, in the folder of the data, has which ones are on.
