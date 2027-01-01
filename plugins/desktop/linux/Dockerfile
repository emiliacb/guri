# The Linux of guri on Windows, from the root of the repository and after build.js. What a later version changes has to be in /usr/local, the only folder that an update writes.
FROM debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates dbus-daemon gnome-keyring kmod libsecret-1-0 && rm -rf /var/lib/apt/lists/* && useradd -m guri
COPY plugins/desktop/linux/wsl.conf /usr/local/share/guri/
COPY --chmod=755 dist/guri-full /usr/local/bin/guri
COPY --chmod=755 plugins/desktop/linux/guri-open plugins/desktop/linux/guri-ready /usr/local/bin/
