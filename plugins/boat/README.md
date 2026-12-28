# boat

One Linux machine of [boat.dev](https://docs.boat.dev) for each agent in each channel and for each person. Who gets the name of a person who was removed is somebody else, and gets another machine. It is one more place to choose next to where a person writes, and the one that is used if nobody chooses, unless Advanced in the settings says another. Without this plugin, and when its owner chooses it, the bots run on the machine of the gateway, as whoever opened it, and only for that person: the others can talk to the bots, but not make them run anything.

- A machine starts with the message: the agent runs whole in it, and if it cannot start, the person is told why and nothing runs in the gateway instead. With "Only its commands" in the settings it starts with the first command, and an answer without commands starts none.
- The calls to the model leave from the machine, with the key of who it is for. The key of this guri goes only into a machine of the owner, where nobody else can write to the agent and where nothing was written from another service: any command that runs there could read it. In the other cases those calls leave from the gateway.
- An agent starts clean in each channel, also in one inside another, and when another agent opens a chat with it. In a channel with more people, each one who asks gets another machine. The files of one machine are not in the others: what passes between them is what is written in guri.
- The whole turn of an agent runs in its machine: a small program goes in, and asks the gateway for each step, which saves it. Its programs use guri by its API, at `GURI_URL` with a token of that turn. A turn ends as it began. "What the computer of an agent does", in Advanced, or `in_machine` for one channel in `config.json`, always leaves there only the commands, with `commands`. If boat fails nothing runs on the machine of the gateway instead: the agent gets the error, or the person is told if the whole turn was there. The files that a machine has in `/home/guri/workspace`, where the agents worked before, go to their new folder with the next command.
- It stops when the agent has been idle for `idle_seconds`, and starts again with the same disk on the next command. Each thing that its agent is asked while it is on gives it that time again. What was running in the background ends when it stops.
- When boat has no place for one more at the same time, the one that was used least recently stops, if its agent does nothing. Its disk stays.

## What the screens say

Each person sees, in the button of the computer over the field, what the machines of their agents do in the channel that is open, and never the ones of another person: that one starts for the first time, that it wakes up with its files, that it is asleep, or why it did not start and what to do, like when too many were started, there is no money left in boat or the key is wrong. If boat deleted its files, because nobody used it for weeks, it says so until it goes to sleep.

The plugin knows when boat stops each machine, and saves it, so it asks boat nothing to say it, also when the gateway opens again. If somebody stops or deletes a machine in the dashboard of boat, the screens say it the next time that its agent is asked.

## Turning it on

Add this to `config.json`, and open the gateway again:

```json
"plugins": { "boat": { "type": "small", "idle_seconds": 1800 } }
```

The owner also chooses the waiting time in Settings, in Boat. Both are optional, so `"plugins": { "boat": {} }` is enough. `type` is the size of the new machines. The gateway asks for the API key, or reads it from `BOAT_API_KEY`, which is the way on a server without a keychain. The key only has to be able to create, start, stop, change and run commands in its own sandboxes, and to read the limits of the account (`account.read`). Without that right the machines start all the same, but guri cannot see how many starts are left, so boat can charge the ones over the plan. The owner is told once each time that the gateway opens.

Without `boat` in the `plugins` of `config.json` the plugin does nothing and asks for nothing. Who used boat last goes on with it when they write, and nothing runs in another place by itself: guri says it, and the person chooses one, or the owner in Advanced.

## Where the gateway runs

Not in boat: its smallest machine has 4 GB, and the gateway needs much less. A small server, for example with 0.5 GB, is enough, because the programs of the agents run in their machines. It has to stay open, and the machines do not.

## What it costs

At the prices of December 2026, a `small` machine (2 vCPU, 4 GB) is $0.018 per hour while it is on, and nothing while it is stopped: about $13 a month if it never stops. The plans start at $20 a month, which come back as machine time.

A plan also limits how many machines start: 12 per minute, 60 per hour and 200 per day in the one of $20. To wake one up counts as much as a new one. Before each start the plugin asks boat how many are left. With none, nobody asks again until there is one: a command waits up to three minutes, the ones of a person before the ones that a bot asked for, and after that it fails and the screens say when to try again. boat sells more starts, and the plugin never makes one of those if its key can read the limits. Each new channel where an agent runs something is one more start, also the one that a routine opens each time. A short `idle_seconds` saves hours and spends starts.

## Who can read what

- The turns that run whole in a machine run their commands, and the program that does a whole turn, under [nono](https://github.com/nolabs-ai/nono), of one release with its hash in `src/nono.js`: they can only use the home and `/tmp`, so they cannot read the key of the model, and `sudo` does not work, so no `apt`. Where nono cannot run, the turn goes on without it and the state of the machine says why, unless it ran in that machine before: then the turn ends. Turns with *Only its commands* are not protected and may leave programs that read a later key.
- Without that, and in the other turns, an agent can read all that is in its machine, where it has sudo: also a secret that a program gets there, like the token of an account that its person connected. So the token that each person connects is given to boat, and to the agents that they use.
- No machine is shared: the account of one person is never in the machine of another one, also with the same agent in the same channel.
- A secret goes through the API of boat to the machine, never in the text of a command, which others could see. The keys of guri stay in the gateway, but for the one of the model in a machine of the owner, as said above: it goes in the input of the program that makes each request, never in a file.
- The machines are created with `noEnv`, so nothing of the boat account is inside, and with `monitoring` off, so boat does not keep the commands or what they print.
- What an agent saves for a person in a channel is only in that machine: another person, or the same one in another channel, gets another one.

A package of the system that the bot installs goes away when the machine stops: only its home stays.

`boat.json`, in the folder of the data, has the id of this guri, of each machine with when boat stops it, and the starts of the last day with why each one was: `new`, `woken` or `tried again`. The gateway prints them too. Turning the plugin off does not delete the machines: do it in the dashboard of boat.
