# The Reroute web app: built with pnpm, served as static files by nginx (NGINX in front proxies /v1).
# Build from the frontend folder: docker build -t reroute-web frontend
FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.22.0 --activate
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
ARG VITE_GOOGLE_CLIENT_ID=""
ARG VITE_API_BASE=""
ARG VITE_SENTRY_DSN=""
ENV VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID VITE_API_BASE=$VITE_API_BASE VITE_SENTRY_DSN=$VITE_SENTRY_DSN
RUN pnpm build  && find dist -type f \( -name '*.js' -o -name '*.mjs' -o -name '*.css' -o -name '*.html' -o -name '*.svg' -o -name '*.json' -o -name '*.webmanifest' \) -size +1k -exec gzip -k -9 {} \;

FROM nginx:1.30-alpine
# Alpine's security fixes that came out after the base image was published.
RUN apk upgrade --no-cache
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1
