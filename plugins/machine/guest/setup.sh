#!/bin/sh
# What the machine does the first time that it opens a system disk, as root. The disk of the homes can come from an older one.
set -eu
seed=/run/seed guest=/run/guest
export DEBIAN_FRONTEND=noninteractive PATH=/usr/sbin:/usr/bin:/sbin:/bin
systemctl disable --now ssh.service ssh.socket 2>/dev/null || true
dpkg -i "$seed"/*.deb
tar -xJf "$seed/node.txz" -C /usr/local --strip-components=1 --no-same-owner
while read -r n hash name path; do
  tar -xzf "$seed/$n.tgz" --to-stdout "$path" > "/usr/local/bin/$name"
  echo "$hash  /usr/local/bin/$name" | sha256sum --check --quiet
  chmod 755 "/usr/local/bin/$name"
done < "$guest/programs"
install -d -m 755 /usr/local/lib/guri
install -m 644 "$guest"/guest.js "$guest"/serve.js "$guest"/system "$guest"/nono-*.tar.gz /usr/local/lib/guri/
install -m 755 "$guest"/agent.sh "$guest"/out.py /usr/local/lib/guri/
install -d -m 755 /etc/guri
install -m 644 "$guest"/resolv.conf "$guest"/firewall.nft /etc/guri/
install -m 644 "$guest"/units/* /etc/systemd/system/
cat > /etc/sysctl.d/90-guri.conf <<'END'
net.ipv4.ip_forward = 0
net.ipv4.conf.all.rp_filter = 1
net.ipv4.conf.default.rp_filter = 1
net.ipv6.conf.all.disable_ipv6 = 1
net.ipv6.conf.default.disable_ipv6 = 1
user.max_user_namespaces = 0
kernel.unprivileged_bpf_disabled = 1
kernel.yama.ptrace_scope = 1
kernel.panic = 1
kernel.panic_on_oops = 1
END
# With it the agents could talk to each other, and ask as the gateway.
echo 'install vsock_loopback /bin/false' > /etc/modprobe.d/guri.conf
rmmod vsock_loopback 2>/dev/null || true
[ ! -e /sys/module/vsock_loopback ]
homes=/dev/disk/by-id/virtio-homes
[ -e "$homes" ] || homes=/dev/vdb # Firecracker gives its disks no name
blkid "$homes" >/dev/null 2>&1 || mkfs.ext4 -q -L homes "$homes"
install -d -m 711 /srv/homes
echo 'LABEL=homes /srv/homes ext4 defaults,nosuid,nodev 0 2' >> /etc/fstab
sysctl -q --system
systemctl daemon-reload
mount /srv/homes
chmod 711 /srv/homes
systemctl enable --now guri-firewall.service guri-network.service guri-out.service
systemctl disable --now systemd-resolved.service systemd-timesyncd.service systemd-networkd-wait-online.service apt-daily.timer apt-daily-upgrade.timer unattended-upgrades.service 2>/dev/null || true # it has no network, and a new guri brings a new system
touch /etc/cloud/cloud-init.disabled
umount "$seed"
systemctl enable --now guri.socket
