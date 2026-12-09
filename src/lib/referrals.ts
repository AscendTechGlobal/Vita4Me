import { trackEvent } from "../analytics/analytics";
import { getActiveUtmContext } from "../analytics/attribution";
import { getAuthHeaders } from "./apiClient";

const ALLOWED_UTM_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "gclid",
  "fbclid",
  "msclkid",
  "plan",
] as const;

export function buildPreservedUtmQueryString(search: string): string {
  const input = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const out = new URLSearchParams();
  for (const key of ALLOWED_UTM_KEYS) {
    const val = input.get(key);
    if (val && val.trim() && !val.includes("@")) {
      out.set(key, val.trim().slice(0, 150));
    }
  }
  const str = out.toString();
  return str ? `?${str}` : "";
}

export async function captureReferralCodeFromClient(params: {
  code: string;
  search?: string;
  landingPath?: string;
}): Promise<{ valid: boolean; activeCode: string | null; partnerType: string | null }> {
  const cleanCode = params.code.trim().toUpperCase();
  if (!cleanCode) return { valid: false, activeCode: null, partnerType: null };

  const searchParams = new URLSearchParams(
    (params.search || "").startsWith("?") ? (params.search || "").slice(1) : params.search || ""
  );
  const utms = {
    utm_source: searchParams.get("utm_source") || undefined,
    utm_medium: searchParams.get("utm_medium") || undefined,
    utm_campaign: searchParams.get("utm_campaign") || undefined,
    utm_content: searchParams.get("utm_content") || undefined,
    utm_term: searchParams.get("utm_term") || undefined,
  };

  try {
    const res = await fetch("/api/referrals/capture", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        code: cleanCode,
        utms,
        landingPath: params.landingPath || "/",
      }),
    });
    if (!res.ok) return { valid: false, activeCode: null, partnerType: null };
    const data = (await res.json().catch(() => ({}))) as {
      valid?: boolean;
      activeCode?: string | null;
      partnerType?: string | null;
    };

    if (data.valid && data.activeCode) {
      trackEvent("referral_visit", {
        referral_code: data.activeCode,
        partner_type: data.partnerType || undefined,
        attribution_model: "first_referrer_wins",
        source_surface: "landing",
      });
    }

    return {
      valid: Boolean(data.valid),
      activeCode: data.activeCode || null,
      partnerType: data.partnerType || null,
    };
  } catch {
    return { valid: false, activeCode: null, partnerType: null };
  }
}

export async function bindAuthenticatedReferralFromCookie(): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    const headers = await getAuthHeaders();
    if (!headers.Authorization) return;
    const utms = getActiveUtmContext();
    const res = await fetch("/api/referrals/bind", {
      method: "POST",
      headers,
      credentials: "same-origin",
      body: JSON.stringify({ utms }),
    });
    if (!res.ok) return;
    const data = (await res.json().catch(() => ({}))) as {
      attributed?: boolean;
      alreadyBound?: boolean;
      referralCode?: string | null;
    };
    if (data.attributed && !data.alreadyBound && data.referralCode) {
      trackEvent("referral_signup", {
        referral_code: data.referralCode,
        attribution_model: "first_referrer_wins",
        provider: "google",
      });
    }
  } catch {
    // Silencioso
  }
}

export async function notifyReferralCheckoutStarted(params: {
  plan_tier: "individual" | "family";
  provider: "stripe" | "asaas";
}): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    const headers = await getAuthHeaders();
    if (!headers.Authorization) return;
    const res = await fetch("/api/referrals/checkout-started", {
      method: "POST",
      headers,
      credentials: "same-origin",
    });
    if (!res.ok) return;
    const data = (await res.json().catch(() => ({}))) as {
      hasReferral?: boolean;
      referralCode?: string;
      partnerType?: string;
    };
    if (data.hasReferral && data.referralCode) {
      trackEvent("referral_checkout_started", {
        referral_code: data.referralCode,
        partner_type: data.partnerType || undefined,
        attribution_model: "first_referrer_wins",
        plan_tier: params.plan_tier,
        provider: params.provider,
      });
    }
  } catch {
    // Silencioso
  }
}
