import { AsyncLocalStorage } from "node:async_hooks";
import type { Context } from "@deepseek-ai/cordis";
import type {} from "@deepseek-ai/dsh-credentials";
import type { ProviderDescriptor } from "./apply.ts";
import { profileModels, runUntilAvailable, type Runtime, type RunSummary } from "./runtime.ts";

const SAVE_DELAY_MS = 100;
const KEY_SAVE_WINDOW_MS = 5_000;

interface Model {
  pending: boolean;
  // Only the first probe can arm a retry for a Models-page credential save.
  retry?: { ref: string; until: number } | false;
}

/** One observer per injected settings context. The initial pass owns its snapshot. */
export function watchModels(
  ctx: Context,
  runtime: Runtime,
  namespace: string,
  mode: "apply" | "discover",
  report: (summary: RunSummary) => void,
): void {
  const controller = new AbortController();
  const { signal } = controller;
  const known = new Map<string, Map<string, Model>>();
  const active = new Map<string, Set<string>>();
  let busy = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let queued = false;

  // A timer created by a settings listener inherits dsh's HMR transaction.
  // Re-enter the ready context so the follow-up write can open its own.
  const runBatch = AsyncLocalStorage.bind(() => void drain());

  function schedule() {
    queued = true;
    if (busy || signal.aborted) return;
    clearTimeout(timer);
    timer = setTimeout(runBatch, SAVE_DELAY_MS);
  }

  function reconcile(descriptor: ProviderDescriptor, initial = false) {
    const models = profileModels(descriptor);
    for (const [route, entries] of known) {
      for (const id of entries.keys()) {
        if (models.get(route)?.has(id)) continue;
        entries.delete(id);
        active.get(route)?.delete(id);
      }
      if (!entries.size) known.delete(route);
    }
    let added = false;
    for (const [route, ids] of models) {
      const entries = known.get(route) ?? new Map<string, Model>();
      for (const id of ids) {
        if (entries.has(id)) continue;
        entries.set(id, { pending: !initial });
        added = true;
      }
      known.set(route, entries);
    }
    if (added && !initial) schedule();
  }

  function onProbe(route: string, ref: string) {
    for (const id of active.get(route) ?? []) {
      const model = known.get(route)?.get(id);
      if (model && model.retry === undefined) {
        model.retry = { ref, until: Date.now() + KEY_SAVE_WINDOW_MS };
      }
    }
  }

  function finish() {
    active.clear();
    busy = false;
    if (queued && !signal.aborted) schedule();
  }

  async function drain() {
    if (signal.aborted) return;
    queued = false;
    busy = true;
    for (const [route, entries] of known) {
      const ids = new Set<string>();
      for (const [id, model] of entries) {
        if (!model.pending) continue;
        model.pending = false;
        ids.add(id);
      }
      if (ids.size) active.set(route, ids);
    }
    try {
      if (!active.size) return;
      const summary = await runtime.run(mode, signal, { targets: active, onProbe });
      if (!signal.aborted) report(summary);
    } catch (error) {
      if (!signal.aborted)
        ctx.logger.warn(`reasoning-efforts: model update failed: ${String(error)}`);
    } finally {
      finish();
    }
  }

  ctx.effect(
    () => () => {
      clearTimeout(timer);
      controller.abort();
    },
    "stop reasoning-efforts discovery",
  );

  // describe() itself emits document-updated while assembling the descriptors.
  ctx.on("settings/document-updated", (ns) => {
    if (ns !== namespace) return;
    queueMicrotask(() => {
      if (signal.aborted) return;
      try {
        const descriptor = ctx.settings.describe().find((entry) => entry.ns === namespace);
        if (descriptor && ctx.settings.writable) reconcile(descriptor);
      } catch (error) {
        ctx.logger.warn(`reasoning-efforts: settings read failed: ${String(error)}`);
      }
    });
  });
  if (mode === "discover") {
    ctx.on("credentials/reference-updated", (ref) => {
      for (const entries of known.values()) {
        for (const model of entries.values()) {
          if (!model.retry || model.retry.ref !== ref || Date.now() > model.retry.until) continue;
          model.retry = false;
          model.pending = true;
          schedule();
        }
      }
    });
  }

  void runUntilAvailable(runtime, mode, {
    signal,
    automatic: { onStart: (descriptor) => reconcile(descriptor, true) },
  }).then((outcome) => {
    if (signal.aborted) return;
    if (outcome.error !== undefined)
      ctx.logger.warn(`reasoning-efforts: the load-time pass failed: ${String(outcome.error)}`);
    if (outcome.summary) report(outcome.summary);
    finish();
  });
}
