FROM node:22-alpine
ENV NODE_ENV=production PORT=4100 HOST=0.0.0.0
WORKDIR /app
COPY package.json README.md ./
COPY apps ./apps
COPY db ./db
COPY scripts ./scripts
RUN mkdir -p /app/data && chown -R node:node /app
USER node
EXPOSE 4100
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD ["node", "-e", "const port = process.env.PORT || '4100'; fetch('http://127.0.0.1:' + port + '/readyz').then((response) => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1))"]
CMD ["node", "apps/api/server.mjs"]
