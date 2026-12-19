// After building the client, run with Playwright and Chromium installed:
// node --test client/tests/mobile.cjs
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { existsSync } = require('node:fs')
const { resolve } = require('node:path')
const { chromium } = require('playwright')

const root = resolve(__dirname, '../../server/dist/public')
const origin = 'https://dashboard.test'
const repository = { admin: true, ssh_url: 'ssh://git@git.example.test:2222/team/example.git' }
const app = {
  name: 'demo', phase: 'production', branch: 'main', deploymentstrategy: 'git',
  buildstrategy: 'external', gitrepo: repository, ingress: { hosts: [{ host: 'demo.example.test' }] },
  image: { tag: 'pending' }, podsize: { description: 'Small' }, web: { replicaCount: 1 },
  worker: { replicaCount: 0 }, envVars: [], addons: [], cronjobs: [],
}
const pipeline = {
  name: 'example', git: { repository, provider: 'gitea' },
  phases: [{ name: 'production', enabled: true, context: 'local', apps: [app] }],
}
const responses = {
  '/api/auth/session': { isAuthenticated: true, kubernetesVersion: 'test' },
  '/api/auth/methods': { local: true, oidc: true },
  '/api/users/profile': { username: 'operator' },
  '/api/pipelines': { items: [pipeline] },
  '/api/pipelines/example': pipeline,
  '/api/pipelines/example/apps': pipeline,
  '/api/apps/example/production/demo': { spec: app },
  '/api/audit/app/example/production/demo': { audit: [], count: 0 },
  '/api/security/example/production/demo/scan/result': { logsummary: { unknown: 0 } },
}

test('phone navigation, deep links and app controls fit without page zoom', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const claims = { permissions: ['pipeline:read', 'app:read', 'logs:ok'] }
  const value = 'mock.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.test'
  await page.context().addCookies([{ name: 'kubero.JWT_TOKEN', value, url: origin }])
  await page.route('**/*', route => {
    const { origin: host, pathname } = new URL(route.request().url())
    if (host !== origin || pathname.startsWith('/socket.io/')) return route.abort()
    if (pathname.startsWith('/api/')) return route.fulfill({ json: responses[pathname] ?? [] })
    const asset = resolve(root, '.' + pathname)
    const file = asset.startsWith(root + '/') && existsSync(asset) ? asset : resolve(root, 'index.html')
    return route.fulfill({ path: file })
  })

  async function visit(path, selector) {
    await page.goto(origin + path)
    await page.locator(selector).first().waitFor()
    await page.evaluate(() => document.fonts.ready)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320, path)
  }
  await visit('/login?local=1', 'input[name="password"]')
  await visit('/', '.pipeline-link')
  await page.getByRole('button', { name: 'Open navigation' }).tap()
  await page.locator('#dashboard-nav a[href="/profile"]').first().waitFor()
  await page.getByRole('button', { name: 'Close navigation' }).tap()
  await page.locator('.pipeline-link').tap()
  await page.locator('.app-actions').waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320)
  await visit('/pipeline/example/production/demo/detail', '.app-stats h1')
  await page.locator('.section-picker').tap()
  await page.locator('.v-overlay--active .v-list-item').filter({ hasText: 'Logs' }).tap()
  await page.locator('.logs-container').waitFor()
  assert.deepEqual(errors, [])
})
