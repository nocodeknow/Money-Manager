import { DurableObject } from "cloudflare:workers";
import { notifyHermesPending, type HermesPendingPayload, type HermesWebhookEnv } from "./hermes-webhook";

const DEFAULT_DEBOUNCE_SECONDS = 60;
const PENDING_STORAGE_KEY = "pending";

interface DebouncedPendingState {
  source: string;
  eventId: string | null;
  pendingCount: number;
}

export interface HermesDebouncerEnv extends HermesWebhookEnv {
  HERMES_DEBOUNCE_SECONDS?: string;
}

function readDebounceMs(rawSeconds?: string): number {
  const parsed = rawSeconds ? Number(rawSeconds) : NaN;
  const seconds = Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_DEBOUNCE_SECONDS;
  return Math.round(seconds * 1000);
}

/**
 * Coalesces bursts of incoming raw_ingest_events (e.g., 2 SMS + 1 Gmail for a single self-transfer)
 * into a single Hermes wake-up webhook after a 60-second window.
 */
export class HermesDebouncer extends DurableObject<HermesDebouncerEnv> {
  async schedule(payload: HermesPendingPayload): Promise<{ scheduled: boolean }> {
    const existing = await this.ctx.storage.get<DebouncedPendingState>(PENDING_STORAGE_KEY);
    const addedCount = payload.pendingCount ?? 1;
    const nextState: DebouncedPendingState = {
      source: existing && existing.source !== payload.source ? "mixed" : payload.source,
      eventId: payload.eventId ?? existing?.eventId ?? null,
      pendingCount: (existing?.pendingCount ?? 0) + addedCount,
    };
    await this.ctx.storage.put(PENDING_STORAGE_KEY, nextState);

    const existingAlarm = await this.ctx.storage.getAlarm();
    if (existingAlarm === null) {
      await this.ctx.storage.setAlarm(Date.now() + readDebounceMs(this.env.HERMES_DEBOUNCE_SECONDS));
      return { scheduled: true };
    }
    return { scheduled: false };
  }

  async alarm(): Promise<void> {
    const pending = await this.ctx.storage.get<DebouncedPendingState>(PENDING_STORAGE_KEY);
    await this.ctx.storage.delete(PENDING_STORAGE_KEY);
    if (!pending) return;

    await notifyHermesPending(this.env, {
      source: pending.source,
      eventId: pending.eventId,
      pendingCount: pending.pendingCount,
    });
  }
}
