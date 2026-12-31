# Isolated agents

Runs the agents in this Mac, and in the Macs that people add, inside of one Linux machine that all of them share. The machine keeps the Mac apart: its files, its keychain, its programs and its network are not there. In it each agent has, for each channel and person, a user, a home, processes, temporary files and a network of its own, and [nono](https://github.com/nolabs-ai/nono) around what it runs. It is on by itself. For now it needs a Mac with an Apple processor. In another computer nothing runs, and guri says it.

If the Mac does not have the developer tools of Apple, the first turn, or `guri join`, opens the window of macOS that installs them: click Install, and guri goes on by itself when they are there. With nobody logged in, or by ssh, no window opens: log in to the desktop of that Mac and run `xcode-select --install` in its terminal.

The first command downloads 515 MB of fixed files, from Debian, Node, nono and what the agents that are programs need, and checks the hash of each one. They are kept, so a new version of guri only downloads what changed. Nothing is installed in the system: all is in `machine` of the data. If something is missing or is not what was expected, nothing runs, and there is no way to go on without it.

- It opens with the first command and turns off a minute after the last one. What an agent left running ends with its turn, or with the command where only its commands run here.
- A turn goes on if the gateway closes, and keeps the machine on. When it can do nothing more without the gateway it waits ten minutes for it, and ends.
- It can take a quarter of the memory of the Mac, which gets it back when it turns off.
- The homes are in `homes.raw`, and the system in another file, which a new version of guri makes again.

## What an agent can do

- Write in its home and in `/tmp`, and install there what it needs. It is never root.
- Open a server and try it in `localhost`. No other agent reaches it, and the Mac neither.
- Reach the internet, by TCP and IPv4. The machine has no network: the program that opens it, outside, makes each connection, and refuses the addresses of this Mac, of its networks and all the private ones, whatever runs inside.

## What it does not isolate

- **The internet.** An agent can send out what it has in its home.
- **The kernel of Linux** is one for all the agents. A fault in it would let one reach the others, not the Mac.
- **The processor, the memory and the disk of the machine** are of all: one agent can leave the others without them.
- **What a plugin gives to the commands.** A token of `bash/env`, like the one of GitHub that lasts an hour, is for the commands, so an agent can read it.

Only the owner can use the computer of the gateway.

## Adding a Mac

With `"plugins": { "computers": {} }` in `config.json`, each person can add a Mac in Computers, in the settings. It gives a code, and on that Mac, with guri:

```sh
guri join https://guri.example.com
```

- Only the commands of the agents of that person run there, in a machine like this one. The rest of the turn stays in the gateway.
- It opens the connections, so nothing has to be open in it. It is there while the program is open.
- Disconnect it in the same place. The files of the agents stay in it.

`bun test tests/real/machine.test.js` makes the machine and tries to get out of it, with secrets that it makes up.
