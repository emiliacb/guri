# Isolated agents

Runs the agents in this computer inside of one Linux machine that all of them share. The machine keeps the computer apart: its files, its keychain, its programs and its network are not there. In it each agent has, for each channel and person, a user, a home, processes, temporary files and a network of its own, and [nono](https://github.com/nolabs-ai/nono) around what it runs. It is on by itself. It needs a Mac with an Apple processor, or a Linux with glibc and a processor of x86-64 or Arm64 that can make virtual machines. In another computer nothing runs, and guri says why.

In Linux the machine is opened by [Firecracker](https://github.com/firecracker-microvm/firecracker), which guri downloads too. Nobody installs anything, but who runs guri has to be able to use `/dev/kvm`: guri tries to make a machine, and if it cannot it says what to do. In a server that is a virtual machine itself, its provider has to allow virtual machines inside. If `/dev/kvm` works and Firecracker cannot start there, each command fails with what it said, or after two minutes with "its Linux did not answer in time".

If the Mac does not have the developer tools of Apple, the first turn, or `guri join`, opens the window of macOS that installs them: click Install, and guri goes on by itself when they are there. With nobody logged in, or by ssh, no window opens: log in to the desktop of that Mac and run `xcode-select --install` in its terminal.

The first command downloads some 650 MB of fixed files, from Debian, Node, nono and what the agents that are programs need, and checks the hash of each one. They are kept, so a new version of guri only downloads what changed. Nothing is installed in the system: all is in `machine` of the data. If something is missing or is not what was expected, nothing runs, and there is no way to go on without it.

- It opens with the first command and turns off a minute after the last one. What an agent left running ends with its turn, or with the command where only its commands run here.
- A turn goes on if the gateway closes, and keeps the machine on. When it can do nothing more without the gateway it waits ten minutes for it, and ends.
- It can take a quarter of the memory of the computer, which gets it back when it turns off.
- The homes are in `homes.raw`, and the system in another file, which a new version of guri makes again.

## What an agent can do

- Write in its home and in `/tmp`, and install there what it needs. It is never root.
- Open a server and try it in `localhost`. No other agent reaches it, and the computer neither.
- Reach the internet, by TCP and IPv4. The machine has no network: the program that opens it, outside, makes each connection, and refuses the addresses of this computer, of its networks and all the private ones, whatever runs inside.

## What it does not isolate

- **The internet.** An agent can send out what it has in its home.
- **The kernel of Linux** is one for all the agents. A fault in it would let one reach the others, not the computer.
- **The processor, the memory and the disk of the machine** are of all: one agent can leave the others without them.
- **The program that opens it, in Linux.** Firecracker runs as the user that runs guri, with no environment and only the files of the machine open. Its `jailer`, which would close it more, needs root, so guri does not use it.
- **The connections of the machine in Linux** are 900 to the internet for all, and one agent can take them all. Each one ends whole: Firecracker does not say that only one side ended, so a server that waits for that to answer waits for ever.
- **What a plugin gives to the commands.** A token of `bash/env`, like the one of GitHub that lasts an hour, is for the commands, so an agent can read it.

`guri join` makes the same machine in the computer of a person, for a gateway in another computer. In Linux it leaves a service of systemd that keeps it open.

`bun test tests/real/machine.test.js` makes the machine and tries to get out of it, with secrets that it makes up.
