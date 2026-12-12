import type { ExtensionContext, ProviderConfig } from "@earendil-works/pi-coding-agent";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";

// Pi loads every extension graph with a fresh module cache, including the
// replacement created by /reload while a child session is still alive. Ownership
// has to live outside that graph. A factory can also run and never start a
// session, so a claim counts only after its registration is flushed onto a runtime.
const CLAIMS = Symbol.for("@indexyz/pi-provider-sub2api/provider-claims");
const REGISTER_HOOK = Symbol.for("@indexyz/pi-provider-sub2api/register-hook");
const REGISTRATION_CLAIM = Symbol.for("@indexyz/pi-provider-sub2api/registration-claim");

interface ProviderClaim {
  readonly providers: ReadonlySet<string>;
  runtime?: object;
}

type ClaimHost = typeof globalThis & {
  [CLAIMS]?: Set<ProviderClaim>;
  [REGISTER_HOOK]?: true;
};

const claimHost = globalThis as ClaimHost;
const claims = () => (claimHost[CLAIMS] ??= new Set());

function forgetUnboundClaims(except: ProviderClaim | undefined) {
  const live = claims();
  for (const other of live) {
    if (other !== except && other.runtime === undefined) live.delete(other);
  }
}

// The host flushes queued registrations by calling ModelRuntime.registerProvider.
// That is the first moment a load is attached to a runtime; a factory that never
// reaches it must not keep a relay alive for anyone else.
function ensureRegisterHook() {
  if (claimHost[REGISTER_HOOK]) return;
  claimHost[REGISTER_HOOK] = true;
  const original = ModelRuntime.prototype.registerProvider;
  ModelRuntime.prototype.registerProvider = function (
    this: ModelRuntime,
    ...args: Parameters<ModelRuntime["registerProvider"]>
  ) {
    const config = args[1];
    const claim =
      config && typeof config === "object"
        ? (config as { [REGISTRATION_CLAIM]?: ProviderClaim })[REGISTRATION_CLAIM]
        : undefined;
    if (claim) bindProviderClaim(claim, this);
    return original.apply(this, args);
  };
}

export function claimProviders(providers: readonly string[]): ProviderClaim {
  ensureRegisterHook();
  const claim: ProviderClaim = { providers: new Set(providers) };
  claims().add(claim);
  return claim;
}

export function attachRegistrationClaim(config: ProviderConfig, claim: ProviderClaim) {
  Object.defineProperty(config, REGISTRATION_CLAIM, { value: claim });
}

// Session start repeats the bind for a host that flushed registrations without
// going through ModelRuntime.registerProvider.
export function bindProviderClaim(claim: ProviderClaim, runtime: object | undefined) {
  if (runtime !== undefined && claim.runtime === undefined) claim.runtime = runtime;
  if (claim.runtime === undefined) return;
  forgetUnboundClaims(claim);
  claims().add(claim);
}

export function modelRuntimeOf(ctx: ExtensionContext): object | undefined {
  // The facade types `runtime` private. That object is the ModelRuntime child
  // sessions share; each session wraps it in its own registry.
  const registry: object = ctx.modelRegistry;
  if (!("runtime" in registry)) return undefined;
  const { runtime } = registry;
  return typeof runtime === "object" && runtime !== null ? runtime : undefined;
}

// Providers no other live instance still holds on this runtime. A second
// shutdown is a no-op so the handler can run again. Claims that never reached
// a runtime are dropped here so a discovery load cannot outlive the process.
export function releaseProviderClaim(
  claim: ProviderClaim,
  runtime: object | undefined,
): readonly string[] {
  bindProviderClaim(claim, runtime);
  const live = claims();
  forgetUnboundClaims(claim);
  if (!live.delete(claim)) return [];

  const relevant: ProviderClaim[] = [];
  for (const other of live) {
    if (other.runtime !== undefined && (runtime === undefined || other.runtime === runtime)) {
      relevant.push(other);
    }
  }
  const unregister: string[] = [];
  for (const provider of claim.providers) {
    if (!relevant.some((other) => other.providers.has(provider))) unregister.push(provider);
  }
  return unregister;
}
