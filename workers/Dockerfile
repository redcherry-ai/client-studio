# Malware-scan worker image (decision #2: own ClamAV). Runs next to clamd on a
# small private host; talks to Supabase with the service key and to the portal
# only to prompt immediate email delivery.
FROM node:22-alpine
# PDF page previews (E3d): pdfinfo + pdftoppm.
RUN apk add --no-cache poppler-utils
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY src/lib/scanning ./src/lib/scanning
COPY workers/scan-worker.ts ./workers/scan-worker.ts
USER node
CMD ["node", "--experimental-strip-types", "workers/scan-worker.ts"]
