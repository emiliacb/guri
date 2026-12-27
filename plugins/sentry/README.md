# sentry

The open errors of your programs, inside guri, and an agent that solves one when you ask it. The link Errors shows how many times each one happened, when, and in which project. A click opens one: where it failed the last time, and what you can do with it.

- **Ask an agent** opens a channel with the goal to solve that error, and takes you there. Each agent that you have is one row.
- **Resolve it**, **open it again** and **assign it** change it in Sentry, for everybody there.

In Accounts of your settings, after your key, you can choose a channel. Then each new error is said there in your name, up to five in one message, and never the ones that were there before. Who is in that channel reads the number and the project of each one, not its title, which strangers write.

No agent wakes up with an error, also not with what is said in that channel: it works on one only when you ask it.

## To use it

1. The owner turns on Sentry in the settings, in Plugins, and opens the gateway again.
2. In Sentry, in the settings of your own account, create a personal token with `org:read`, `event:read`, `event:write` and `member:read`. Without `event:write` you cannot resolve or assign, and without `member:read` you cannot choose who to assign it to. An organization token does not work: it is only for releases.
3. Paste it in Accounts, in the settings of guri. If it is for more than one organization, write which one.

Each person gives their own key, and sees what that key can see. For a Sentry that is not in sentry.io, the owner writes its address in `config.json`: `"plugins": { "sentry": { "url": "https://sentry.example.com" } }`.

guri asks Sentry, and Sentry never has to reach guri. It is asked once a minute, and only if somebody has Errors open or chose a channel. After the gateway opens again, the new errors of a person are said when they have a screen of guri open, because their key is locked until then. Up to where they were said is in `sentry.json`, in the folder of the data, without the key.

## What an agent gets

Only of an error that you ask it for in private, never in a channel where others read:

- its id, title, project, status, place, how many times and to how many people it happened, and when
- the exceptions of the last event, with the lines of code around each frame of your program
- its release, environment, runtime, system and browser

It never gets who the person was, their request, cookies, the variables, what they did before, or who has the error assigned. From the rest guri takes out what looks like a key, a password, an email, an address, a card or a phone number, and what comes after the `?` of an address. **It cannot find everything**: a name written in the message of an error stays. What an agent reads goes to the provider of its model.

Anybody who can make your program fail can write in an error. So the agent gets it marked as data and not as orders, the goal never has its text, and no agent can change anything in Sentry. That helps, but it is not a guarantee: an agent that was tricked still has `bash`.

## The key

It is encrypted with your password, like your other accounts. It goes only to your Sentry and its regions, and never to an agent, a message, a file that can be read or an error.

## Limits

100 errors in each page. If Sentry says that there were too many requests, guri does not ask again until the time that it gives, and shows what it had.
