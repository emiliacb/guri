# Computers of people

Each person can add a Mac with an Apple processor, or a Linux that can make virtual machines, in Computers, in the settings. It gives a code, and on that computer, with guri:

```sh
guri join https://guri.example.com
```

The app for Linux has that `guri` in its folder `share/guri-desktop`. From the code of guri it is `bun src/main.js join https://guri.example.com`, and [Install](../../README.md#install) says how to have it.

- The commands of the agents of that person run there, and if they are the owner of guri, the ones of everybody who is not a guest. Nobody else can add one for the others: who has a computer could read what runs in it, and the owner has the gateway already.
- With Auto, a new conversation goes to the computer of the gateway if it can be used. In My computer it goes to the one of its person, or to the one of the owner if that is away, and then goes on where its files are.
- Each agent has a place of its own for each channel and person, in a Linux machine that keeps the computer apart. The rest of the turn stays in the gateway.
- It opens the connections, so nothing has to be open in it. On a Mac it is there while the program is open.
- The window does the same without a code, with Use this computer in the same settings, while it is open.
- Disconnect it in the same place. The files of the agents stay in it.

While it is off nothing runs in them. `guri join` keeps trying, and they come back when it is on again, without another code.

## On Linux

`guri join` connects, and leaves a service of systemd of that person in its place, without root. So the terminal can be closed, and it goes on after a restart, a sleep or a cut.

- To take it out, disconnect it in the settings, or run there the command that `guri join` says at the end. Do it before you delete guri, or the service stays and tries for ever.
- After you move guri or bring a new version, run `guri join` again, without a code. What runs there at that moment is cut.
- Without systemd, or with `su` if the systemd of that person does not answer, it lasts while the terminal is open, and it says so.
- With `sudo`, if guri or its data are in a folder of another person, it lasts while the terminal is open too: who can change what a service of root runs would be root.
- If nobody may leave programs running there without being signed in, it goes on only while that person is, and it says the command for an administrator.
- If it says that it cannot make virtual machines, turn on virtualization in its BIOS. A rented server is often a virtual one, and many cannot: ask its company for nested virtualization.
- If it asks for permission for `/dev/kvm` and works in the terminal after that, but not in the service, restart that computer once: what was open keeps the permissions of before.
- On a desktop that gives `/dev/kvm` only to who is signed in, after a restart it comes back when that person signs in.
- The service does not have the variables of the terminal, like the ones of a proxy.
