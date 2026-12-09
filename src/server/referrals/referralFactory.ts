import type { SupabaseClient } from "@supabase/supabase-js";
import { recordProductAnalyticsEvent } from "../analytics/analyticsService.js";
import { SupabaseReferralRepo } from "./referralRepo.js";
import { ReferralService } from "./referralService.js";

const serviceCache = new WeakMap<SupabaseClient, ReferralService>();

export function getServerReferralService(
  supabaseAdmin: SupabaseClient | null
): ReferralService | null {
  if (!supabaseAdmin) return null;
  const cached = serviceCache.get(supabaseAdmin);
  if (cached) return cached;

  const repo = new SupabaseReferralRepo(supabaseAdmin);
  const service = new ReferralService(repo, {
    onAnalyticsEvent: async ({ userId, eventName, properties, eventId, source }) => {
      await recordProductAnalyticsEvent(supabaseAdmin, {
        userId,
        eventName,
        properties,
        eventId,
        source,
      });
    },
  });
  serviceCache.set(supabaseAdmin, service);
  return service;
}
