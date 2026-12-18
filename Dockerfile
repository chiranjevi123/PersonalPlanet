# syntax=docker/dockerfile:1

# Build stage: produce the minified deployable tree in build/.
FROM node:22-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# Runtime stage: standard-library Python only, non-root, small attack surface.
FROM python:3.12-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

RUN groupadd --gid 10001 personalplanet \
    && useradd --uid 10001 --gid 10001 --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin personalplanet \
    && mkdir -p /app/web /app/build /var/lib/personal-planet \
    && chown -R root:root /app \
    && chown -R personalplanet:personalplanet /var/lib/personal-planet \
    && chmod 750 /var/lib/personal-planet

COPY --from=build /src/build /app/build
# server.py loads cities.js and country-centroids.json from its own directory.
COPY web/server.py web/cities.js web/country-centroids.json /app/web/
RUN chmod -R a+rX /app && chmod 644 /app/web/server.py /app/web/cities.js /app/web/country-centroids.json

USER personalplanet
VOLUME ["/var/lib/personal-planet"]
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["python", "-c", "import sys, urllib.request; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=4).status == 200 else 1)"]

ENTRYPOINT ["python", "/app/web/server.py"]
CMD ["--host", "0.0.0.0", "--port", "8000", "--db", "/var/lib/personal-planet/globes.sqlite3", "--web-root", "/app/build/web", "--root", "/app/build"]
