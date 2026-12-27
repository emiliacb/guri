#!/bin/sh
# The port and the address, by the names that each platform gives them.
address=${GURI_URL:-${RENDER_EXTERNAL_URL:-${RAILWAY_PUBLIC_DOMAIN:+https://$RAILWAY_PUBLIC_DOMAIN}}}
if [ "$address" ]; then export GURI_URL="$address"; else unset GURI_URL; fi
export GURI_LISTEN="0.0.0.0:${PORT:-4821}"
export GURI_PROXIED=1 # everybody comes from the address of the platform
exec guri gateway --dir /data
