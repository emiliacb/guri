#!/bin/sh
# The port and the address, by the names that each platform gives them.
address=${GURI_URL:-${RENDER_EXTERNAL_URL:-${RAILWAY_PUBLIC_DOMAIN:+https://$RAILWAY_PUBLIC_DOMAIN}}}
if [ "$address" ]; then export GURI_URL="$address"; else unset GURI_URL; fi
export GURI_LISTEN="0.0.0.0:${PORT:-4821}"
# Everybody comes from the address of the platform, and each one says the one of the client in a header of its own. The last
# address of its X-Forwarded-For can be one of its proxies.
if [ ! "$GURI_PROXIED" ]; then
  if [ "$RENDER" ]; then export GURI_PROXIED=cf-connecting-ip
  elif [ "$RAILWAY_ENVIRONMENT_ID" ]; then export GURI_PROXIED=x-real-ip
  fi
fi
exec guri gateway --dir /data
