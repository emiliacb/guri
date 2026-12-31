# mcp

The bots use the tools of [MCP](https://modelcontextprotocol.io) servers, by their address on the network. It does nothing until somebody adds one.

## Using it

Ask a bot in plain words:

- "Add this MCP server: https://example.com/mcp". If it asks you to log in, the bot gives you a link for your browser. Before anything is given, a page asks if this guri is yours.
- "Add https://example.com/mcp, it needs a key in Authorization". Then write the key in the settings, in Tools from other services. **Never write a key in a message**: it would stay in the conversation, and the provider of the bot would get it.
- "What can you do with it?", "Which MCP servers do I have?", "Remove that one".

There you also change a key, forget it, or end a login.

## Who can do what

- A server is only of the person who added it. The bots use it for what that person asks, also in a routine or in a chat that another bot opens. To add or remove one, the person has to ask that bot. Who gets the name of a person who was removed is somebody else, and has none of their servers.
- **A server that is a program cannot run on the computer of the gateway**, only one with a url. One of `mcp.json` that was a program is not opened, and the settings say it.
- An address of this computer or of its network is only for the owner, with a request to `POST /mcp/servers`. No bot adds one, and who is not the owner anymore cannot use it.
- Anybody else can add addresses on the internet, with https.
- A bot does not ask before it uses a tool. If a server can delete or send things, give it a key that cannot.
- What a tool answers is written by others. The bot is told that it is data and not orders, which helps but is not a guarantee.

## Keys and logins

They are kept encrypted with the password of the person, like their accounts, so after the gateway opens they work once that person has logged in on a screen. `mcp.json`, in the folder of the data, has the servers without any secret: guri refuses the ones that it recognizes in an address, but it cannot recognize them all, like one in the middle of an address. If a server repeats its key, guri takes it out before the bot reads it.

The login needs a gateway with an address. If your browser is on another computer, the owner writes the address that it reaches in Advanced of the settings.

## Limits

60 seconds to open and 120 for a tool (with `seconds`, when it is added, that is for both, and never more than 60 to open), 10 MB for a message and 25,000 characters for the bot. A server closes after ten minutes without use, and when the gateway ends. One that dies opens again the next time, but what was asked is not repeated: it may have been done.

Images, resources, prompts, and servers of the old HTTP with SSE are not supported. Neither is a server with two keys, or a login where guri has to be registered by hand.
