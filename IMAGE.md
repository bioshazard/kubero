# Dashboard image

```sh
docker pull ghcr.io/bioshazard/kubero:latest
```

The [image workflow](.github/workflows/dashboard-image.yml) builds and tests
Linux amd64 on pushes to `main`. Each repository publishes under its own
lowercase `ghcr.io/owner/repository` path. Enable Actions on a fork and
check package visibility before configuring anonymous pulls.

Use `sha-<full commit>` to find a revision. Pin the digest from the Actions
summary in production. Only the current main tip can advance `latest`.
The image records the repository and commit in its OCI labels.

## Building from a different CPU architecture

The default Dockerfile builds everything in the container. To avoid emulating
the TypeScript and Vue compilers, build the JS bundle on the host in a clean
checkout with Node 22 and Yarn Classic. Docker still installs the target's
locked packages and generates its Prisma client.

```sh
yarn --cwd server install --frozen-lockfile
yarn --cwd server prisma generate
yarn --cwd server build
yarn --cwd client install --frozen-lockfile
yarn --cwd client build
docker build --platform linux/amd64 --build-arg BUILD_STAGE=prebuilt \
  --build-context assets=./server/dist -t kubero:local .
```
