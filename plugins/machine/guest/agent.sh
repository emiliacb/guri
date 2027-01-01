#!/bin/sh
# Opens and closes the place of an agent, which stays while a program of the gateway, whose number is `by`, is in it. Its user and its home are made once, and
# its network each time. `open` says its cgroup, a process of it and its user. `off` turns off the machine, only if there is nobody in it or with `now`.
set -eu
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
what=$1 id=${2-} by=${3-}
run=/run/guri
install -d -m 700 "$run"
exec 9> "$run/lock"

# Whether somebody is in a place. Who ended without saying it is not.
held() {
  for one in "$run/$1.by"/*; do
    pid=${one##*/}
    if [ -d "/proc/${pid%.left}" ]; then return 0; fi
    rm -f "$one"
  done
  return 1
}

if [ "$what" = off ]; then
  flock 9
  for one in "$run"/*.by; do
    name=${one##*/}
    if [ "$id" != now ] && held "${name%.by}"; then exit 3; fi
  done
  : > "$run/off"
  # The processor of Firecracker, which has no EFI, only ends when it is told to start again.
  exec systemctl "$([ -d /sys/firmware/efi ] && echo poweroff || echo reboot)"
fi

case $id in *[!0-9a-f]* | '') exit 1 ;; esac
case $by in *[!0-9]* | '') exit 1 ;; esac
flock -s 9
[ ! -e "$run/off" ] || exit 4
home=/srv/homes/$id
user=a$id
unit=guri-agent@$id.service
exec 8> "$run/$id.lock"
flock 8
if [ "$what" = close ]; then
  rm -f "$run/$id.by/$by" "$run/$id.by/$by.left"
  held "$id" || systemctl stop "$unit"
  exit 0
fi

mkdir -p "$run/$id.by"
: > "$run/$id.by/$by"
if ! [ -d "$home" ]; then
  exec 7> "$run/homes.lock"
  flock 7
  last=$(stat -c %u /srv/homes/* | sort -n | tail -1)
  uid=$((last < 20000 ? 20000 : last + 1))
  [ "$uid" -lt 36000 ] || { echo "there is no room for more agents" >&2; exit 1; } # each one has a network of its own
  install -d -m 700 -o "$uid" -g "$uid" "/srv/homes/.new"
  mv -T /srv/homes/.new "$home"
  exec 7>&-
fi
uid=$(stat -c %u "$home")
getent passwd "$user" > /dev/null || useradd --uid "$uid" --user-group --no-create-home --home-dir /home/agent --shell /bin/bash "$user"
echo "GURI_UID=$uid" > "$run/$id"
systemctl start "$unit"
pid=$(systemctl show --value --property=MainPID "$unit")
group=$(systemctl show --value --property=ControlGroup "$unit")
if [ "$(cat "$run/$id.open" 2>/dev/null)" != "$pid" ]; then
  n=$((uid - 20000))
  net=10.213.$((n / 64)) host=$((n % 64 * 4 + 1)) mine=$((n % 64 * 4 + 2))
  ip link delete "gv$n" 2>/dev/null || true
  ip link add "gv$n" type veth peer name eth0 netns "$pid"
  ip address add "$net.$host/30" dev "gv$n"
  ip link set "gv$n" up
  nsenter -t "$pid" -n sh -c "ip address add $net.$mine/30 dev eth0 && ip link set eth0 up && ip link set lo up && ip route add default via $net.$host"
  mkdir -p "/sys/fs/cgroup$group/inside"
  echo "$pid" > "$run/$id.open"
fi
echo "$group $pid $uid"
