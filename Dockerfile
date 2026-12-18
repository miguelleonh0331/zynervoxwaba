FROM node:22-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund && mkdir -p data/media && chown -R node:node data
COPY server.js ./
COPY src ./src
COPY public ./public
COPY views ./views
USER node
CMD ["node","server.js"]
