FROM oven/bun:1

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=10000

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

COPY . .

EXPOSE 10000

CMD ["bun", "run", "src/index.ts"]
