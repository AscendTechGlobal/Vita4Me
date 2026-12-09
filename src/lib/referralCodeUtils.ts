export const OFFICIAL_REFERRAL_BASE_URL = "https://vita4me.com/r";
export const REFERRAL_CODE_REGEX = /^[A-Z0-9][A-Z0-9_-]{1,31}$/;

/**
 * Códigos reservados: marca própria, rotas do sistema e termos administrativos/enganosos.
 */
export const RESERVED_REFERRAL_CODES = new Set<string>([
  // Marca / oficiais / termos enganosos
  "VITA4ME",
  "VITA4ME_OFICIAL",
  "VITA4MEOFICIAL",
  "OFICIAL",
  "OFFICIAL",
  "SUPORTE",
  "SUPPORT",
  "ATENDIMENTO",
  "CONTATO",
  "COMERCIAL",
  "FINANCEIRO",
  "VENDAS",
  "SEGURANCA",
  "PRIVACIDADE",
  "LGPD",
  "TERMOS",
  "COOKIES",
  "CHECKOUT",
  "BILLING",
  "PAGAMENTO",
  "STRIPE",
  "ASAAS",
  "PRICING",
  "PLANOS",
  "TRIAL",
  "GRATIS",
  "FREE",
  "DESCONTO",
  "CUPOM",
  "COUPON",
  "PROMO",
  // Rotas do sistema & autenticação
  "APP",
  "LOGIN",
  "CADASTRO",
  "SIGNUP",
  "REGISTER",
  "AUTH",
  "CALLBACK",
  "CONFIRM",
  "RESET",
  "RESET_PASSWORD",
  "RESET-PASSWORD",
  "OAUTH",
  "API",
  "WEBHOOK",
  "WEBHOOKS",
  "HEALTH",
  "READY",
  "STATUS",
  "ASSETS",
  "STATIC",
  "PUBLIC",
  "EXAMES",
  "INDICADORES",
  "LINHA-DO-TEMPO",
  "MEDICAMENTOS",
  "ROTINA",
  "ASSISTENTE",
  "CONFIGURACOES",
  "DASHBOARD",
  // Termos administrativos / internos
  "ADMIN",
  "ADMINISTRADOR",
  "ADMINISTRATION",
  "SUPERADMIN",
  "SYSADMIN",
  "SYSTEM",
  "ROOT",
  "MODERADOR",
  "MOD",
  "STAFF",
  "EQUIPE",
  "TEAM",
  "NULL",
  "UNDEFINED",
  "PARCEIROS",
  "AFILIADOS",
]);

const SUFFIX_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function stripDiacritics(input: string): string {
  return input.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export function normalizeReferralCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().toUpperCase();
  if (!REFERRAL_CODE_REGEX.test(cleaned)) return null;
  return cleaned;
}

export function sanitizeReferralCodeDraft(raw: string): string {
  return stripDiacritics(raw)
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 32);
}

export function isReservedReferralCode(code: string): boolean {
  const upper = code.trim().toUpperCase();
  if (RESERVED_REFERRAL_CODES.has(upper)) return true;
  if (upper.startsWith("VITA4ME")) return true;
  if (upper === "ADMIN" || upper.startsWith("ADMIN_") || upper.startsWith("ADMIN-")) {
    return true;
  }
  return false;
}

export function validateCustomReferralCode(raw: unknown): {
  valid: boolean;
  code: string | null;
  reason?: "INVALID_FORMAT" | "RESERVED_CODE";
  error?: string;
} {
  const normalized = normalizeReferralCode(raw);
  if (!normalized) {
    return {
      valid: false,
      code: null,
      reason: "INVALID_FORMAT",
      error: "Código inválido. Use de 2 a 32 caracteres seguros: [A-Z0-9_-], iniciando com letra ou número.",
    };
  }
  if (isReservedReferralCode(normalized)) {
    return {
      valid: false,
      code: normalized,
      reason: "RESERVED_CODE",
      error: `O código "${normalized}" é reservado pelo sistema ou marca e não pode ser utilizado.`,
    };
  }
  return { valid: true, code: normalized };
}

function defaultRandomSuffix(length = 3): string {
  const chars: string[] = [];
  const webCrypto = typeof globalThis !== "undefined" ? globalThis.crypto : undefined;
  if (webCrypto && typeof webCrypto.getRandomValues === "function") {
    const buf = new Uint8Array(length);
    webCrypto.getRandomValues(buf);
    for (let i = 0; i < length; i++) {
      chars.push(SUFFIX_ALPHABET[buf[i] % SUFFIX_ALPHABET.length]);
    }
    return chars.join("");
  }
  for (let i = 0; i < length; i++) {
    chars.push(SUFFIX_ALPHABET[Math.floor(Math.random() * SUFFIX_ALPHABET.length)]);
  }
  return chars.join("");
}

export function generateReferralCodeCandidate(
  displayName: string,
  suffixGenerator: () => string = () => defaultRandomSuffix(3)
): string {
  const ascii = stripDiacritics(displayName || "").toUpperCase();
  const compact = ascii.replace(/[^A-Z0-9]/g, "");
  let stem = compact.slice(0, 7);
  if (stem.length < 2) {
    stem = "PARTNER";
  }
  if (isReservedReferralCode(stem) || stem.startsWith("VITA4ME") || stem.startsWith("ADMIN")) {
    stem = `P${stem}`.slice(0, 7);
  }
  const suffix = sanitizeReferralCodeDraft(suffixGenerator()).slice(0, 6) || defaultRandomSuffix(3);
  const candidate = `${stem}${suffix}`.slice(0, 32);
  if (isReservedReferralCode(candidate)) {
    return `PTR${defaultRandomSuffix(4)}`;
  }
  return candidate;
}

export function buildOfficialReferralUrl(code: string): string {
  const normalized = normalizeReferralCode(code);
  if (!normalized) {
    throw new Error("Código inválido para geração de URL oficial de referral.");
  }
  return `${OFFICIAL_REFERRAL_BASE_URL}/${normalized}`;
}
