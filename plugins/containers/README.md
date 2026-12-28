# containers

One Linux container for each agent in each channel, in the computer where the gateway runs. It is only for the owner, the first person: one more place to choose next to where they write, and the one that is used if they do not choose, unless Advanced in the settings says another. For who wants the agents apart from their files and pays for no service.

- The first command of an agent makes its container, and the next ones use it. If it is on, the whole turn of the agent runs in it.
- It stops when nobody used it for `idle_seconds`, and starts again with its files, except the ones in `/tmp`. If the gateway closes it stays on, and the next gateway stops it.
- If one does not start nothing runs in the computer instead: the agent gets the error, and the screens say it.

## What it needs

Install docker, podman or [the container of Apple](https://github.com/apple/container). Nothing else: guri finds which one there is, and turns it on the first time that an agent runs something. If the image is not there, or the kernel that the one of Apple needs, Computers, in the settings, says how large they are and has the button that downloads them, once.

To choose it yourself, in the settings of the plugin or in `config.json`:

```json
"plugins": { "containers": { "program": "docker", "image": "node:24", "idle_seconds": 1800 } }
```

All three are optional. `program` is `docker`, `podman`, `container`, or the path of one. The `image` can be any one with bash, the `timeout` of coreutils and node, 22.14 or later (23.7 or later in 23) for what gets the key of a model. The commands run as the user of the image, and never as root: see below. An agent that is a program, like a coding CLI, needs an image that has it. With `"enabled": false` there are none.

The one of Apple gives 1 GB of memory to each container, unless its own settings say another thing.

A new `image` is only for the containers that are made after it. To give the agents programs of the system, set `image` to one of yours that has them.

## In your own computer

The gateway can be in a server, and the containers in the computer of each person. Add this to its `config.json`, with or without `containers`:

```json
"plugins": { "computers": {} }
```

Each person then has "Add a computer" in Accounts, in the settings. It gives a code, and on the other computer, with guri and docker, podman or the container of Apple:

```sh
guri join https://guri.example.com
```

- It asks for the code only the first time. While it is open, "My computer" is one more place to choose, only for who added it. An agent stays in the computer where its files are.
- The computer opens the connections, so nothing has to be open in it. The address needs `https`, except in the same computer.
- If it goes away an agent waits for it for 3 minutes, and then says so. What was running goes on, and the gateway gets what it said when it is back.
- The gateway says which program to run and for whom, and nothing else. The image and the rest are said by the computer, in `"plugins": { "join": { "image": "node:24" } }` of its own `~/.guri/config.json`, with the same names as `containers`.
- Disconnect it in the same place, where the owner also sees the ones of everybody. Its containers stay in it with their files, and `guri join` turns them off when it hears of it. A person who loses their access loses their computers, and a new password disconnects them too. Who gets the name of a removed person after is somebody else: also in the same computer, they get other containers.
- Only the turns that you started run in your computer. Whoever has it can read all of those turns, with what the agent is told and what it remembers of that channel, and can answer in its place. With that it asks guri only for what a turn of that agent for you can ask: never the turn or the things of another person.

What your agents do there, and so whoever has the gateway, reaches the network of that computer, as the next part says. Do not add a computer where that matters.

## Who can read what

- Nothing of the computer is inside: no folder of it, and none of its variables. The agent has its own disk.
- It has the whole network. So it can reach the internet, the router and the other computers of the local network, the open ports of the other containers, and what this computer offers on any address that is not 127.0.0.1, like a development server. Docker Desktop and podman also have a name for its 127.0.0.1, like `host.docker.internal`, where a database can have no password, and the gateway, which asks for a login. The one of Apple does not, unless an administrator makes one. That is why only the owner can use the containers of the gateway, and only you the ones of your computer.
- No container is shared: each agent has another one in each channel.
- A turn that runs whole in one runs its commands and its program under [nono](https://github.com/nolabs-ai/nono) where the kernel lets it, so they cannot read the key of the model; once it ran in a container, a turn there does not go on without it. Turns with *Only its commands* are not protected and may leave programs that read a later key.
- Without that, an agent can read all that is in its container, also a secret that a program gets there. A secret goes in the environment, never in the text of a command.
- Nothing of an agent runs as root: if the user of the image is root, it is its user `node`, or one named `guri`, which gets the home of root, also in a container that was there before. So there is no `apt`, and they install in their home, which stays. A container where an agent ran as root before is kept as it is, with its files, and the page of the computers says that what was changed there can read the keys that are used in it.
- Docker and podman share the kernel with the computer, or with their virtual machine. The one of Apple gives a virtual machine to each container.

## Taking them away

guri never deletes a container or an image. Its containers have the label `guri`, and `agent`, `channel` and `person` say whose each one is. With docker, `docker ps -a --filter label=guri` shows them, and `docker rm` deletes one with its files: the next command of its agent makes another one. `containers.json`, in the folder of the data, has which ones are on.
