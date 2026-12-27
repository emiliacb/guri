#!/bin/sh
# Writes the data as a .tar.gz while guri runs. The database alone would miss what is still in its -wal, so SQLite copies it.
set -e
copy=$(mktemp -d)
trap 'rm -rf "$copy"' EXIT
sqlite3 /data/chat.db "VACUUM INTO '$copy/chat.db'"
tar -cz -C /data --exclude='./chat.db*' --exclude='./lock.db*' --exclude=./guri.sock --exclude=./included . -C "$copy" chat.db
