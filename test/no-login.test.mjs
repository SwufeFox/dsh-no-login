import assert from 'node:assert/strict'
import test from 'node:test'

import { apply } from '../lib/index.js'

const REMOTE_METHODS_KEY = '@deepseek-ai/dsh-typert-protocol/remote-methods'
const SIGNED_OUT = {
  status: 'signed-out',
  attempt: null,
  links: {
    usageUrl: 'https://api.deepseek.com/usage',
    topUpUrl: 'https://api.deepseek.com/top_up',
  },
}

/** Minimal stand-in for the plugin fiber's context. */
function fakeContext() {
  const provided = new Map()
  const deleted = []
  const ctx = {
    provided,
    deleted,
    provide(name, value) {
      assert.equal(provided.has(name), false, `${name} provided twice`)
      provided.set(name, value)
    },
    inject(deps, callback) {
      assert.deepEqual(deps, ['credentials'])
      callback({
        credentials: {
          async deleteRecord(key) {
            deleted.push(key)
          },
        },
      })
    },
    get() {
      return undefined
    },
  }
  return ctx
}

test('publishes a signed-out account service', async () => {
  const ctx = fakeContext()
  apply(ctx)

  const account = ctx.provided.get('deepseekAccount')
  assert.ok(account, 'deepseekAccount is provided')

  assert.deepEqual(await account.getState(), SIGNED_OUT)
  assert.equal(await account.getProfile({}), null)
  assert.equal(await account.getBalance({}), null)
  assert.deepEqual(await account.getNotifications(), { nextPollAfterSeconds: 600, notifications: [] })
  assert.equal(await account.getNotificationContent('id'), null)
  assert.equal(await account.reportNotificationEvent('id'), true)
  assert.equal(await account.hasRunningAccountTasks(), false)
  assert.equal(await account.getUnnotifiedBonuses({}), null)
  assert.equal(await account.ackBonusNotified('id', 'order', {}), false)
  assert.deepEqual(await account.cancelSignIn('id'), SIGNED_OUT)
  assert.deepEqual(await account.signOut({}), SIGNED_OUT)
  assert.equal(await account.getPlatformSession(), null)
  assert.equal(await account.resolveToken('https://api.deepseek.com/anthropic'), undefined)
  assert.equal(await account.rejectToken('token'), undefined)

  const identity = await account.getDeviceIdentity()
  assert.deepEqual(Object.keys(identity), ['osVersion'])
  assert.equal(typeof identity.osVersion, 'string')
})

test('binds the account Remote namespace for the native welcome window', () => {
  const ctx = fakeContext()
  apply(ctx)

  const account = ctx.provided.get('deepseekAccount')
  assert.deepEqual(account.typertRemote, {
    service: account,
    serviceKey: 'deepseekAccount',
    namespace: 'account',
  })

  const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(account), REMOTE_METHODS_KEY)?.value
  assert.equal(descriptor?.version, 1)
  const methods = new Map(descriptor.methods.map((marker) => [marker.exportName ?? marker.method, marker]))
  assert.deepEqual(methods.get('getState'), { method: 'getState', invocation: { kind: 'direct' } })
  assert.deepEqual(methods.get('watch'), {
    method: 'watchState',
    exportName: 'watch',
    mode: 'stream',
    invocation: { kind: 'direct' },
  })
})

test('refuses to start a sign-in', async () => {
  const ctx = fakeContext()
  apply(ctx)

  const account = ctx.provided.get('deepseekAccount')
  await assert.rejects(() => account.startSignIn({}, 'http://127.0.0.1:3080', 'web'), (error) => {
    assert.equal(error.code, 'SIGN_IN_DISABLED')
    return true
  })
})

test('watch yields the signed-out state', async () => {
  const ctx = fakeContext()
  apply(ctx)

  const account = ctx.provided.get('deepseekAccount')
  const seen = []
  for await (const state of account.watch(new AbortController().signal)) seen.push(state)
  assert.deepEqual(seen, [SIGNED_OUT])
})

test('discards a stale grant without touching anything else', async () => {
  const ctx = fakeContext()
  apply(ctx)
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(ctx.deleted, ['deepseek-account-platform/default'])
})
