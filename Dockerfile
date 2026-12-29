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
CMD ["node", "apps/api/server.mjs"]
