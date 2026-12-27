FROM oven/bun:1.5.0 AS build
WORKDIR /guri
COPY . .
RUN bun build.js

FROM debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl git sqlite3 tini && rm -rf /var/lib/apt/lists/* && mkdir -m 700 /root/.ssh
COPY --from=build /guri/dist/guri-full /usr/local/bin/guri
COPY deploy/start.sh /usr/local/bin/start
COPY deploy/copy.sh /usr/local/bin/copy-data
RUN chmod +x /usr/local/bin/start /usr/local/bin/copy-data
# Without tini, what the bots leave behind when they end stays as a zombie.
ENTRYPOINT ["tini", "--", "start"]
