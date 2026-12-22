# An Open Serial author host with the novel inside the image (made by `node host/pack.mjs docker`).
# Keep this image private: private/ holds the locked chapters.
#   docker build -t my-novel-host .
#   docker run -p 7100:7100 -e OPEN_SERIAL_ORIGIN=https://my-novel.example \
#     -e OPEN_SERIAL_HOST_SECRET=... -e OPEN_SERIAL_ADMIN_TOKEN=... -v my-novel-data:/data my-novel-host
FROM node:22-alpine
WORKDIR /app
COPY tools ./tools
COPY host ./host
COPY site ./site
COPY private ./private
RUN mkdir -p /data && chown node:node /data
ENV NODE_ENV=production OPEN_SERIAL_LISTEN=0.0.0.0 PORT=7100 OPEN_SERIAL_DATA=/data \
    OPEN_SERIAL_PUBLIC=/app/site OPEN_SERIAL_PRIVATE=/app/private OPEN_SERIAL_TRUST_PROXY=true
USER node
VOLUME ["/data"]
EXPOSE 7100
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:7100/healthz || exit 1
CMD ["node", "host/server.mjs"]
