export type PublicLegalDocumentId = "privacidade" | "termos" | "cookies";

export interface PublicRouteSeoMeta {
  path: string;
  canonicalUrl: string;
  title: string;
  description: string;
}

export interface LegalDocumentMeta extends PublicRouteSeoMeta {
  id: PublicLegalDocumentId;
  heading: string;
  tabLabel: string;
}

export const PUBLIC_CANONICAL_ORIGIN = "https://vita4me.com";

export const PUBLIC_INDEX_ROBOTS_CONTENT =
  "index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1";

export const NOINDEX_ROBOTS_CONTENT = "noindex, nofollow";

export const PUBLIC_HOME_SEO: PublicRouteSeoMeta = {
  path: "/",
  canonicalUrl: "https://vita4me.com/",
  title: "Vita4Me | Organize seus exames e acompanhe sua saúde",
  description:
    "Organize exames laboratoriais, acompanhe indicadores vitais, controle medicamentos e entenda laudos médicos com o apoio da inteligência artificial do Vita4Me.",
};

export const LEGAL_DOCUMENT_META: Record<PublicLegalDocumentId, LegalDocumentMeta> = {
  privacidade: {
    id: "privacidade",
    path: "/privacidade",
    canonicalUrl: "https://vita4me.com/privacidade",
    title: "Política de Privacidade (LGPD) | Vita4Me",
    heading: "Política de Privacidade",
    tabLabel: "Política de Privacidade (LGPD)",
    description:
      "Política de Privacidade e conformidade com a LGPD (Lei nº 13.709/2018) para tratamento de dados pessoais e sensíveis de saúde no Vita4Me.",
  },
  termos: {
    id: "termos",
    path: "/termos",
    canonicalUrl: "https://vita4me.com/termos",
    title: "Termos de Uso | Vita4Me",
    heading: "Termos de Uso",
    tabLabel: "Termos de Uso",
    description:
      "Termos de Uso, isenção de responsabilidade médica, planos, assinaturas e política de uso justo da plataforma Vita4Me.",
  },
  cookies: {
    id: "cookies",
    path: "/cookies",
    canonicalUrl: "https://vita4me.com/cookies",
    title: "Política de Cookies | Vita4Me",
    heading: "Política de Cookies",
    tabLabel: "Política de Cookies",
    description:
      "Política de Cookies, tokens essenciais de autenticação e armazenamento local utilizados pelo Vita4Me.",
  },
};

const PUBLIC_ROUTE_META_BY_PATH: Record<string, PublicRouteSeoMeta> = {
  "/": PUBLIC_HOME_SEO,
  "/privacidade": LEGAL_DOCUMENT_META.privacidade,
  "/termos": LEGAL_DOCUMENT_META.termos,
  "/cookies": LEGAL_DOCUMENT_META.cookies,
};

export function normalizeSeoPathname(pathname: string): string {
  const clean = (pathname || "/").split("?")[0].split("#")[0].trim() || "/";
  if (clean.length > 1 && clean.endsWith("/")) {
    return clean.slice(0, -1);
  }
  return clean;
}

export function getPublicRouteSeoMeta(pathname: string): PublicRouteSeoMeta | null {
  return PUBLIC_ROUTE_META_BY_PATH[normalizeSeoPathname(pathname)] ?? null;
}

export function isPublicIndexablePath(pathname: string): boolean {
  return getPublicRouteSeoMeta(pathname) !== null;
}

function isStaticOrTechnicalAssetPath(normalizedPath: string): boolean {
  if (normalizedPath.startsWith("/assets/")) return true;
  const lastSegment = normalizedPath.split("/").pop() || "";
  return lastSegment.includes(".");
}

