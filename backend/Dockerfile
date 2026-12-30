FROM node:22-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src

RUN npm run build && npm prune --omit=dev && mkdir -p /app/data/uploads /app/data/generated

ENV NODE_ENV=production
EXPOSE 4000

CMD ["node", "dist/index.js"]
