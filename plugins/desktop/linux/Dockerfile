# The Linux of guri on Windows, from the root of the repository and after build.js. What a later version changes has to be in /usr/local, the only folder that an update writes.
FROM debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates dbus-daemon gnome-keyring kmod libsecret-1-0 && rm -rf /var/lib/apt/lists/* && useradd -m guri
COPY plugins/desktop/linux/wsl.conf /usr/local/share/guri/
COPY --chmod=755 dist/guri-full /usr/local/bin/guri
COPY --chmod=755 plugins/desktop/linux/guri-open plugins/desktop/linux/guri-ready /usr/local/bin/
