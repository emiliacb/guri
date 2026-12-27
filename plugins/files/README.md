# Files

A copy of the home of each computer of an agent, one for each agent, channel and person, in a bucket of Cloudflare R2 or of anything with the API of S3.

```json
"plugins": { "files": { "endpoint": "https://<account>.r2.cloudflarestorage.com", "bucket": "guri", "access_key_id": "…" } }
```

The gateway asks for the secret access key, or reads it from `FILES_SECRET_KEY`. Keep the bucket private. The computer needs `node`.

## The key of the copies

The copies are encrypted whole, `.env` files included, with a key that the gateway makes in `files.key`, in its data folder. **Without that file the copies do not open.** Keep another copy of it apart. It never goes to a computer: each copy has a key of its own.

## What is not saved

Logins and caches at the top of the home, `node_modules` beside a `package.json` and Python environments that git does not keep, sockets, and what cannot be read. A home of more than 5 GB is not copied.

## Bringing it back

A new computer gets the last whole copy. What is newer in the computer stays, and nothing is deleted. A copy that stops in the middle leaves the one before.
