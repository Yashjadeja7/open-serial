# The Open Serial author host as a container; the novel's folders are mounted, records kept on a volume.
# Build from the repository root:  docker build -f host/Dockerfile -t open-serial-host .
# Run:
#   docker run -p 7100:7100 \
#     -v /path/to/workspace/export/my-novel.example:/site:ro \
#     -v /path/to/private:/private:ro \
#     -v open-serial-data:/data \
#     -e OPEN_SERIAL_ORIGIN=https://my-novel.example \
#     -e OPEN_SERIAL_HOST_SECRET=... -e OPEN_SERIAL_ADMIN_TOKEN=... \
#     open-serial-host
# Or mount a configuration file and set OPEN_SERIAL_CONFIG_FILE=/config/host.config.json.
FROM node:22-alpine
WORKDIR /app
COPY tools/lib ./tools/lib
COPY host/lib ./host/lib
COPY host/server.mjs ./host/server.mjs
RUN mkdir -p /data /site /private && chown node:node /data
ENV NODE_ENV=production OPEN_SERIAL_LISTEN=0.0.0.0 PORT=7100 OPEN_SERIAL_DATA=/data \
    OPEN_SERIAL_PUBLIC=/site OPEN_SERIAL_PRIVATE=/private OPEN_SERIAL_TRUST_PROXY=true
USER node
VOLUME ["/data"]
EXPOSE 7100
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:7100/healthz || exit 1
CMD ["node", "host/server.mjs"]
