# Files

A copy of the home of each computer of an agent, one for each agent, channel and person, in a bucket of Cloudflare R2 or of anything with the API of S3.

```json
"plugins": { "files": { "endpoint": "https://<account>.r2.cloudflarestorage.com", "bucket": "guri", "access_key_id": "…" } }
```

The gateway asks for the secret access key, or reads it from `FILES_SECRET_KEY`. Keep the bucket private. The computer needs `node`.

## What is kept

The last 3 copies of each computer, the last one of each of the last 7 days that have copies, and every shared file until the person stops sharing it. What only an older copy had is deleted after the next one. The last copy of a computer is never deleted, so to free the space of one that is not used any more, delete its folder in the bucket.

## Sharing a file

An agent shares a file of its computer with its `file_share` tool, or `file/share`. The person finds it in the Files tab, with a link and a way to stop sharing it. A shared file is kept as it is, without encryption of ours, so keep the bucket private: anyone who has a link can read the file, and a link lasts 1 hour. Hidden files, `.env` files, keys and logins are not shared, nor a file of more than 100 MB, nor one of the computer of the gateway.

## The key of the copies

The copies are encrypted whole, `.env` files included, with a key that the gateway makes in `files.key`, in its data folder. **Without that file the copies do not open.** Keep another copy of it apart. It never goes to a computer: each copy has a key of its own.

## What is not saved

Logins and caches at the top of the home, `node_modules` beside a `package.json` and Python environments that git does not keep, sockets, and what cannot be read. A home of more than 5 GB is not copied.

## Bringing it back

A copy is made a minute after a command, or after the `seconds` of the settings, 600 at most. Another copy is made before an idle computer stops. If it fails, the computer stays on and it is tried again, three times in all, and then it stops without it. It is not made if the gateway is closed at that moment: the computer keeps its disk, and what was written after the last copy is lost if it is deleted. The programs of the agent stop for a moment while the changes are read, unless `pause` is false. The computer of the gateway is never copied. If a copy or a return fails, the person sees one line and the agent goes on.

A turn that runs whole in the computer is copied after it, like a command.

A new computer gets the last whole copy before its first command or turn. What is newer in the computer stays, and nothing is deleted. A copy that stops in the middle leaves the one before.
