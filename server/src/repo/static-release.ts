import { ConflictException, Logger } from '@nestjs/common';
import {
  BatchV1Api,
  CoreV1Api,
  CustomObjectsApi,
  KubeConfig,
  V1Job,
} from '@kubernetes/client-node';
import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parse } from 'yaml';
import type { IApp } from '../apps/apps.interface';

const group = 'application.kubero.dev',
  version = 'v1alpha1',
  plural = 'kuberoapps';
const commit = /^[0-9a-f]{40}$/;
const digest = /^sha256:[0-9a-f]{64}$/;
const slug = /^[a-z][a-z0-9-]{0,28}[a-z0-9]$/;

export interface Release {
  requested: string;
  state: 'building' | 'failed' | 'published';
  attempt?: number;
  previous?: string;
}

type App = IApp & { staticRelease: Release };
type Resource = {
  metadata: { name: string; uid: string; resourceVersion: string };
  spec: App;
};

export function target(app: IApp, registry: string) {
  const url = app.gitrepo?.ssh_url ?? '';
  if (
    !slug.test(app.name) ||
    !slug.test(app.pipeline) ||
    app.phase !== 'production' ||
    app.branch !== 'main' ||
    !/^ssh:\/\/git@[a-z0-9.-]+:[0-9]+\/[\w.-]+\/[\w.-]+\.git$/.test(url) ||
    new URL(url).hostname !== registry.split('/')[0]
  )
    throw Error('Unexpected release target');
  return registry + '/' + app.pipeline + '-' + app.name;
}

export function buildJob(
  resource: Resource,
  registry: string,
  template: string,
): V1Job {
  const { spec: app, metadata } = resource;
  const { requested, attempt = 0 } = app.staticRelease;
  if (!commit.test(requested) || !Number.isSafeInteger(attempt))
    throw Error('Invalid revision');
  const repo = target(app, registry);
  const id = createHash('sha256')
    .update([metadata.uid, repo, requested, attempt].join(':'))
    .digest('hex')
    .slice(0, 18);
  const name = 'ship-' + app.name + '-' + id;
  const job = parse(template);
  const labels = {
    'kubero.dev/release': name,
    kuberoapp: app.name,
    kuberopipeline: app.pipeline,
  };
  job.metadata = { name, labels };
  job.spec.template.metadata = { labels };
  const pod = job.spec.template.spec;
  pod.volumes.find((v) => v.name === 'source-key').secret.secretName =
    'source-' + app.pipeline + '-' + app.name;
  pod.initContainers[0].env = [
    { name: 'URL', value: app.gitrepo!.ssh_url },
    { name: 'REVISION', value: requested },
  ];
  // Forgejo drops the previous manifest when a tag is reused. Keep retry digests pullable.
  pod.containers[0].env.push(
    {
      name: 'BUILD_UID',
      valueFrom: { fieldRef: { fieldPath: 'metadata.uid' } },
    },
    { name: 'IMAGE', value: repo + ':' + requested + '-$(BUILD_UID)' },
  );
  return job;
}

// The CR records intent across dashboard restarts. Completed or failed builds
// are terminal, so garbage collection never triggers a new build.
export function finish(
  app: App,
  registry: string,
  result?: string,
  uid?: string,
) {
  const release = app.staticRelease;
  if (!result || !digest.test(result))
    return { staticRelease: { ...release, state: 'failed' } };
  const tag = release.requested + (uid ? '-' + uid : '') + '@' + result;
  const previous =
    app.image.tag?.includes('@sha256:') && app.image.tag !== tag
      ? app.image.tag
      : release.previous;
  return {
    staticRelease: { ...release, previous, state: 'published' },
    image: { repository: target(app, registry), tag },
    ...(app.image.tag === 'pending' ? { web: { replicaCount: 1 } } : {}),
  };
}

export function releaseAction(app: App, action: string) {
  const { previous, state, attempt = 0 } = app.staticRelease;
  if (state === 'failed' && action === 'retry') {
    return { staticRelease: { state: 'building', attempt: attempt + 1 } };
  }
  if (
    state !== 'building' &&
    action === 'rollback' &&
    previous &&
    /^[a-f0-9]{40}(-[a-f0-9-]{36})?@sha256:[a-f0-9]{64}$/.test(previous)
  ) {
    return {
      image: { tag: previous },
      staticRelease: {
        previous: app.image.tag,
        state: 'published',
        requested: previous.slice(0, 40),
      },
    };
  }
  throw new ConflictException('No matching release action');
}

export class StaticReleases {
  private readonly log = new Logger(StaticReleases.name);
  private readonly batch: BatchV1Api;
  private readonly core: CoreV1Api;
  private readonly cr: CustomObjectsApi;
  private readonly template = readFileSync(
    join(__dirname, '../deployments/templates/static.yaml'),
    'utf8',
  );
  private timer?: NodeJS.Timeout;
  private stopped = false;

  constructor(
    private readonly pipelines: string[],
    private readonly registry: string,
    private readonly builds: string,
  ) {
    const kc = new KubeConfig();
    kc.loadFromCluster();
    this.batch = kc.makeApiClient(BatchV1Api);
    this.core = kc.makeApiClient(CoreV1Api);
    this.cr = kc.makeApiClient(CustomObjectsApi);
  }

