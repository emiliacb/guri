# Files

The files that agents share with you, and with a bucket also a copy of the computer of each agent.

## Without a bucket

It works with nothing to set up. Ask an agent to share a file of its computer, like "share the report with me", and it is in the conversation where you asked, and in the Files tab. It is kept in the folder `files` of the data of the gateway. What each person asked for can take 2 GB there.

## With a bucket

A bucket of Cloudflare R2, or of anything with the API of S3, adds a copy of the home of each computer of an agent, one for each agent, channel and person, which goes back to a new computer. Who gets the name of a person who was removed is somebody else, and gets nothing of the copies before. New shared files go there too, and are opened with links that last 1 hour. The ones from before stay in the gateway, in the same tab.

```json
"plugins": { "files": { "endpoint": "https://<account>.r2.cloudflarestorage.com", "bucket": "guri", "access_key_id": "…" } }
```

The gateway asks for the secret access key, or reads it from `FILES_SECRET_KEY`. Keep the bucket private. The computer needs `node`.

Without these settings, Files uses the bucket that another plugin offers, if there is one. **If only the gateway reaches that one, the copies go through it, slowly, and a home of more than 512 MB is not copied.** What is shared stays then in the gateway, as without a bucket.

## What is kept

The last 3 copies of each computer, the last one of each of the last 7 days that have copies, and every shared file until the person stops sharing it. What only an older copy had is deleted after the next one. The last copy of a computer is never deleted, so to free the space of one that is not used any more, delete its folder in the bucket.

## Who sees a shared file

Whoever can read the conversation where it was shared: all who can read a channel, or the two of a direct message. Who joins it sees what was shared there, as they see its messages, and who leaves it or is removed does not any more: the gateway looks at each download. In a chat between two agents, it is attached where the person asked. Only who asked for it can stop sharing it, and then a line says that it is not shared anymore.

In the Files tab each file says who shared it and where, and takes you to that conversation.

A folder is of each person: moving a file moves it only for you, and deleting a folder leaves its files in Files.

Drag a file to a folder, or take it with `m` and choose the folder with the arrows.

## Sharing a file

An agent shares a file of its computer with its `file_share` tool, or `file/share`. A shared file is kept as it is, without encryption of ours, in the gateway or in the bucket, so keep the bucket private: anyone who has a link can read the file, and a link lasts 1 hour, also for who left the conversation after getting it. Hidden files, `.env` files, keys and logins are not shared, nor a file of more than 100 MB, nor one of the computer of the gateway.

A guri that starts from zero leaves what was shared where nobody reaches it from guri. It is not deleted: in the gateway it stays in `files`, or in the copy that starting from zero makes, and in the bucket under `shared/`.

## The key of the copies

The copies are encrypted whole, `.env` files included, with a key that the gateway makes in `files.key`, in its data folder. **Without that file the copies do not open.** Keep another copy of it apart. It never goes to a computer: each copy has a key of its own.

## What is not saved

Logins and caches of the home, like `.cache` and `.npm`, `node_modules` beside a `package.json` and Python environments that git does not keep, sockets, and what cannot be read. A home of more than 5 GB is not copied, or of 512 MB if the copies go through the gateway.

## Bringing it back

A copy is made a minute after a command, or before, with fewer `seconds` in the settings. If it fails in less than a minute it is tried again, three times in all, and then the person sees one line. A slower one is said at once, and tried again with the next command. Another copy is made before an idle computer stops. If it fails, the computer stays on and it is tried again, three times in all, and then it stops without it. It is not made if the gateway is closed at that moment: what was written after the last copy is lost if the computer loses its disk before its next command. The programs of the agent stop for a moment while the changes are read, unless `pause` is false. The computer of the gateway is never copied. The agent goes on if a copy fails, and is not told that its files are safe until one is made, or until the gateway opens again.

A turn that runs whole in the computer is copied after it, like a command.

A new computer gets the last whole copy before its first command or turn. **While it cannot get it, no command nor whole turn runs there**, or what they write would take the place of the old files. It is tried for a minute, and then the command fails and says it to the agent, which can still read and write in the channel. The person sees one line. To go on without the old files, turn off this plugin. A computer that has no copies does not wait.

If the computer already has a newer file with the name of an old one, both stay: the old one goes beside it, like `notes (old).md`, and the person sees which. Nothing is deleted. A copy that stops in the middle leaves the one before.

## A free computer that sleeps

Some computers lose their disk each time that they sleep or start again. With a bucket the agent gets its files back by itself, with its next command. You set it up once:

1. In Cloudflare, R2, make a bucket, like `guri`, and leave it private. The first [10 GB](https://developers.cloudflare.com/r2/pricing/) are free. Any other bucket with the API of S3 does too.
2. In R2, Manage API tokens, make one with *Object Read & Write*, only for that bucket. It gives an access key ID, a secret access key and the address of the bucket.
3. In Settings, Plugins, Files, write the four, and open the gateway again.

The agent knows it, and that it has to install `node_modules` and Python environments again.

**It takes a while in a small one.** With a tenth of a processor and 512 MB, 60 MB took 24 seconds to copy, and 17 to come back for each of two agents at once. A copy with little new takes 2 or 3. Each copy has 10 minutes, where about 2 GB fit.

**It uses traffic.** Only the files that changed are sent, but whole: a big one that changes with each command goes each time. Render gives [5 GB](https://render.com/docs/outbound-bandwidth) a month to a free workspace, and stops its services when they end. What comes back does not count.

What a program in the background writes is copied after the next command, if the computer did not sleep before.
