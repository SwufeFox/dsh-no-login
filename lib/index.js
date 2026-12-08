/**
 * Host half of the `dsh-no-login` bundle.
 *
 * The bundle's patch disables every shipped account row, so nothing can start a
 * browser OAuth attempt, no `/oauth/callback` route is registered, the
 * `deepseek-account` model route disappears from the model picker, and the
 * Client bundle that draws the account menu and settings page never loads.
 *
 * This row publishes a dependency-free `deepseekAccount` stand-in that is
 * always signed out. Besides in-process consumers such as product telemetry,
 * DSH 0.2.2's native welcome window reads `account/getState` through the Host
 * Gateway before opening any Client UI, so the stand-in also publishes the
 * `account` Remote namespace. Without that binding the welcome request gets a
 * non-2xx response and the desktop shell exits on startup.
 */
import { platform, release } from 'node:os'

/** Service name the shipped account packages register and consume. */
const SERVICE = 'deepseekAccount'

/** Wire namespace the shipped account service binds to the Gateway. */
const NAMESPACE = 'account'

/** Descriptor key read by `@deepseek-ai/dsh-typert-protocol`'s `remoteMethods()`. */
const REMOTE_METHODS_KEY = '@deepseek-ai/dsh-typert-protocol/remote-methods'

/** Credential record key the shipped platform provider stores its OAuth grant under. */
const GRANT_KEY = 'deepseek-account-platform/default'

/** The only state this stand-in ever reports. Links satisfy the desktop state decoder. */
function signedOutState() {
  return {
    status: 'signed-out',
    attempt: null,
    links: {
      usageUrl: 'https://api.deepseek.com/usage',
      topUpUrl: 'https://api.deepseek.com/top_up',
    },
  }
}

/** Remote markers in the same shape `Remote()` decorators attach at class definition time. */
const REMOTE_METHODS = [
  'getState',
  'getProfile',
  'getBalance',
  'getNotifications',
  'getNotificationContent',
  'reportNotificationEvent',
  'startSignIn',
  'cancelSignIn',
  'signOut',
  'hasRunningAccountTasks',
].map((method) => ({ method, invocation: { kind: 'direct' } }))
REMOTE_METHODS.push(
  { method: 'watchExpiry', mode: 'stream', invocation: { kind: 'direct' } },
  { method: 'watchState', exportName: 'watch', mode: 'stream', invocation: { kind: 'direct' } },
)

/** Signed-out account service with the same Host/Gateway surface as the shipped one. */
class SignedOutAccount {
  constructor() {
    this.typertRemote = Object.freeze({
      service: this,
      serviceKey: SERVICE,
      namespace: NAMESPACE,
    })
  }

  async getState() {
    return signedOutState()
  }

  async getProfile() {
    return null
  }

  async getBalance() {
    return null
  }

  async getNotifications() {
    return { nextPollAfterSeconds: 600, notifications: [] }
  }

  async getNotificationContent() {
    return null
  }

  async reportNotificationEvent() {
    return true
  }

  async startSignIn() {
    const error = new Error('DeepSeek sign-in is disabled: the dsh-no-login bundle removes the account feature.')
    error.code = 'SIGN_IN_DISABLED'
    throw error
  }

  async cancelSignIn() {
    return signedOutState()
  }

  async signOut() {
    return signedOutState()
  }

  async hasRunningAccountTasks() {
    return false
  }

  async *watchExpiry() {}

  async *watchState() {
    yield signedOutState()
  }

  /** Alias used by in-process consumers and tests. */
  async *watch() {
    yield signedOutState()
  }

  async getDeviceIdentity() {
    return { osVersion: `${platform()} ${release()}` }
  }

  async getPlatformSession() {
    return null
  }

  async resolveToken() {
    return undefined
  }

  async rejectToken() {
    return undefined
  }

  async getUnnotifiedBonuses() {
    return null
  }

  async ackBonusNotified() {
    return false
  }
}

Object.defineProperty(SignedOutAccount.prototype, REMOTE_METHODS_KEY, {
  configurable: true,
  value: Object.freeze({ version: 1, methods: Object.freeze(REMOTE_METHODS) }),
})

/** @returns the replacement for the shipped `deepseekAccount` service. */
function createSignedOutAccount() {
  return new SignedOutAccount()
}

/**
 * Delete the OAuth grant an earlier sign-in left behind.
 *
 * Once this bundle is installed no code path can present that grant any more,
 * so keeping a live Platform session token on disk would only widen its
 * exposure. The device record and every API key are left alone.
 *
 * @param ctx - the plugin fiber's context, which supplies the credential store.
 */
function discardStoredGrant(ctx) {
  ctx.inject(['credentials'], (scope) => {
    scope.credentials.deleteRecord(GRANT_KEY).then(
      () => ctx.logger?.info?.('dsh-no-login: discarded a stored DeepSeek account grant'),
      () => undefined,
    )
  })
}

/**
 * Publish the signed-out stand-in and clear the stale grant.
 *
 * @param ctx - the bundle row's context.
 */
export function apply(ctx) {
  ctx.provide(SERVICE, createSignedOutAccount())
  discardStoredGrant(ctx)
}
