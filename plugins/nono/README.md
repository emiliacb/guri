# nono

Runs the agents in the computer of the gateway, and in the Macs that people add. Each agent has a folder of its own for each channel and person, and [nono](https://github.com/nolabs-ai/nono) closes the rest. It is on by itself. For now it is only for macOS: in another system nothing runs, and guri says it.

guri downloads one fixed version of nono when the first agent needs it, checks its hash each time, and installs nothing in the system. If it is missing, does not start or is not the expected one, nothing runs. There is no option to go on without it. It needs node.

## What an agent can do

- Write only in its folder, in `agents-here` of the data. What it leaves running ends when nothing else runs for it.
- Read only its folder and the programs of the system, like the ones of Homebrew without their data and settings. Of your home, only the file of the program that does the whole turn of an agent, if it is there. Not the rest of it, your keychain, your clipboard, the data of guri, or the environment of other programs.
- Reach the internet, and in this computer only what guri opens for it. The key of a model stays in the proxy of nono, which only lets through what the model needs.

If the gateway closes, or is killed, a turn goes on for a minute. If no gateway opens in that time, it ends.

## What it does not isolate

- **The network.** By IPv4, an agent reaches the whole internet and your local network: the router, other computers, a printer. It can send out what it has in its folder.
- **The kernel and the user.** It is not a virtual machine. The agents run as you, and a fault of macOS or of nono would let one out.
- **The processor, the memory and the disk.** Nothing limits them: an agent can fill the disk or make the computer slow.
- **What is installed.** An agent sees which programs you have, and the names of the users of the computer.
- **Two services of macOS and the shared memory.** Of its services, an agent reaches the one of the names of the users and the one that checks certificates, which can ask the internet about one. It can also open the shared memory of another program of yours, if that has a name and it knows it.
- **What runs away faster than it is ended.** What an agent left is looked for without a pause, also what makes another process and ends all the time. A program that makes more than what can be ended in five seconds would win: guri says that something did not end.
- **What a plugin gives to the commands.** A token of `bash/env`, like the one of GitHub that lasts an hour, is for the commands, so an agent can read it.
- **The program that guides a turn.** It is of guri and runs outside of nono, as the gateway does. The commands and the programs of the agent run inside.

That is why only the owner can use the computer of the gateway.

## What does not work inside

- **A server.** An agent cannot listen in a port, not even to try its own web page, because it could take the port of another program. A socket in a file of its folder does work.
- **Other programs of this computer.** Your database or your web server in `localhost` cannot be reached.
- **IPv6.** All of it is closed, because it is another way to write the address of this computer. In a network with only IPv6 an agent has no internet.
- **Programs with windows, the capture of the screen, the clipboard, Spotlight and the keychain.**
- **Watching a folder** for changes, as `fs.watch` of node does. Watching one file works.
- **A node of volta, asdf or mise, by its name.** guri finds the real one for itself, but the commands of an agent cannot read the home where the manager is. Install one with Homebrew.

## Adding a Mac

With `"plugins": { "computers": {} }` in `config.json`, each person can add a Mac in Computers, in the settings. It gives a code, and on that Mac, with guri:

```sh
guri join https://guri.example.com
```

- Only the commands of the agents of that person run there, always under the nono of that Mac, whatever the gateway asks. The rest of the turn stays in the gateway.
- It opens the connections, so nothing has to be open in it. It is there while the program is open.
- Whoever has the gateway can run commands there inside those folders, with its network. Do not add a computer where that matters.
- Disconnect it in the same place. The files of the agents stay in it.

`bun test tests/real` tries to get out for real, with secrets that it makes up.
