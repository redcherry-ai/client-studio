# Ops worker for the one-server setup: email schedule, encrypted off-server backups, health alerts.
FROM node:22-alpine
# pg_dump 17 matches Supabase's Postgres 17; age encrypts backups; curl signs uploads to the bucket.
RUN apk add --no-cache postgresql17-client age curl
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY src/lib/ops ./src/lib/ops
COPY workers/ops.ts workers/restore-files.ts ./workers/
COPY deploy/ops ./deploy/ops
RUN mkdir -p /var/lib/ops /tmp/ops && chown node:node /var/lib/ops /tmp/ops
USER node
CMD ["node", "--experimental-strip-types", "workers/ops.ts"]
