FROM oven/bun:latest

ENV NODE_ENV=production

WORKDIR /app

# Install dependencies first (better Docker caching)
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

# Copy application files
COPY --chown=bun:bun . .

# Run as non-root
USER bun

EXPOSE 3000

CMD ["bun", "src/index.js"]