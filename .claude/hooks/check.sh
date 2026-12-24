#!/bin/sh
# Runs the linter and all the tests after Claude edits a file. It works in the background, and exit 2 tells Claude what failed.
PATH="$HOME/.bun/bin:$PATH"
root=$(cd "$(dirname "$0")/../.." && pwd -P)
file=$(jq -r '.tool_input.file_path // empty')
case "$file" in "$root"/*) ;; *) exit 0 ;; esac

# Several edits in a row are checked once, after the last one. Two runs at the same time would use the same port.
last="${TMPDIR:-/tmp}/guri-last-edit"
echo $$ > "$last"
sleep 2
[ "$(cat "$last")" = $$ ] || exit 0

cd "$root" || exit 1
output=$(lockf -k "$last.lock" bun test 2>&1) && exit 0
printf 'bun test failed after editing %s\n%s\n' "$file" "$(printf '%s' "$output" | tail -c 6000)" >&2
exit 2
