#!/bin/sh
# Opens and closes the place of an agent. Its user and its home are made once, and its network each time. `open` says its cgroup, a process of it and its user.
set -eu
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
what=$1 id=$2
case $id in *[!0-9a-f]* | '') exit 1 ;; esac
home=/srv/homes/$id
user=a$id
unit=guri-agent@$id.service
install -d -m 700 /run/guri
exec 8> "/run/guri/$id.lock"
flock 8
if [ "$what" = close ]; then exec systemctl stop "$unit"; fi

if ! [ -d "$home" ]; then
  exec 9> /run/guri/lock
  flock 9
  last=$(stat -c %u /srv/homes/* | sort -n | tail -1)
  uid=$((last < 20000 ? 20000 : last + 1))
  [ "$uid" -lt 36000 ] || { echo "there is no room for more agents" >&2; exit 1; } # each one has a network of its own
  install -d -m 700 -o "$uid" -g "$uid" "/srv/homes/.new"
  mv -T /srv/homes/.new "$home"
  exec 9>&-
fi
uid=$(stat -c %u "$home")
getent passwd "$user" > /dev/null || useradd --uid "$uid" --user-group --no-create-home --home-dir /home/agent --shell /bin/bash "$user"
echo "GURI_UID=$uid" > "/run/guri/$id"
systemctl start "$unit" 8>&-
pid=$(systemctl show --value --property=MainPID "$unit")
group=$(systemctl show --value --property=ControlGroup "$unit")
if [ "$(cat "/run/guri/$id.open" 2>/dev/null)" != "$pid" ]; then
  n=$((uid - 20000))
  net=10.213.$((n / 64)) host=$((n % 64 * 4 + 1)) mine=$((n % 64 * 4 + 2))
  ip link delete "gv$n" 2>/dev/null || true
  ip link add "gv$n" type veth peer name eth0 netns "$pid"
  ip address add "$net.$host/30" dev "gv$n"
  ip link set "gv$n" up
  nsenter -t "$pid" -n sh -c "ip address add $net.$mine/30 dev eth0 && ip link set eth0 up && ip link set lo up && ip route add default via $net.$host"
  mkdir -p "/sys/fs/cgroup$group/inside"
  echo "$pid" > "/run/guri/$id.open"
fi
echo "$group $pid $uid"
