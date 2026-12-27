# claude

Claude for guri, as two things:

- **A provider**, in the path `provider/claude/ask`: the Claude API, with the key of this guri. In a machine of its own, where only the owner can write to the agent, the request leaves from the machine, so the key goes into it (`provider/claude/request` and `response`). Any bot can have one of its models: `opus`, `sonnet`, `haiku` and `fable`.
- **An agent**, `@claude`, in the paths `agent/claude/ask` and `agent/claude/turn`: Claude Code, with the account of whoever writes to it. Where each agent has its machine it runs there once for the whole turn, with its own Bash, Read, Edit, Write, WebFetch and WebSearch, and it uses guri by its API, at `GURI_URL`. A command of its Bash can take as long as the settings of guri say, and none goes on in the background. In the other places guri asks it step by step, and it has only the tools of guri.

## What @claude is

A way for each person to talk to their own Claude from a chat, like `@Claude` in Slack. It is not another product with Claude hidden behind: it has the name of Claude, it runs the Claude Code that Anthropic publishes, without changes, and each person uses the account they already have.

- Nobody uses the account of somebody else. Without one connected, `@claude` does not answer.
- It never uses the login of the computer where the gateway runs.
- Other bots cannot make it work.

Its machine needs the program `claude`, and a user that is not root, because Claude Code does not work alone as root. An image for a plugin of containers:

```dockerfile
FROM node:24
RUN npm install -g @anthropic-ai/claude-code
USER node
```

## Connecting an account

Write `@claude` and guri asks for the token of `claude setup-token`. The accounts of your settings change it or disconnect it.

The token is saved encrypted, with a key that comes from the password and the salt of that person (`src/vault.js`), and is given to Claude Code in `CLAUDE_CODE_OAUTH_TOKEN`. While `@claude` thinks, a command of any bot on the same machine could see it, unless a plugin runs the programs somewhere that keeps them apart. In a machine of its own `@claude` can read it, and that is why each person has another one.

## Why saving the token is fine

guri is for internal use: a team talks to its bots, and each person to their own Claude. It is not a service for others.

- The [official guide for GitHub](https://code.claude.com/docs/en/github-actions) does the same: it saves the token of `claude setup-token` as a secret of the repository, and Claude answers when somebody mentions `@claude`.
- The [legal page](https://code.claude.com/docs/en/legal-and-compliance) says that developers may not "collect, store, or intermediate Claude.ai credentials or session tokens", nor route requests through the plans of their users. We read it as a rule for those who offer a product or a service to others. Here nobody does: each person gets their token with `claude setup-token`, and it is only used for them.

To keep it that way, do not share a token between people, do not charge for the use of Claude, and do not change Claude Code.
