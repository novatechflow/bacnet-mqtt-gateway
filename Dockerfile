FROM node:26-bookworm-slim

EXPOSE 47808/tcp
EXPOSE 47808/udp

WORKDIR /usr/src/app

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

CMD [ "node", "src/app.js" ]
