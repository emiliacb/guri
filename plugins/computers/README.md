# Computers of people

Each person can add a Mac in Computers, in the settings. It gives a code, and on that Mac, with guri:

```sh
guri join https://guri.example.com
```

- The commands of the agents of that person run there, and if they are the owner of guri, the ones of everybody who is not a guest. Nobody else can add one for the others: who has a computer could read what runs in it, and the owner has the gateway already.
- With Auto, a new conversation goes to the computer of the gateway if it can be used. In My computer it goes to the one of its person, or to the one of the owner if that is away, and then goes on where its files are.
- Each agent has a place of its own for each channel and person, in a Linux machine that keeps the Mac apart. The rest of the turn stays in the gateway.
- It opens the connections, so nothing has to be open in it. It is there while the program is open.
- The window does the same without a code, with Use this computer in the same settings, while it is open.
- Disconnect it in the same place. The files of the agents stay in it.

While it is off nothing runs in them. `guri join` keeps trying, and they come back when it is on again, without another code.