export function resolveHttpRobotsHeader(pathname: string): string | null {
  const normalized = normalizeSeoPathname(pathname);
  if (
    normalized === "/api" ||
    normalized.startsWith("/api/") ||
    normalized === "/r" ||
    normalized.startsWith("/r/")
  ) {
    return NOINDEX_ROBOTS_CONTENT;
  }
  if (isStaticOrTechnicalAssetPath(normalized)) {
    return null;
  }
  return isPublicIndexablePath(normalized) ? null : NOINDEX_ROBOTS_CONTENT;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeHtmlText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function replaceMetaContent(
  html: string,
  attrName: "name" | "property",
  attrValue: string,
  nextContent: string
): string {
  const escapedContent = escapeHtmlAttr(nextContent);
  const pattern = new RegExp(
    `(<meta\\s+${attrName}=["']${attrValue}["']\\s+content=["'])[^"']*(["']\\s*/?>)`,
    "i"
  );
  return html.replace(pattern, `$1${escapedContent}$2`);
}

/**
 * Ajusta title, canonical, Open Graph, Twitter e robots diretamente no HTML servido
 * pelo Express para evitar duplicidade ou sinais indexáveis em rotas privadas/técnicas.
 */
export function renderHtmlWithRouteSeo(baseHtml: string, pathname: string): string {
  const normalized = normalizeSeoPathname(pathname);
  const publicMeta = getPublicRouteSeoMeta(normalized);

  if (!publicMeta) {
    let noindexHtml = replaceMetaContent(baseHtml, "name", "robots", NOINDEX_ROBOTS_CONTENT);
    // Evita enviar canonical/JSON-LD da landing em páginas privadas, auth ou técnicas com noindex
    noindexHtml = noindexHtml.replace(/<link\s+rel=["']canonical["'][^>]*>\s*/i, "");
    noindexHtml = noindexHtml.replace(
      /<script\s+type=["']application\/ld\+json["']>[\s\S]*?<\/script>\s*/i,
      ""
    );
    return noindexHtml;
  }

  if (publicMeta.path === "/") {
    return baseHtml;
  }

  let html = baseHtml;
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlText(publicMeta.title)}</title>`);
  html = replaceMetaContent(html, "name", "description", publicMeta.description);
  html = html.replace(
    /(<link\s+rel=["']canonical["']\s+href=["'])[^"']*(["']\s*\/?>)/i,
    `$1${escapeHtmlAttr(publicMeta.canonicalUrl)}$2`
  );
  html = replaceMetaContent(html, "property", "og:url", publicMeta.canonicalUrl);
  html = replaceMetaContent(html, "property", "og:title", publicMeta.title);
  html = replaceMetaContent(html, "property", "og:description", publicMeta.description);
  html = replaceMetaContent(html, "name", "twitter:url", publicMeta.canonicalUrl);
  html = replaceMetaContent(html, "name", "twitter:title", publicMeta.title);
  html = replaceMetaContent(html, "name", "twitter:description", publicMeta.description);
  return html;
}

function setHeadTagAttr(selector: string, attrName: "content" | "href", nextValue: string): void {
  if (typeof document === "undefined") return;
  const el = document.head.querySelector(selector);
  if (el) {
    el.setAttribute(attrName, nextValue);
  }
}

export function applyClientSeoForPath(pathname: string): void {
  if (typeof document === "undefined") return;

  const normalized = normalizeSeoPathname(pathname);
  const publicMeta = getPublicRouteSeoMeta(normalized);
  const robotsValue = publicMeta ? PUBLIC_INDEX_ROBOTS_CONTENT : NOINDEX_ROBOTS_CONTENT;
  setHeadTagAttr('meta[name="robots"]', "content", robotsValue);

  if (publicMeta && publicMeta.path === "/") {
    document.title = publicMeta.title;
    setHeadTagAttr('meta[name="description"]', "content", publicMeta.description);
    setHeadTagAttr('link[rel="canonical"]', "href", publicMeta.canonicalUrl);
    setHeadTagAttr('meta[property="og:url"]', "content", publicMeta.canonicalUrl);
    setHeadTagAttr('meta[property="og:title"]', "content", publicMeta.title);
    setHeadTagAttr('meta[property="og:description"]', "content", publicMeta.description);
    setHeadTagAttr('meta[name="twitter:url"]', "content", publicMeta.canonicalUrl);
    setHeadTagAttr('meta[name="twitter:title"]', "content", publicMeta.title);
    setHeadTagAttr('meta[name="twitter:description"]', "content", publicMeta.description);
  }
}
