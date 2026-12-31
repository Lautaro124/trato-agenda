# syntax=docker/dockerfile:1

FROM node:26.15.1-alpine AS base
WORKDIR /app
COPY package*.json ./
RUN npm ci

# Desarrollo: el código real llega por bind mount y next recompila solo.
FROM base AS dev
ENV NODE_ENV=development
COPY . .
EXPOSE 3000
CMD ["npm", "run", "dev", "--", "-H", "0.0.0.0", "-p", "3000"]

FROM base AS build
ENV NEXT_TELEMETRY_DISABLED=1
# NEXT_PUBLIC_* se inlinea en el bundle durante el build: si no llega acá, la
# imagen de producción queda apuntando al fallback http://localhost:4000.
ARG NEXT_PUBLIC_API_URL=http://localhost:4000
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
# El mapa con calles de /cobertura (un .pmtiles en un bucket); vacío = sólo los contornos.
ARG NEXT_PUBLIC_MAPA_PMTILES_URL=
ENV NEXT_PUBLIC_MAPA_PMTILES_URL=$NEXT_PUBLIC_MAPA_PMTILES_URL
# Sentry: el DSN se inlinea igual que la URL de la API (vacío = sin Sentry). El
# token sólo sirve para subir los source maps durante el build; vive en este
# stage y no llega a la imagen de producción.
# El aviso SecretsUsedInArgOrEnv de BuildKit es esperable: Railway sólo pasa
# variables a un build con Dockerfile por ARG (no hay --mount=type=secret), así
# que pasarlo a un secret mount dejaría de subir los source maps sin fallar. Un
# ARG no llega al contenedor ni a la imagen final: sólo existe en este stage.
ARG NEXT_PUBLIC_SENTRY_DSN=
ENV NEXT_PUBLIC_SENTRY_DSN=$NEXT_PUBLIC_SENTRY_DSN
ARG SENTRY_AUTH_TOKEN=
ARG SENTRY_PROJECT=trato-web
# Railway pasa sus propias variables como build args si están declaradas: el
# nombre del entorno (develop / production, los dos con NODE_ENV=production)
# y el commit, para que los eventos queden separados y atados al release.
ARG RAILWAY_ENVIRONMENT_NAME=
ARG RAILWAY_GIT_COMMIT_SHA=
ARG NEXT_PUBLIC_SENTRY_ENVIRONMENT=${RAILWAY_ENVIRONMENT_NAME:-local}
ENV NEXT_PUBLIC_SENTRY_ENVIRONMENT=$NEXT_PUBLIC_SENTRY_ENVIRONMENT
COPY . .
RUN npm run build

FROM node:26.15.1-alpine AS sistema
WORKDIR /app
# El runtime sólo necesita `node`. npm, npx, corepack y yarn vienen en la imagen
# base y traen sus propias dependencias (tar, brace-expansion, ip-address...)
# con CVEs que el scan de imágenes marca: afuera, y de paso los paquetes del
# sistema al día.
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg

# Producción: output "standalone" trae su propio server.js y su node_modules mínimo.
FROM sistema AS prod
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
# Sin root: el código queda de root (sólo lectura) y sólo .next es de `node`,
# porque ahí escribe el cache de next/image (las fotos de perfil de Google).
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
RUN chown -R node:node /app/.next
USER node
EXPOSE 3000
CMD ["node", "server.js"]
