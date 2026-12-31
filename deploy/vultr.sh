#!/bin/sh
# guri on a new server of Vultr: paste all of this as its startup script. README.md, in this folder, says the rest.
# The variables of guri: a key of https://platform.claude.com/settings/keys, and the hours of the routines, like Europe/Madrid.
variables='
ANTHROPIC_API_KEY=
TZ=
'

set -e
umask 077 # this file and the ones that it writes have the key
cmp -s "$0" /usr/local/sbin/guri-update || install -m 700 "$0" /usr/local/sbin/guri-update
export DEBIAN_FRONTEND=noninteractive
apt-get -o DPkg::Lock::Timeout=600 update
apt-get -o DPkg::Lock::Timeout=600 install -y docker.io docker-buildx git

ip=$(ip -4 route get 1.1.1.1 | sed -n 's/.* src \([^ ]*\).*/\1/p')
docker build --pull -t guri -f deploy/Dockerfile https://github.com/emiliacb/guri.git#main
docker pull caddy:2

mkdir -p /etc/guri
echo "$variables" > /etc/guri/env
# Let's Encrypt gives an address without a name only certificates of six days, and a browser does not say which address it opens.
cat > /etc/guri/Caddyfile <<END
{
	default_sni $ip
	cert_issuer acme {
		profile shortlived
	}
}
https://$ip {
	reverse_proxy guri:4821
}
END
# The link that makes somebody the owner, which works for a day, for who logs in as root.
echo "docker logs --since 24h guri 2>&1 | grep '#invite=' | tail -1" > /etc/profile.d/guri.sh
chmod 644 /etc/profile.d/guri.sh

docker network inspect guri > /dev/null 2>&1 || docker network create guri
docker rm -f guri caddy
# Only Caddy reaches guri, so what it says about who asks is true.
docker run -d --name guri --network guri --restart always -v guri:/data --env-file /etc/guri/env -e GURI_PROXIED=1 -e GURI_URL="https://$ip" guri
docker run -d --name caddy --network guri --restart always -p 80:80 -p 443:443 -v caddy:/data -v /etc/guri:/etc/caddy:ro caddy:2
docker image prune -f
