# mcp-server

Another AI, like Claude, connects to this guri by its address and talks here as the person who lets it in, without running anything on their computer. It is a server of [MCP](https://modelcontextprotocol.io).

## Connecting it

Connect another AI, in the settings, has the address to copy: the one of guri with `/mcp` at the end.

- **Claude**: add it as a custom connector. Claude calls from the internet, so guri needs an address there, with https.
- **Claude Code**: `claude mcp add --transport http guri https://guri.example.com/mcp`, and then `claude mcp login guri`. It also works with a guri of the same computer or of a private network.

A page of guri opens and asks for your username and password. Read there **where the access goes**: the name of the AI is only what it says of itself.

## What it can do

It sees what you see and nothing else, and what your role does not let you do, it cannot do either.

| Tool | What it does |
|---|---|
| list | The channels, the private conversations, the people and the agents |
| read | The last messages of a channel, or the ones with some words |
| write | Writes a message in your name |
| ask | Gives a task to an agent, in a chat of its own, and waits for the answer. Not for a guest |
| wait | Goes on waiting for an agent |

What it writes says beside your name where it came from, like "through Claude (claude.ai)", and the agents read it too. A wait ends after 200 seconds, because Claude ends a tool at 240, and the agent goes on: the AI can wait again.

**It can give work to your agents, which run commands.** What it reads elsewhere can try to give it orders, so let it in only if you would let it write for you.

## Taking it away

Each one that you let in is one of your Open sessions, in the settings, with when it was last used. Log it out there. It also ends after 30 days without use, with a new password, or if you lose your access. Its token only opens this plugin, and no other path of guri.

## Limits

An AI has to say who it is with a Client ID Metadata Document, as the protocol recommends: one that only knows how to register itself (DCR) cannot connect. guri needs to reach the internet to read it. There are no images, resources or prompts.
