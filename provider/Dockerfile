# The Open Serial reference account provider as a container (file store on a volume).
# Build from the repository root:  docker build -f provider/Dockerfile -t openserial-provider .
# Run:  docker run -p 7200:7200 -e OPENSERIAL_ISSUER=https://accounts.example.org -v openserial-data:/data openserial-provider
# Keys are created in /data/secrets.json on first run (or pass OPENSERIAL_SIGNING_KEY etc., see README).
FROM node:22-alpine
WORKDIR /app
COPY schema ./schema
COPY tools/lib ./tools/lib
COPY provider/lib ./provider/lib
COPY provider/server.mjs ./provider/server.mjs
RUN mkdir -p /data && chown node:node /data
ENV NODE_ENV=production HOST=0.0.0.0 PORT=7200 OPENSERIAL_DATA_DIR=/data OPENSERIAL_SECRETS_FILE=/data/secrets.json OPENSERIAL_TRUST_PROXY=true
USER node
VOLUME ["/data"]
EXPOSE 7200
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:7200/healthz || exit 1
CMD ["node", "provider/server.mjs"]
