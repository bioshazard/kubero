FROM node:22-alpine AS dependencies
ENV NODE_ENV=development

WORKDIR /build
COPY server/package.json server/yarn.lock ./server/
COPY server/prisma ./server/prisma
RUN yarn --cwd server install --frozen-lockfile
COPY client/package.json client/yarn.lock ./client/
RUN yarn --cwd client install --frozen-lockfile

FROM dependencies AS build
## Server
COPY server ./server
RUN cd /build/server && \
    yarn build

## Client
COPY client ./client
RUN cd /build/client && \
    yarn build 

FROM node:22-alpine AS release
ARG VERSION=unknown

LABEL maintainer='www.kubero.dev'
LABEL version=$VERSION

ENV NODE_ENV=production

WORKDIR /app/

COPY --from=build /build/server/dist /app/server
COPY --from=build /build/server/package.json /app/server/package.json
COPY --from=build /build/server/src/deployments/templates /app/server/deployments/templates
COPY --from=build /build/server/node_modules /app/server/node_modules
COPY server/prisma /app/server/prisma

# temporary fix for the public folder
COPY --from=build /build/server/dist/public /app/server/public
ENV DATABASE_URL=file:/app/server/db/kubero.sqlite
ENV DATABASE_TYPE=sqlite

RUN echo -n $VERSION > /app/server/VERSION

WORKDIR /app/server

CMD [ "node", "main" ]
