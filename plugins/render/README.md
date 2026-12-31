# Render

A free web service of [Render](https://render.com) for each person, where their agents run their commands, apart from guri. guri makes it, wakes it when there is a command to run and lets it sleep after.

**It was not tested on a real account of Render**, only on a Linux with the same program. The first command says if the agents can be kept apart there: if not, nothing runs, and the page of Render in the settings says why.

## Before you turn it on

- **It is for your own use.** The [terms of Render](https://render.com/acceptable-use) do not let you give the service to others, or misuse it to avoid paying. A service for each person of a team can be read as that.
- **Use a workspace only for this.** Its 750 free hours a month are for all its free services, and when they end Render stops all of them until the next month. A lot of traffic can stop them too, and with a card you pay what goes over the plan. An agent can also reach the private network of the workspace.

## Turning it on

In Settings, Plugins, open the page of Render, write the [API key](https://dashboard.render.com/u/settings#api-keys), turn it on, and open the gateway again. A server without a keychain reads the key from `RENDER_API_KEY`. If the key reaches more than one workspace, that page asks which one to use.

Then choose Render next to where you write, or in Advanced for everybody.

## What it is like

- It is slow: a tenth of a processor and 512 MB for all the agents of a person. The first time takes some minutes, and to wake it one or more.
- **It loses all its files when it sleeps**, after 15 minutes without commands, and each time that Render restarts it, unless a plugin copies the computers of the agents to a bucket. The agents know it.
- Only the commands run there. The agents think where guri is, and an agent that is a program with its own account, like Claude Code, does not work there.
- While a command runs guri asks it for something every 5 minutes, so it does not sleep. With nothing to run it asks for nothing.

## Who can read what

- Two people never share a service. The one of who loses their access is deleted.
- In a service each agent has, in each channel, a user and a home of its own, closed with [nono](https://github.com/nolabs-ai/nono). They share the network, the memory and the kernel: one can reach a server that another opens in `localhost`, see the names of its files in `/tmp`, and leave it without memory.
- **An agent sees with `ps` the arguments of the programs of the others of that person**, also from a private channel to a shared one. It does not see the text of their commands or their environment. A secret goes in the environment or in a file, never in an argument.
- The address of a service is public, but only the gateway can run something there. The service has the hash of its token, not the token. Who learns the address, which says nothing of you, can only wake it.
- The API key of Render and the ones of the models never go there. A secret that a plugin gives to the commands does, like the token of GitHub that lasts an hour, and Render can read it.

`render.json`, in the folder of the data, has the address and the token of each service. Starting from zero deletes the services, and says which ones stayed. Turning the plugin off does not: they sleep, and you delete them in the dashboard of Render.