  static configured() {
    const {
      KUBERO_STATIC_PIPELINES: list,
      KUBERO_STATIC_REGISTRY: registry,
      KUBERO_STATIC_NAMESPACE: ns,
    } = process.env;
    if (!list || process.env.KUBERO_READONLY === 'true') return;
    if (!registry || !ns || !list.split(',').every((p) => slug.test(p)))
      throw Error('Invalid static release configuration');
    return new StaticReleases(list.split(','), registry, ns);
  }

  private async patch(ns: string, obj: Resource, spec: object) {
    await this.cr.patchNamespacedCustomObject(
      group,
      version,
      ns,
      plural,
      obj.metadata.name,
      { metadata: { resourceVersion: obj.metadata.resourceVersion }, spec },
      undefined,
      undefined,
      undefined,
      { headers: { 'Content-Type': 'application/merge-patch+json' } },
    );
  }

  async request(app: IApp, sha: string) {
    if (
      !this.pipelines.includes(app.pipeline) ||
      !app.autodeploy ||
      !commit.test(sha) ||
      /^0+$/.test(sha)
    )
      return;
    target(app, this.registry);
    const ns = app.pipeline + '-production';
    const obj = (
      await this.cr.getNamespacedCustomObject(
        group,
        version,
        ns,
        plural,
        app.name,
      )
    ).body as Resource;
    const current = obj.spec;
    if (
      !current.staticRelease ||
      !current.autodeploy ||
      current.gitrepo?.ssh_url !== app.gitrepo?.ssh_url ||
      current.branch !== app.branch ||
      current.staticRelease.requested === sha
    )
      return;
    await this.patch(ns, obj, {
      staticRelease: { requested: sha, state: 'building', attempt: 0 },
    });
  }

  async action(
    pipeline: string,
    name: string,
    action: string,
    tag: string,
    requested: string,
  ) {
    if (!this.pipelines.includes(pipeline) || !slug.test(name))
      throw new ConflictException();
    const ns = pipeline + '-production';
    const obj = (
      await this.cr.getNamespacedCustomObject(group, version, ns, plural, name)
    ).body as Resource;
    const app = obj.spec;
    if (
      !app.staticRelease ||
      app.staticRelease.requested !== requested ||
      app.image.tag !== tag ||
      app.image.repository !== target(app, this.registry)
    )
      throw new ConflictException('Refresh release status');
    await this.patch(ns, obj, releaseAction(app, action));
    return { status: 'ok' };
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  async tick() {
    let busy = false;
    for (const pipeline of this.pipelines) {
      const ns = pipeline + '-production';
      try {
        const list = (
          await this.cr.listNamespacedCustomObject(group, version, ns, plural)
        ).body as { items: Resource[] };
        for (const obj of list.items) {
          if (
            obj.spec.staticRelease?.state !== 'building' ||
            obj.spec.pipeline !== pipeline ||
            obj.spec.name !== obj.metadata.name
          )
            continue;
          busy = true;
          try {
            await this.reconcile(ns, obj);
          } catch (e) {
            this.log.warn(
              'Release ' +
                ns +
                '/' +
                obj.metadata.name +
                ' retry: ' +
                (e.statusCode ?? e.message),
            );
          }
        }
      } catch (e) {
        this.log.warn(
          'Cannot list apps in ' + ns + ': ' + (e.statusCode ?? e.message),
        );
      }
    }
    if (!this.stopped)
      this.timer = setTimeout(() => this.tick(), busy ? 3000 : 15000);
  }

  private async reconcile(ns: string, obj: Resource) {
    const job = buildJob(obj, this.registry, this.template);
    const name = job.metadata!.name!;
    let found: V1Job;
    try {
      found = (await this.batch.readNamespacedJob(name, this.builds)).body;
    } catch (e) {
      if (e.statusCode !== 404) throw e;
      await this.batch.createNamespacedJob(this.builds, job);
      this.log.log('Started ' + name);
      return;
    }
    if (
      found.status?.conditions?.some(
        (c) => c.type === 'Failed' && c.status === 'True',
      )
    ) {
      await this.patch(ns, obj, finish(obj.spec, this.registry));
      this.log.warn('Build failed, retained previous image: ' + name);
    } else if (found.status?.succeeded) {
      const pods = await this.core.listNamespacedPod(
        this.builds,
        undefined,
        undefined,
        undefined,
        undefined,
        'kubero.dev/release=' + name,
      );
      const pod = pods.body.items.find(
        (p) =>
          p.status?.phase === 'Succeeded' &&
          p.metadata?.ownerReferences?.some(
            (r) => r.uid === found.metadata?.uid,
          ),
      );
      const result = pod?.status?.containerStatuses
        ?.find((c) => c.name === 'publish')
        ?.state?.terminated?.message?.trim();
      const unique = pod?.spec?.containers[0].env?.some(
        (e) => e.name === 'BUILD_UID',
      );
      const changes = finish(
        obj.spec,
        this.registry,
        result,
        unique ? pod?.metadata?.uid : undefined,
      );
      await this.patch(ns, obj, changes);
      this.log.log(name + ': ' + changes.staticRelease.state);
    }
  }
}
