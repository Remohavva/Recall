FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY . .
ENV STORE=sqlite HOST=0.0.0.0 PORT=3000 SQLITE_PATH=/app/data/recall.sqlite
EXPOSE 3000
VOLUME ["/app/data"]
CMD ["npm","start"]
