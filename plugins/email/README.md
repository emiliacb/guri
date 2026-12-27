# email

Talk with the bots by email. guri has an address, you write to it from yours, and the answer comes in the same thread. It works with any provider that has IMAP and SMTP with a password, and nobody has to reach the gateway from outside.

## Turning it on

1. Create a mailbox only for guri, like `guri.of.ana@example.com`. Whoever can enter it can read what you talk, and what is in `folder` is all that guri looks at.
2. In its settings create a password for apps. In Gmail that needs the verification in two steps.
3. Send it an email from your address, open it there and look at its source ("Show original" in Gmail). The first `Authentication-Results:` from the top starts with the name of the server that checked it, like `mx.google.com`: that is `authserv`. It has to say `dmarc=pass`, or `dkim=pass` with your domain. If it does not, guri cannot know that you are you, and ignores you.
4. Add this to `config.json`, and open the gateway again. It asks for the password, or reads it from `EMAIL_PASSWORD`, which is the way on a server without a keychain:

```json
"plugins": { "email": { "address": "guri.of.ana@example.com", "imap": "imap.example.com", "smtp": "smtp.example.com", "authserv": "mx.example.com" } }
```

5. On a screen of guri, in Accounts of the settings, ask for a code to write by email, and choose the channel where you want to talk. Send the code to the address of guri, from yours. The answer says that you are linked.

It can also have `user`, if you do not log in with the address, `folder` ("INBOX"), `seconds` between one look and the next (20), `imap_port` (993), `smtp_port` (465), more than one `authserv` in a list, and `ca`, a file with the authority that signs the certificate of your own server.

Without `email` in the `plugins` of `config.json` the plugin does nothing and asks for nothing.

## Writing to it

- The subject of a new email goes with its text. In an answer, or in one that you forward, it does not.
- What an email quotes or forwards is left out, and the bot knows it. To give it the text of somebody else, paste it.
- `@name` or `#channel` alone in an email changes where you write, one that starts with `/` is a command, and `/unlink` ends the link. Take out the signature of your program, if it is not after a line with `-- `.
- The images arrive if the gateway is on a Mac: on another system the bot only knows that there was one. The other attachments do not, and of an email only the first 10 MB are read.

## Who can write to the bots

Whoever can write to a bot can run commands as the user of the gateway, and anybody can write any From. So an email only counts if:

- the first `Authentication-Results` has the name in `authserv`, and says that the email passed DMARC, or that its domain has no DMARC and it has a valid signature of the same domain. An answer in a thread needs the same,
- its address is linked. Everybody else gets no answer at all,
- it says in To or Cc the address of guri, its date is the one when it arrived, give or take two days, and its id is new. So a signed email of yours that somebody else has cannot be used again,
- no program sent it: automatic answers, lists and errors of delivery are ignored, so there are no loops.

What stays in the hands of others:

- That proof is of the domain. That nobody writes as somebody else of the same domain is up to its provider, and whoever enters your mailbox can write as you.
- A provider has to add its own `Authentication-Results` to all that arrives, and take out the ones that come with its name. If yours lets one through without adding its own, a false one could be the first. Choose one that you know that does it.
- What others wrote is found by how the usual programs quote it. If you forward an email with one that does it in another way, its text could reach the bot as if it was yours.

## What it does with the mailbox

It opens one folder to read it only, with `EXAMINE`, so nothing in it changes: not even what is marked as read. It starts with what arrives after you turn it on. `email.json`, in the folder of the data, has the number of the last email that it read, and guri saves the id of each one with its message, so after a restart it goes on where it was, without losing or repeating any.

If the server of SMTP goes away just before saying if it took an answer, guri does not send it again, because it could arrive twice. The answer is always on the screens of guri.

The connections are always with TLS, with the certificate checked, and from the first byte: a server that only has STARTTLS, in the port 587, does not work. One that only takes OAuth and no password, like the ones of Microsoft, does not work either.
