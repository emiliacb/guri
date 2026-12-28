# github

Each agent is a GitHub App of its own. `git` and `gh` work in its commands without anybody pasting a token, and its commits, issues and pull requests have its name, like `guri-emilia[bot]`. It does nothing until the owner connects an agent.

## Connecting an agent

Open the settings, in Agents, choose the agent and then Connect to GitHub. If the repositories are of an organization, write its name: an app only works in the account that it was made in.

1. You get a link, and it is copied. Open it in your browser, where you are logged in to GitHub, and press Continue to GitHub.
2. GitHub shows the app already filled in. Change its name if somebody has it, and accept.
3. Choose the repositories. Only select repositories is better than all of them.

Then ask the agent in your own words: "open a pull request in website that fixes the typo". To choose other repositories later, open the address that is in the settings of the agent.

GitHub never has to reach the gateway, only your browser does, so it works on your own computer with nothing open to the internet. The gateway needs an address for that browser: `server.listen` in `config.json`, and `server.url` if you open guri from another computer. The settings say it when it is missing.

`git` 2.31 or later, and `gh`, have to be where the commands of the agent run.

## Who can make an agent use it

An agent in a channel does what anybody there asks. So **it only uses GitHub when the owner asks**, also with a routine of theirs. In the settings of each agent the owner can let other people do it too, one by one. Who gets the name of a person who was removed is somebody else, and has to be let again. While the commands run on the computer of the gateway only the owner can make an agent run them, so that is for when a plugin gives each one another machine. When a bot asks another one for something, what counts is the person who began it.

It does not protect from what an agent reads: a text that somebody else wrote, in an issue or in the channel, can try to give it orders while it works for you. Give it only the repositories where that is acceptable, and protect their main branch in GitHub.

## What it can do there

Write code, issues and pull requests, and read the metadata. Nothing else: GitHub refuses a push that changes `.github/workflows`, and the agent cannot see the checks or change the settings of a repository.

## Where the key and the tokens are

- **The key of the app** is encrypted with the password of the owner, like the accounts, and only the program of the plugins gets it. After the gateway opens it can be used once the owner has logged in on a screen. If the owner gets a new password with an invitation, it is lost: disconnect the agent and connect it again.
- **A token** lasts an hour. The agent says which repositories it needs, and the token is only for those, in that channel and for that person. It is in the environment of each command, `GH_TOKEN`, and git takes it from there. Neither writes it in the disk. If a command prints it, it is taken out before it gets to the messages, but a command that wants to hide it or save it in a file can: that is why it ends soon.
- **Another agent** gets its own token or none, never this one. But where the agents share a computer they are all the same user, and a program of one could read the environment of a command of another while it runs. A plugin that gives each one another machine avoids it, and then the token goes through the service that has those machines.
- **The login of the computer** is not used by git or `gh` in the commands of a connected agent: not its keychain, its ssh keys, its signature or its `gh auth login`. Without a token they fail and say why. It is so that it does not happen by accident: where the commands run on the computer of the gateway they run as you, so one that wants to can still look for it. An agent that is not connected goes on using what the computer has.
- `github.json`, in the folder of the data, has the names of the apps and who can use them, without any secret.

A command starts with a token that lasts ten minutes at least. One that takes longer can lose it in the middle.

## Taking it back

Letting somebody no longer use it, or disconnecting the agent, ends the tokens at once. An agent that you disconnect goes back to the login of the computer, and all of them do if you turn the plugin off: what they do in GitHub has your name then, and they can reach everything that you can.

GitHub does not let guri delete the app: do it there, in Settings, Developer settings, GitHub Apps. If you think that the key was copied, delete the app first.

GitHub Enterprise Server is not supported.
