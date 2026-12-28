#!/bin/sh
# Tries plugins/own-bucket for real, in a Linux with docker, bun, curl, ss and pkill: sh tests/real/own-bucket.sh [folder for Garage]
# The site of Garage gives no checksum. While one is not written below, GARAGE_SHA256 has to say it: without it the script prints the one that came and runs nothing.
# It needs no account nor model. It downloads Garage, and the image node:24 if it is not there, and deletes only the containers that it makes.
set -eu
VERSION=v2.6.0
[ "$(uname -s)" = Linux ] || { echo "this is for a Linux"; exit 1; }
for program in docker bun curl sha256sum ss pkill; do command -v "$program" > /dev/null || { echo "$program is missing"; exit 1; }; done
case "$(uname -m)" in
  x86_64) target=x86_64-unknown-linux-musl sum= ;;
  aarch64 | arm64) target=aarch64-unknown-linux-musl sum= ;;
  *) echo "there is no Garage here for $(uname -m)"; exit 1 ;;
esac
folder=${1:-$(mktemp -d)}
mkdir -p "$folder"
folder=$(cd "$folder" && pwd)
sum=${GARAGE_SHA256:-$sum}
if [ ! -e "$folder/garage" ]; then
  curl --fail --location --proto '=https' --output "$folder/garage.part" "https://garagehq.deuxfleurs.fr/_releases/$VERSION/$target/garage"
  mv "$folder/garage.part" "$folder/garage"
fi
echo "Garage $VERSION for $target:"
sha256sum "$folder/garage"
[ -n "$sum" ] || { echo "nothing says which checksum it has to have, so it does not run. If this one is right, say it in GARAGE_SHA256"; exit 1; }
echo "$sum  $folder/garage" | sha256sum -c -
chmod 755 "$folder/garage"
"$folder/garage" --version
cd "$(dirname "$0")/../.."
export GARAGE="$folder/garage" DOCKER=docker
exec bun test ./tests/real/own-bucket.js
