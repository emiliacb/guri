# boat

One Linux machine of [boat.dev](https://docs.boat.dev) for each agent. Without this plugin the bots run their commands on the machine of the gateway, as whoever opened it.

- A machine starts when a message asks something to its agent: an @, a private conversation or a task from another bot. A /command does not start it, and an agent that nobody writes to has none.
- `bash`, and an agent that is a program, like a coding CLI, run in it. If boat fails the bot gets the error: nothing runs on the machine of the gateway instead.
- It stops when the agent has been idle for `idle_seconds`, or for half of it if the last thing that it did was a command, and starts again with the same disk on the next message. What was running in the background ends when it stops.

## Turning it on

Add this to `config.json`, and open the gateway again:

```json
"boat": { "type": "small", "idle_seconds": 1800 }
```

Both are optional, so `"boat": {}` is enough. `type` is the size of the new machines. The gateway asks for the API key, or reads it from `BOAT_API_KEY`, which is the way on a server without a keychain. The key only has to be able to create, start, change and run commands in its own sandboxes.

Without `"boat"` in `config.json` the plugin does nothing and asks for nothing.

## Where the gateway runs

Not in boat: its smallest machine has 4 GB, and the gateway needs much less. A small server, for example with 0.5 GB, is enough, because the programs of the agents run in their machines. It has to stay open, and the machines do not.

## What it costs

At the prices of December 2026, a `small` machine (2 vCPU, 4 GB) is $0.018 per hour while it is on, and nothing while it is stopped: about $13 a month if it never stops. The plans start at $20 a month, which come back as machine time.

A plan also limits how many machines start: 12 per minute, 60 per hour and 200 per day in the one of $20. Over that boat answers 429, and the plugin waits up to three minutes or says when to try again. A short `idle_seconds` saves hours and spends starts.

## Who can read what

- The commands of a bot run as the user `guri`, without sudo or docker. If that user could become another one, the machine is not used.
- A program that gets a secret, like the token of a person, runs as `user`, the one of boat. The secret goes through the API of boat to the environment of that program, never in its arguments or in a file of guri, and its home is an empty folder that goes away. So the token that each person connects is given to boat. Linux does not let `guri` read the environment of a program of another user, also from something that was left in the background by the turn of somebody else. What nobody has checked in a real machine is if `guri` can act as `user` through what boat itself has there, like its agent in the port 8911 or the desktop.
- The machines are created with `noEnv`, so nothing of the boat account is inside, and with `monitoring` off, so boat does not keep the commands or what they print.
- All the people who talk to an agent share its machine, so what one asks it to save, another can ask it to read.

The bot cannot install packages of the system, because it has no sudo.

`boat.json`, in the folder of the data, has the id of this guri and of the machine of each agent. Turning the plugin off does not delete the machines: do it in the dashboard of boat.
