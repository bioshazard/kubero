import { createHmac } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import { buildJob, finish, target, releaseAction } from './static-release';
import { GiteaApi } from './git/gitea';

const yaml = readFileSync(
  join(__dirname, '../deployments/templates/static.yaml'),
  'utf8',
);
const registry = 'forge.example/builder';
const sha = 'a'.repeat(40);
const hash = 'sha256:' + 'b'.repeat(64);
const app: any = {
  name: 'demo',
  phase: 'production',
  pipeline: 'ideas',
  branch: 'main',
  gitrepo: { ssh_url: 'ssh://git@forge.example:2222/user/project.git' },
  staticRelease: { requested: sha, state: 'building' },
  image: { tag: 'pending' },
};
const make = (spec = app) =>
  buildJob(
    { spec, metadata: { name: 'demo', uid: 'u', resourceVersion: '1' } },
    registry,
    yaml,
  );

it('isolates build code from fetch, publish and cluster credentials', () => {
  const pod = make().spec!.template.spec!;
  expect(pod.automountServiceAccountToken).toBe(false);
  const [fetch, compile] = pod.initContainers!;
  const publish = pod.containers[0];
  const mounts = (c) => c.volumeMounts.map((v) => v.name);
  expect(mounts(fetch)).toEqual(['source-key', 'src']);
  expect(mounts(compile)).toEqual(['src', 'output']);
  expect(mounts(publish)).toEqual(['registry', 'output']);
  expect(publish.volumeMounts![1].readOnly).toBe(true);
  for (const c of [fetch, compile, publish]) {
    expect(c.image).toMatch(/@sha256:[a-f0-9]{64}$/);
    expect(c.securityContext?.allowPrivilegeEscalation).toBe(false);
  }
});
it('deduplicates requests and permits an explicit retry', () => {
  expect(make().metadata!.name).toEqual(make().metadata!.name);
  expect(
    make({ ...app, staticRelease: { requested: sha, attempt: 1 } }).metadata!
      .name,
  ).not.toEqual(make().metadata!.name);
});
it('rejects untrusted targets and revision syntax', () => {
  expect(() => target({ ...app, branch: 'feature/main' }, registry)).toThrow();
  expect(() => target(app, 'other.example/user')).toThrow();
  expect(() =>
    make({ ...app, staticRelease: { requested: 'latest' } }),
  ).toThrow();
});
it('keeps the running image unchanged on failure or malformed output', () => {
  for (const result of [undefined, 'bad', hash + ' junk']) {
    expect(finish(app, registry, result)).toEqual({
      staticRelease: { requested: sha, state: 'failed' },
    });
  }
});
it('pins the digest, starts a new site and remembers a previous release', () => {
  const image = { repository: registry + '/ideas-demo', tag: sha + '@' + hash };
  expect(finish(app, registry, hash)).toMatchObject({
    image,
    web: { replicaCount: 1 },
  });
  const prior = 'previous@' + hash;
  const update = finish({ ...app, image: { tag: prior } }, registry, hash);
  expect(update).toMatchObject({ staticRelease: { previous: prior }, image });
  expect(update).not.toHaveProperty('web');
});
it('verifies exact Forgejo bytes and preserves nested branches', () => {
  const old = process.env.KUBERO_WEBHOOK_SECRET;
  process.env.KUBERO_WEBHOOK_SECRET = 'test';
  try {
    const api = new GiteaApi('https://forge.example', '');
    const body = {
      ref: 'refs/heads/feature/main',
      repository: { ssh_url: app.gitrepo.ssh_url },
    };
    const raw = Buffer.from(JSON.stringify(body) + '\n');
    const signature =
      'sha256=' + createHmac('sha256', 'test').update(raw).digest('hex');
    expect(api.getWebhook('push', 'test', signature, body, raw)).toMatchObject({
      branch: 'feature/main',
    });
    expect(
      api.getWebhook('push', 'test', signature, body, raw.subarray(0, -1)),
    ).toBe(false);
    expect(api.getWebhook('push', 'test', '', body, raw)).toBe(false);
  } finally {
    if (old === undefined) delete process.env.KUBERO_WEBHOOK_SECRET;
    else process.env.KUBERO_WEBHOOK_SECRET = old;
  }
});
it('retries failed revisions and only restores an existing digest', () => {
  const previous = 'c'.repeat(40) + '@' + hash;
  const old = {
    ...app,
    image: { tag: sha + '@' + hash },
    staticRelease: { state: 'failed', previous },
  };
  expect(releaseAction(old, 'retry')).toEqual({
    staticRelease: { state: 'building', attempt: 1 },
  });
  expect(releaseAction(old, 'rollback')).toMatchObject({
    image: { tag: previous },
    staticRelease: { previous: old.image.tag },
  });
  expect(() => releaseAction(app, 'rollback')).toThrow();
});

it('keeps the first digest addressable when the same commit is rebuilt', () => {
  const uid = 'ec473538-860c-4bb4-9fe9-0d0539d12c07';
  const tag = sha + '-' + uid + '@' + hash;
  expect(finish(app, registry, hash, uid)).toMatchObject({ image: { tag } });
  expect(
    make().spec!.template.spec!.containers[0].env!.at(-1)?.value,
  ).toContain('-$(BUILD_UID)');
  const live = { ...app, staticRelease: { state: 'published', previous: tag } };
  expect(releaseAction(live, 'rollback')).toMatchObject({
    image: { tag },
    staticRelease: { requested: sha },
  });
});
