# Malware-scan worker image (decision #2: own ClamAV). Runs next to clamd on a
# small private host; talks to Supabase with the service key and to the portal
# only to prompt immediate email delivery.
FROM node:22-alpine
# Previews: poppler (PDF, PDF-compatible AI), Ghostscript (EPS, PostScript AI;
# always run with -dSAFER), rsvg-convert (SVG) and ImageMagick (GIF, TIFF, BMP,
# HEIC/HEIF, PSD). See src/lib/scanning/previews.ts.
RUN apk add --no-cache poppler-utils ghostscript rsvg-convert font-dejavu \
      imagemagick imagemagick-heic imagemagick-tiff
# Fail the build (rather than produce silent 'unsupported' previews) if a
# converter or ImageMagick coder is missing.
RUN set -e; cd /tmp; \
    command -v pdftoppm pdfinfo gs rsvg-convert magick; \
    magick -list format | grep -E '^ +(HEIC|TIFF|PSD|GIF|BMP|PNG)\*? ' | wc -l | grep -qx 6; \
    magick -size 8x8 xc:red t.gif && magick gif:t.gif[0] png:t.png && \
    magick -size 8x8 xc:red t.tiff && magick tiff:t.tiff[0] png:t.png && \
    printf '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>' > t.svg && rsvg-convert -o t.png t.svg && \
    printf '%%!PS\n%%%%BoundingBox: 0 0 8 8\n0 0 8 8 rectfill showpage\n' > t.eps && \
    gs -q -dSAFER -dBATCH -dNOPAUSE -dEPSCrop -sDEVICE=png16m -sOutputFile=t.png t.eps; \
    rm -f t.*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY src/lib/scanning ./src/lib/scanning
COPY workers/scan-worker.ts ./workers/scan-worker.ts
USER node
CMD ["node", "--experimental-strip-types", "workers/scan-worker.ts"]
