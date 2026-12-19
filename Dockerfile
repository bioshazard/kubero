ARG BUILD_STAGE=build
FROM node:22-alpine AS dependencies
ENV NODE_ENV=development

WORKDIR /build
COPY server/package.json server/yarn.lock ./server/
COPY server/prisma ./server/prisma
RUN yarn --cwd server install --frozen-lockfile
COPY client/package.json client/yarn.lock ./client/
RUN yarn --cwd client install --frozen-lockfile

FROM dependencies AS prepared
RUN yarn --cwd server prisma generate

FROM prepared AS build
## Server
COPY server ./server
RUN cd /build/server && \
    yarn build

## Client
COPY client ./client
ARG VITE_SOURCE_URL
RUN cd /build/client && \
    yarn build

# Cross-build with native JS output and target-platform Node dependencies.
FROM prepared AS prebuilt
COPY --from=assets / /build/server/dist/
COPY server/src/deployments/templates ./server/src/deployments/templates

FROM ${BUILD_STAGE} AS artifacts

FROM node:22-alpine AS release
ARG VERSION=unknown

LABEL org.opencontainers.image.title="Kubero"
LABEL org.opencontainers.image.licenses="GPL-3.0-only"
LABEL version=$VERSION

ENV NODE_ENV=production

WORKDIR /app/

COPY --from=artifacts /build/server/dist /app/server
COPY --from=artifacts /build/server/package.json /app/server/package.json
COPY --from=artifacts /build/server/src/deployments/templates /app/server/deployments/templates
COPY --from=artifacts /build/server/node_modules /app/server/node_modules
COPY server/prisma /app/server/prisma
COPY LICENSE /app/server/LICENSE

RUN test -s /app/server/public/index.html && test -s /app/server/main.js
ENV DATABASE_URL=file:/app/server/db/kubero.sqlite
ENV DATABASE_TYPE=sqlite

RUN echo -n $VERSION > /app/server/VERSION

WORKDIR /app/server

CMD [ "node", "main" ]
