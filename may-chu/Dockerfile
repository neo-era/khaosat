FROM node:22-alpine
RUN apk add --no-cache tzdata
ENV TZ=Asia/Ho_Chi_Minh NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY server ./server
COPY sync ./sync
COPY nguon ./nguon
RUN mkdir -p /data/anh && chown -R node:node /data
USER node
CMD ["node", "server/app.mjs"]
