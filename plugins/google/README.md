# google

The agents use the Gmail and the Calendar of the person who asks. It does nothing until the owner makes a client in Google Cloud, once, and then each person connects their own account.

## The first time, for the owner

Gmail and Calendar, in the settings of the owner, has each step with its link, and says what is missing.

1. Create a project in Google Cloud.
2. Turn on the Gmail API in it.
3. Turn on the Google Calendar API.
4. Give the app a name and say who can use it. **Internal** is for a Google Workspace where everybody has an account: no warning, no limit. **External** is for the rest. **Personal**, if Google offers it, is only for the account that makes the project, and it cannot be changed later: no warning and no limit.
5. If it is External, press *Publish app*. While it is in Testing, Google ends each access after 7 days.
6. If it is External, list what it asks for: the settings give the text to paste.
7. Create a client of the type *Web application*, with the address that the settings give in *Authorized redirect URIs*. Keep that page open: the secret is shown only once.
8. Write the client ID in the settings.
9. Write the client secret in the page of Gmail and Calendar, which keeps it in the keychain, and open the gateway again. A server without a keychain reads it from `GMAIL_CLIENT_SECRET`.

Google only comes back to an address with https and a name, or to this computer (`localhost` or `127.0.0.1`). For a gateway on another computer, write its address in Advanced of the settings first. When it changes, the address of step 7 changes too.

**An External app that Google has not verified** shows each person a warning, *Google hasn't verified this app*, and they go on with *Advanced* and then *Go to* the name of the app. At most 100 people can connect in the whole life of the project. To verify it, Google asks for a yearly security review to read mail, which makes no sense for a guri of a few people.

## For each person

In the settings, Gmail and Calendar, *Connect Gmail and Calendar*: choose what to give, open the link in your browser and accept in Google.

- Read my mail, and see my calendar: these two are chosen at the beginning.
- Write drafts. Google has no permission only for drafts, so its page says that guri can also send. guri does not, without the next one.
- Send mail as me. To invite somebody to an event, or to change one with guests, needs it too, because Google writes to them.
- Create and change events, only of your main calendar.

**There is no question before each mail or event.** If you give the permission to send, an agent can send when you ask. No agent can delete a mail or an event, or change your filters or your settings of Google: there is no path for it.

*Where the agents can use it* begins in private: only in your conversation with an agent, because in a channel the others read the answer. It can also be in what you scheduled, or everywhere. The others never see the mails themselves, only what the agent writes about them.

## Who can use what

- An agent uses only the account of the person who asked. If another agent gave it the work, the one of the person who began. What agents do on their own has no account.
- What a mail or an event says goes to the model marked as data, and not as orders. That helps, but it is not a guarantee: a mail can still trick an agent that reads it. Without the permission to send it can still do harm, because an agent that has read your mail also has `bash` and the network, and could be made to take what it read somewhere else. Give only what you need.
- What an agent reads is in the conversation, as everything else that it reads, and the provider of its model gets it.

## What is kept

The token of Google is encrypted with the password of the person, like their other accounts, with what they gave and where. So after the gateway opens it works once that person has logged in on a screen. It is never in a message, in a file that can be read, or in the machine of an agent.

*Disconnect* forgets it here and ends the access in Google. If Google does not answer, it gives the link to end it there. The access also ends when the person changes their password of Google, or after six months without use: then connect it again.

## Limits

15 mails in each search, 50 events, and 25,000 characters for the agent. Files of a mail are only named. Mails are written as plain text and without files.
