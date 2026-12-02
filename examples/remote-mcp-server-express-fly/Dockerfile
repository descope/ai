FROM oven/bun:1-alpine

WORKDIR /app

COPY package.json bun.lock ./

RUN bun install --frozen-lockfile --ignore-scripts

COPY . .

RUN bun run build

EXPOSE 3000
USER bun
CMD [ "bun", "run", "start" ]
