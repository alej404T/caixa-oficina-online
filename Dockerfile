FROM node:24-bookworm-slim

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080
ENV DATA_DIR=/data

COPY package.json ./
COPY server.js ./
COPY public ./public
COPY LEIA-ME.txt ./
COPY PUBLICAR-ONLINE.txt ./
COPY CREDENCIAIS-DEMO.txt ./

RUN mkdir -p /data

EXPOSE 8080

CMD ["node", "server.js"]
