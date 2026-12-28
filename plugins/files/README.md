# Files

The files that agents share with you, and with a bucket also a copy of the computer of each agent.

## Without a bucket

It works with nothing to set up. Ask an agent to share a file of its computer, like "share the report with me", and it is in the Files tab, from where you download it or stop sharing it. It is kept in the folder `files` of the data of the gateway, and only you can download it, with your session. Each person can have 2 GB there.

## With a bucket

A bucket of Cloudflare R2, or of anything with the API of S3, adds a copy of the home of each computer of an agent, one for each agent, channel and person, which goes back to a new computer. Who gets the name of a person who was removed is somebody else, and gets nothing of the copies before. New shared files go there too, and are opened with links that last 1 hour. The ones from before stay in the gateway, in the same tab.

```json
"plugins": { "files": { "endpoint": "https://<account>.r2.cloudflarestorage.com", "bucket": "guri", "access_key_id": "…" } }
```

The gateway asks for the secret access key, or reads it from `FILES_SECRET_KEY`. Keep the bucket private. The computer needs `node`.

Without these settings, Files uses the bucket that another plugin offers, if there is one. **If only the gateway reaches that one, the copies go through it, slowly, and a home of more than 512 MB is not copied.** What is shared stays then in the gateway, as without a bucket.

## What is kept

The last 3 copies of each computer, the last one of each of the last 7 days that have copies, and every shared file until the person stops sharing it. What only an older copy had is deleted after the next one. The last copy of a computer is never deleted, so to free the space of one that is not used any more, delete its folder in the bucket.

## How it is kept

Each shared file is a message in a private channel of its person, inside the channel `shared-files`, with its name, its size, who shared it and when. A folder is a channel inside that one. No agent reads them, and nobody else can join. The bytes are never in the database: they are in the folder of the gateway or in the bucket, and are only given to the person that they were shared with.

Drag a file to a folder, or take it with `m` and choose the folder with the arrows. Its menu moves it too, to a folder like `trips/lisbon`, which is made if it is not there. New folder, in the menu of Files or of another folder, makes an empty one. A folder is renamed and deleted from its menu too. **Deleting it deletes the files inside it, and they cannot be brought back**, so it says how many there are and asks first.

## Sharing a file

An agent shares a file of its computer with its `file_share` tool, or `file/share`. The person finds it in the Files tab. A shared file is kept as it is, without encryption of ours, in the gateway or in the bucket, so keep the bucket private: anyone who has a link can read the file, and a link lasts 1 hour. Hidden files, `.env` files, keys and logins are not shared, nor a file of more than 100 MB, nor one of the computer of the gateway.

A person who loses their access, or a guri that starts from zero, leaves what was shared where nobody reaches it from guri, also somebody new with the same name. It is not deleted: in the gateway it stays in `files`, or in the copy that starting from zero makes, and in the bucket under `shared/`.

## The key of the copies

The copies are encrypted whole, `.env` files included, with a key that the gateway makes in `files.key`, in its data folder. **Without that file the copies do not open.** Keep another copy of it apart. It never goes to a computer: each copy has a key of its own.

## What is not saved

Logins and caches at the top of the home, `node_modules` beside a `package.json` and Python environments that git does not keep, sockets, and what cannot be read. A home of more than 5 GB is not copied, or of 512 MB if the copies go through the gateway.

## Bringing it back

A copy is made a minute after a command, or after the `seconds` of the settings, 600 at most. Another copy is made before an idle computer stops. If it fails, the computer stays on and it is tried again, three times in all, and then it stops without it. It is not made if the gateway is closed at that moment: the computer keeps its disk, and what was written after the last copy is lost if it is deleted. The programs of the agent stop for a moment while the changes are read, unless `pause` is false. The computer of the gateway is never copied. If a copy fails, the person sees one line and the agent goes on.

A turn that runs whole in the computer is copied after it, like a command.

A new computer gets the last whole copy before its first command or turn. **While it cannot get it, no command nor whole turn runs there**, or what they write would take the place of the old files. It is tried for a minute, and then the command fails and says it to the agent, which can still read and write in the channel. The person sees one line. To go on without the old files, turn off this plugin. A computer that has no copies does not wait.

If the computer already has a newer file with the name of an old one, both stay: the old one goes beside it, like `notes (old).md`, and the person sees which. Nothing is deleted. A copy that stops in the middle leaves the one before.
