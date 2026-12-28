#!/bin/sh
# Tries plugins/own-bucket for real, in a Linux with docker, bun, curl, ss and pkill: sh tests/real/own-bucket.sh [folder for Garage]
# It needs no account nor model. It downloads Garage, and the image node:24 if it is not there, and deletes only the containers that it makes.
set -eu
VERSION=v2.6.0
[ "$(uname -s)" = Linux ] || { echo "this is for a Linux"; exit 1; }
for program in docker bun curl sha256sum ss pkill; do command -v "$program" > /dev/null || { echo "$program is missing"; exit 1; }; done
case "$(uname -m)" in
  x86_64) target=x86_64-unknown-linux-musl ;;
  aarch64 | arm64) target=aarch64-unknown-linux-musl ;;
  *) echo "there is no Garage here for $(uname -m)"; exit 1 ;;
esac
folder=${1:-$(mktemp -d)}
mkdir -p "$folder"
folder=$(cd "$folder" && pwd)
if [ ! -x "$folder/garage" ]; then
  curl --fail --location --proto '=https' --output "$folder/garage.part" "https://garagehq.deuxfleurs.fr/_releases/$VERSION/$target/garage"
  chmod 755 "$folder/garage.part"
  mv "$folder/garage.part" "$folder/garage"
fi
echo "Garage $VERSION for $target, whose site gives no checksum to compare. This one is:"
sha256sum "$folder/garage"
"$folder/garage" --version
cd "$(dirname "$0")/../.."
export GARAGE="$folder/garage" DOCKER=docker
exec bun test ./tests/real/own-bucket.js
