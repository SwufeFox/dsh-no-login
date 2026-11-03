/**
 * Host half of the `dsh-no-login` bundle.
 *
 * The bundle's patch disables every shipped account row, so nothing can start a
 * browser OAuth attempt, no `/oauth/callback` route is registered, the
 * `deepseek-account` model route disappears from the model picker, and the
 * Client bundle that draws the account menu and settings page never loads.
 *
 * This row exists for one reason: unrelated Host consumers hard-inject the
 * `deepseekAccount` service. Product telemetry is one of them — it reads
 * `getDeviceIdentity()` for every event. Dropping the service outright would
 * leave those plugins permanently inactive, so this row publishes a
 * dependency-free stand-in that is always signed out.
 */
import { platform, release } from 'node:os'

/** Service name the shipped account packages register and consume. */
const SERVICE = 'deepseekAccount'

/** Credential record key the shipped platform provider stores its OAuth grant under. */
const GRANT_KEY = 'deepseek-account-platform/default'

/** The only state this stand-in ever reports. */
function signedOutState() {
  return { status: 'signed-out', attempt: null, links: {} }
}

/**
 * Build the replacement for `@deepseek-ai/dsh-deepseek-account-platform`.
 *
 * Read paths answer "signed out" instead of performing a network request, and
 * the one mutating entry point refuses, so a caller that somehow still reaches
 * it cannot start an authorization attempt.
 *
 * @returns an object with the account service's methods and no Host dependencies.
 */
function createSignedOutAccount() {
  return {
    getState: async () => signedOutState(),
    getProfile: async () => null,
    getBalance: async () => null,
    getUnnotifiedBonuses: async () => null,
    ackBonusNotified: async () => false,
    startSignIn: async () => {
      const error = new Error('DeepSeek sign-in is disabled: the dsh-no-login bundle removes the account feature.')
      error.code = 'SIGN_IN_DISABLED'
      throw error
    },
    cancelSignIn: async () => signedOutState(),
    signOut: async () => signedOutState(),
    async *watch() {
      yield signedOutState()
    },
    getDeviceIdentity: async () => ({ osVersion: `${platform()} ${release()}` }),
    getPlatformSession: async () => null,
    resolveToken: async () => undefined,
    rejectToken: async () => undefined,
  }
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
