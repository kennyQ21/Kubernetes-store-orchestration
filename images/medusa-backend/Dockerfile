FROM node:20-alpine AS builder

WORKDIR /app

# Install build dependencies
RUN apk add --no-cache python3 make g++ git

COPY package.json ./
RUN npm install --legacy-peer-deps
# Downgrade typeorm to 0.3.17 to fix Empty criteria bug in 0.3.18+
RUN npm install typeorm@0.3.17 --legacy-peer-deps
RUN mkdir -p .cache

# Copy config
COPY medusa-config.js ./

# ---  Production stage ---
FROM node:20-alpine

WORKDIR /app

RUN apk add --no-cache tini curl && \
    adduser -D -u 1001 medusa && \
    chown medusa:medusa /app && \
    mkdir -p /app/uploads && chown medusa:medusa /app/uploads

COPY --from=builder --chown=medusa:medusa /app/node_modules ./node_modules
COPY --from=builder --chown=medusa:medusa /app/package.json ./
COPY --from=builder --chown=medusa:medusa /app/.cache/ ./.cache/
COPY --chown=medusa:medusa medusa-config.js ./
COPY --chown=medusa:medusa data/ ./seed-data/
COPY --chown=medusa:medusa docker-entrypoint.sh ./

RUN chmod +x docker-entrypoint.sh

USER medusa

EXPOSE 9000

HEALTHCHECK --interval=30s --timeout=10s --start-period=90s --retries=3 \
  CMD curl -f http://localhost:9000/health || exit 1

ENTRYPOINT ["tini", "--"]
CMD ["./docker-entrypoint.sh"]
