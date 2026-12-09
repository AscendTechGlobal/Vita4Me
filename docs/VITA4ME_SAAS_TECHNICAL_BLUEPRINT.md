# Vita4Me — SaaS Technical Blueprint

> **Documento Mestre de Engenharia, Arquitetura, Segurança, Billing, Analytics e Produção**  
> **Organização:** Ascend Tech Global  
> **Produto de Referência:** Vita4Me (`https://vita4me.com`)  
> **Versão:** 1.0 • Consolidado em 16 de novembro de 2026  
> **Propósito:** Transformar a arquitetura real, as remediações de segurança e as lições de produção do Vita4Me em um **blueprint técnico reutilizável** para os próximos SaaS da Ascend Tech Global — especialmente o **Origo**.

---

## Convenção de Status e Evidência

Para evitar confusão entre o que está rodando em produção, o que existe apenas no código e o que ainda requer ação operacional, todo o documento utiliza explicitamente os seguintes rótulos:

| Rótulo | Significado |
|---|---|
| **`[IMPLEMENTADO]`** | Existe no código-fonte/infraestrutura do repositório atual. |
| **`[VALIDADO]`** | Comprovado por execução real de build, suíte de testes automatizados, navegador real ou verificação direta em produção. |
| **`[PLANEJADO]`** | Desenhado conceitualmente ou preparado por extensão futura, sem execução ativa no runtime atual. |
| **`[PENDENTE]`** | Depende de etapa operacional manual externa ou configuração de credenciais/painéis fora do código. |
| **`[LEGADO/REMOVIDO]`** | Padrão antigo substituído ou removido do código (ex.: domínio `vita4me.app`, `localStorage` clínico, injeção direta de GA4/Meta Pixel). |

> **Regra de Segurança Documental:** Este documento registra **exclusivamente nomes de variáveis de ambiente e identificadores públicos não secretos** (ex.: ID de container GTM e Measurement ID GA4). Nenhuma chave privada, senha, token, hash de secret ou credencial operacional é exposta aqui.

---

## 1. Arquitetura Final

### 1.1 Visão Geral do Ecossistema Real `[IMPLEMENTADO]` `[VALIDADO]`

O Vita4Me opera como uma aplicação web **Full-Stack monolítica modular em TypeScript**: um servidor Node.js 22 / Express (`dist/server.cjs`) empacotado em container Docker no **Google Cloud Run (`southamerica-east1`)**, responsável tanto por servir o bundle estático da SPA React 19 (compilado pelo Vite 6) quanto por expor a API REST `/api/*`, middlewares de segurança, webhooks financeiros e chamadas server-side de IA.

Todo o tráfego público passa pela borda da **Cloudflare**, que executa proxy reverso e injeta cabeçalho compartilhado via Cloudflare Worker (`vita4me-proxy`) até o Cloud Run. A camada de dados, autenticação e storage privado reside no **Supabase** (PostgreSQL + GoTrue Auth + Storage S3-compatível com RLS estrito).

### 1.2 Diagrama de Arquitetura `[IMPLEMENTADO]`

```mermaid
flowchart TB
  User["Browser do Usuário (React 19 SPA + Vite 6 + Tailwind v4)"]
  CMP["CMP LGPD + Google Consent Mode v2 (default: denied)"]
  DL["window.dataLayer + Attribution First/Last Touch"]

  CF["Cloudflare Edge (DNS, SSL/TLS, CDN, WAF)"]
  CFW["Cloudflare Worker: vita4me-proxy (injeta X-Vita4Me-Edge-Secret)"]

  CR["Google Cloud Run: service vita4me (southamerica-east1, port 8080, node:22-slim)"]
  APP["Express Server dist/server.cjs (Helmet CSP, CORS, Trust Proxy, 6 Rate Limiters)"]
  VAULT["Cofre Local Fallback (data/medical-documents + URL HMAC SHA-256)"]
  REMINDER["Trial Reminder Scheduler (cron / setInterval diário)"]

  SB_AUTH["Supabase Auth (Email/Senha, Google OAuth, Recovery /reset-password)"]
  SB_DB["PostgreSQL + RLS + Triggers Financeiros (profiles, lab_exams, etc.)"]
  SB_STG["Supabase Storage Bucket Privado: medical-documents"]

  GEMINI["Google Gemini 2.5 Flash (@google/genai) — Backend Only"]
  STRIPE["Stripe Live (Checkout USD, Portal, /api/stripe/webhook)"]
  ASAAS["Asaas v3 (Pix/Cartão/Trial BRL, /api/webhooks/asaas)"]
  RESEND["Resend API (E-mails Transacionais & Lembretes)"]

  GTM["Google Tag Manager: GTM-N9WNJPJ5 (carregado pós-consentimento)"]
  GA4["Google Analytics 4: G-SCFN648D6Z (gerenciado via GTM)"]
  META["Meta Pixel (gerenciado via GTM, sem Advanced Matching)"]
  CLARITY["Microsoft Clarity: zeoezbfi2a (fail-closed só rotas públicas)"]

  User --> CMP
  CMP --> DL
  DL -->|"Consent analytics/marketing"| GTM
  GTM --> GA4
  GTM --> META
  CMP -->|"Consent analytics + rota pública permitida"| CLARITY

  User -->|"HTTPS https://vita4me.com"| CF
  CF --> CFW
  CFW -->|"X-Vita4Me-Edge-Secret + CF-Connecting-IP"| CR
  CR --> APP

  APP --> VAULT
  APP --> REMINDER
  APP <-->|"JWT Verification / Admin Service Role"| SB_AUTH
  APP <-->|"Service Role & Scoped RLS"| SB_DB
  APP <-->|"Upload / Signed URL 300s / Delete"| SB_STG
  User <-->|"Signed URL (5 min) / CRUD RLS"| SB_DB
  User <-->|"JWT Login / OAuth / Reset"| SB_AUTH

  APP -->|"OCR & Chat Clínico (server-side)"| GEMINI
  APP <-->|"Checkout USD & Portal"| STRIPE
  STRIPE -->|"Webhook assinado (exempt edge secret)"| APP
  APP <-->|"Checkout Pix/Cartão & Assinatura"| ASAAS
  ASAAS -->|"Webhook tokenizado (exempt edge secret)"| APP
  APP -->|"E-mails HTML"| RESEND
```

### 1.3 Responsabilidade de Cada Componente

| Camada / Componente | Papel na Arquitetura | Status |
|---|---|---|
| **Frontend SPA** (`src/`) | Interface React 19 + React Router 7 (`BrowserRouter`), i18n (`pt`/`en`/`es`), tema claro/escuro, formulários, visualizador de exames, exportação PDF client-side (`jsPDF` + `html2canvas`). Nunca armazena dados clínicos em `localStorage`. | `[IMPLEMENTADO]` `[VALIDADO]` |
| **Backend Express** (`server.ts` → `dist/server.cjs`) | Serve SPA + fallback, aplica Helmet CSP/HSTS/CORS, guarda de borda (`EDGE_SHARED_SECRET`), 6 rate limiters, autenticação JWT via `supabaseAdmin.auth.getUser`, orquestração Gemini, uploads com magic bytes, signed URLs, exclusão consistente, billing e analytics server-side. | `[IMPLEMENTADO]` `[VALIDADO]` |
| **Supabase Auth** | Emissão e validação de JWTs, cadastro com e-mail/senha, login Social Google OAuth, recuperação de senha com `token_hash` / PKCE / hash fragment para `https://vita4me.com/reset-password`. | `[IMPLEMENTADO]` `[VALIDADO]` |
| **Supabase PostgreSQL + RLS** | Armazenamento multi-tenant isolado por `auth.uid() = user_id` e vínculo verificado com `family_members`. Triggers bloqueiam auto-promoção financeira (`protect_profile_financial_fields`) e limite de 5 dependentes (`check_family_member_plan_entitlement`). | `[IMPLEMENTADO]` `[VALIDADO]` |
| **Supabase Storage (`medical-documents`)** | Bucket privado com limite de 15 MB por arquivo e isolamento por prefixo `${userId}/`. Acesso externo apenas via Signed URL temporária de 300 segundos. | `[IMPLEMENTADO]` `[VALIDADO]` |
| **Cofre Local (`data/medical-documents`)** | Espelho local com assinatura HMAC SHA-256 (`/api/exams/view-document`) usado como resiliência caso o upload/assinatura no Supabase Storage oscile. *Nota de escala:* no Cloud Run o disco local do container é efêmero por instância; o Storage cloud é a fonte durável multi-instância. | `[IMPLEMENTADO]` |
| **Cloud Run (`vita4me`, `southamerica-east1`)** | Execução serverless gerenciada (porta `8080`, usuário não-root `vita4me`, imagem `node:22-slim`). Protegido contra acesso direto via `.run.app` quando `EDGE_SHARED_SECRET` está ativo. | `[IMPLEMENTADO]` `[VALIDADO]` |
| **Cloudflare + Worker `vita4me-proxy`** | Terminação TLS no domínio canônico `https://vita4me.com`, proxy reverso e injeção do header `X-Vita4Me-Edge-Secret` *(Worker mantido externamente no painel Cloudflare; código não versionado neste repo)*. | `[IMPLEMENTADO]` `[VALIDADO]` |
| **Google Gemini (`gemini-2.5-flash`)** | OCR/extração estruturada de laudos (PDF/imagem), tradução em linguagem simples, chat contextualizado no prontuário, roteiro de consulta e dica preventiva. Executado 100% no backend. | `[IMPLEMENTADO]` |
| **Stripe** | Gateway internacional em USD (`$9.90`/`$19.90` mensal, 20% OFF anual), 7 dias de trial, Customer Portal e webhook `/api/stripe/webhook` com raw body parser. | `[IMPLEMENTADO]` `[VALIDADO]` |
| **Asaas** | Gateway Brasil (`BRL`: `R$ 29`/`R$ 59` mensal, `R$ 23`/`R$ 47` anual equiv.) via Pix imediato, Cartão nacional e Trial 7 dias agendado para 8º dia + webhook `/api/webhooks/asaas`. | `[IMPLEMENTADO]` |
| **Resend** | Disparo transacional de boas-vindas ao trial, confirmação de assinatura e lembretes automáticos nos dias 5 e 6 do trial. | `[IMPLEMENTADO]` |
| **Analytics / CMP / Tagging** | CMP LGPD próprio + Consent Mode v2 (`denied` por padrão) + GTM `GTM-N9WNJPJ5` gerenciando GA4 (`G-SCFN648D6Z`) e Meta Pixel + Microsoft Clarity (`zeoezbfi2a`) fail-closed em páginas públicas + atribuição first/last touch. | `[IMPLEMENTADO]` `[VALIDADO]` |
| **Observabilidade** (`src/lib/observability.ts`) | Logging estruturado JSON com `X-Request-ID` no backend (zero PII/dados médicos) e captura sanitizada de erros frontend preparada para Sentry (`VITE_SENTRY_DSN` opcional/vazio por padrão). | `[IMPLEMENTADO]` |

---

## 2. Estrutura e Padrões do Projeto

### 2.1 Organização de Diretórios

```text
Vita4Me/
├── index.html                        # Entry HTML SPA + Schema.org JSON-LD + <noscript> GTM
├── package.json                      # Dependências e scripts (Node 22.x, ESM, tsx, Vite 6, esbuild)
├── tsconfig.json / vite.config.ts    # TypeScript check + code-splitting Vite por chunks (vendor-pdf, supabase, react)
├── Dockerfile                        # Multi-stage (builder -> node:22-slim runner non-root), ARGs VITE_*
├── .env.example                      # Contrato de variáveis de ambiente (públicas vs privadas)
├── server.ts                         # Servidor Express único (APIs, segurança, Gemini, Stripe, Storage, SPA fallback)
├── public/                           # PWA icons, manifest, robots.txt, sitemap.xml, llms.txt
├── src/
│   ├── main.tsx / App.tsx            # Boot (initObservability, initAnalytics), Router, SpaRouteTracker, CookieConsentBanner
│   ├── layouts/AppLayout.tsx         # Shell autenticado (/app/*), sync analytics/conversions, data-clarity-mask
│   ├── contexts/                     # AuthContext, ThemeContext, LanguageContext
│   ├── components/                   # Views de produto, modais, páginas legais (/privacidade, /termos, /cookies), Gaveta, AdminProtectedRoute, ReferralAdminView (/admin/partners)
│   ├── lib/                          # Clientes/utilitários frontend (supabase, apiClient, healthStorage, passwordPolicy, stripe/billing, examDocumentUtils, referrals, referralCodeUtils, referralQr)
│   ├── i18n/                         # Dicionários pt / en / es
│   ├── analytics/                    # CMP (consent.ts), eventos/sanitizer (events.ts), atribuição (attribution.ts), orquestrador (analytics.ts), providers (gtm, clarity, googleAds)
│   └── server/
│       ├── analytics/                # analyticsService.ts (upsert first/last touch, dedupe event_id)
│       ├── billing/                  # billingService.ts, asaasClient.ts, trialReminderWorker.ts, types.ts
│       ├── exams/                    # examDeletionService.ts (exclusão consistente Storage <-> DB)
│       ├── referrals/                # types.ts, referralRepo.ts, referralService.ts, referralFactory.ts, referralRoutes.ts
│       └── security/                 # networkSecurity.ts (CORS, Cloudflare CIDR, X-Vita4Me-Edge-Secret, trust proxy)
├── supabase/
│   ├── schema.sql                    # Schema consolidado base
│   ├── templates/confirm_signup.html # Template HTML de confirmação de conta
│   └── migrations/                   # 12 migrations incrementais versionadas cronologicamente
└── tests/                            # 10 suítes (unitárias, integração, billing, referrals, segurança, Chrome headless CMP, produção)
```

### 2.2 Padrões Arquiteturais Reutilizáveis

1. **Single-Bundle Build com Separação Frontend/Backend em TypeScript:**
   - `npm run lint` → `tsc --noEmit` valida tipos de frontend e backend juntos.
   - `npm run build` → `vite build` gera `dist/` estático com chunks isolados (`vendor-pdf`, `vendor-charts`, `vendor-supabase`, `vendor-react`, `vendor-icons`, `vendor-animation`) e `esbuild server.ts --bundle --platform=node --format=cjs --packages=external --outfile=dist/server.cjs` empacota o backend mantendo `node_modules` externos no runtime lean do Docker.
2. **Módulos Puros Testáveis com Injeção de Repositório:**
   - Exemplo exemplar: [examDeletionService.ts](file:///c:/Users/luise/OneDrive/Documentos/Weber/4%20SAAS/Vita4Me/src/server/exams/examDeletionService.ts) define a interface `ExamDeletionRepo`, permitindo testar cross-tenant, path traversal e falha parcial de Storage em memória sem depender de banco ao vivo — e ainda testar E2E real no endpoint `DELETE /api/exams/:examId`.
3. **Política Única Compartilhada Frontend/Backend:**
   - Complexidade de senha centralizada (`validatePasswordPolicy`), sanitização de paths de exame (`sanitizeOwnedExamStoragePath`), sanitização de tracking (`sanitizeTrackingPayload`) e fonte legal única (`LegalDocumentsContent.tsx` compartilhado entre modal e rotas públicas).
4. **Resiliência Não-Bloqueante em Telemetria e Auditoria:**
   - Falhas de analytics (`analyticsService.ts`) ou logs de auditoria nunca quebram fluxos críticos do usuário (login, upload ou pagamento). Em contrapartida, falhas de segurança/consistência (ex.: falha ao remover arquivo médico do Storage em `DELETE /api/exams/:examId`) **abortam explicitamente** a exclusão do banco para impedir falso senso de segurança.

---

## 3. Supabase (Auth, PostgreSQL, RLS, Storage e Recuperação de Senha)

### 3.1 Modelo de Dados e Evolução via Migrations `[IMPLEMENTADO]`

O banco foi estruturado em `supabase/schema.sql` e evoluído por **11 migrations** em `supabase/migrations/`:

1. `20260820_security_hardening.sql` — Reconcilia `plan_tier`, revoga `UPDATE` irrestrito em `profiles` (concedendo apenas colunas clínicas para `authenticated`), cria `protect_profile_financial_fields()`, `stripe_webhook_events`, `consume_ai_credit()`, `delete_user_account()` e bucket `medical-documents`.
2. `20260821_stripe_trial_authority.sql` — Retira créditos gratuitos automáticos na criação do perfil quando o trial passa a exigir checkout Stripe.
3. `20260825_family_plan_enforcement.sql` — Adiciona trigger `tr_check_family_member_plan` impedindo criação de dependentes fora do plano `family` ou acima do limite de **5 membros**.
4. `20260825_fix_auth_user_profile_creation.sql` — Corrige criação automática de `profiles` em `handle_new_user()` com `ON CONFLICT (id) DO UPDATE` e tratamento `EXCEPTION WHEN OTHERS` para nunca abortar o signup do `auth.users`.
5. `20260825_fix_protect_profile_financial_trigger.sql` — Corrige erro PostgreSQL `42P01` trocando `pg_catalog.current_user` por `current_user`.
6. `20260826_enable_7day_trial_system.sql` — Habilita modelo de trial de 7 dias no perfil (`subscription_status = 'trialing'`, `trial_started_at`, `trial_ends_at`, `500` créditos).
7. `20261007_unified_billing_asaas_stripe.sql` — Adiciona `billing_provider`, `billing_customer_id`, `billing_subscription_id` em `profiles` + tabelas `billing_webhook_events` e `billing_transactions`.
8. `20261014_google_auth_and_avatar.sql` — Adiciona `avatar_url` em `profiles` e extrai metadados OpenID (`picture` / `name`) do Google OAuth em `handle_new_user()`.
9. `20261031_asaas_trial_and_reminders.sql` — Adiciona `asaas_customer_id`, `asaas_subscription_id`, `card_last_digits`, `card_brand`, `reminder_5_sent`, `reminder_6_sent` e índice parcial `idx_profiles_trial_reminders`.
10. `20261104_security_audit_remediation.sql` — Alinha colunas clínicas (`lab_exams.status`, `health_records.doctor_name/facility_name`), cria `user_consents` e `security_audit_logs`, endurece policies de RLS validando `family_member_id` contra `family_members`, reescreve `delete_user_account()` e reforça policies no bucket `medical-documents`.
11. `20261116_analytics_attribution_funnel.sql` `[IMPLEMENTADO / PENDENTE APLICAÇÃO REMOTA]` — Cria `user_attribution`, `product_analytics_events` (com índice único parcial `idx_product_analytics_event_id`) e `tracking_consent_logs`, com `SELECT` próprio via RLS e escrita exclusiva `service_role`.
12. `20261116_referral_affiliate_engine.sql` `[IMPLEMENTADO / PENDENTE APLICAÇÃO REMOTA]` — Adiciona `profiles.is_admin` protegido por trigger, cria `referral_partners`, `referral_visits`, `referral_attributions` (`UNIQUE(referred_user_id)`), `referral_payouts`, `referral_commissions` (`UNIQUE(payment_provider, provider_payment_id)`), RLS `service_role` only e função `get_referral_partner_metrics()` para derivar `active_patients_by_partner` e `paid_patients_by_partner` sem expor dados médicos.

> **Documentação dedicada do motor de indicações:** consulte [docs/REFERRAL_AFFILIATE_ENGINE.md](file:///c:/Users/luise/OneDrive/Documentos/Weber/4%20SAAS/Vita4Me/docs/REFERRAL_AFFILIATE_ENGINE.md).
> **Roadmap futuro — Vita4Me Professional `[PLANEJADO]`:** `R$ X/mês OU grátis com Y pacientes ativos` (`X = TBD`, `Y = TBD`, condicionados a conversão, ARPU, MRR por profissional, churn, pacientes médios, margem, CAC e unit economics). Nenhuma regra de gratuidade ou CRM está ativa nesta fase.

### 3.2 Multi-Tenancy, RLS e Proteção de Colunas Financeiras `[IMPLEMENTADO]` `[VALIDADO]`

- **Isolamento padrão em tabelas clínicas (`lab_exams`, `health_indicators`, `medications`, `health_records`, `daily_habits`):**
  - Toda policy exige `auth.uid() = user_id` **e**, quando `family_member_id IS NOT NULL`, executa `EXISTS (SELECT 1 FROM public.family_members fm WHERE fm.id = family_member_id AND fm.user_id = auth.uid())`.
  - Isso impede **IDOR relacional** (usuário B associar seu exame ao `family_member_id` UUID do usuário A).
- **Blindagem contra auto-promoção no cliente (`FIN-01`):**
  - Mesmo que um usuário autenticado possua a `VITE_SUPABASE_ANON_KEY` pública no browser e envie `supabase.from('profiles').update({ plan_tier: 'family', subscription_status: 'active', ai_credits: 99999 })`, duas barreiras barram o ataque:
    1. Grant granular de colunas na role `authenticated`;
    2. Trigger `BEFORE UPDATE` `protect_profile_financial_fields()` que bloqueia (`RAISE EXCEPTION`) qualquer alteração em campos financeiros caso `current_user` não seja `service_role`/`postgres`/`supabase_admin`.

### 3.3 Storage Privado e Signed URLs `[IMPLEMENTADO]` `[VALIDADO]`

- Bucket `medical-documents`: `public = false`, limite `15 MB`, MIME permitido: `application/pdf`, `image/jpeg`, `image/png`, `image/webp`.
- Organização hierárquica obrigatória: `${userId}/exams/exam_${uuid}.${ext}` (validado por `(storage.foldername(name))[1] = (select auth.uid()::text)` no RLS do Supabase Storage e por regex estrita `sanitizeOwnedExamStoragePath()` no backend).
- Nenhuma URL assinada é salva no banco ou em `localStorage`: o campo `lab_exams.file_url` armazena apenas o **storage path relativo**. No momento da visualização/download, o frontend chama `POST /api/exams/signed-url` com `{ examId, mode }`, o backend revalida titularidade no banco e emite URL assinada com TTL de **300 segundos**.

### 3.4 Recuperação de Senha, Google OAuth e Armadilhas de Redirect `[IMPLEMENTADO]` `[VALIDADO]`

- **Site URL e Redirect Allowlist no Supabase Auth:** Devem apontar estritamente para `https://vita4me.com` e `https://vita4me.com/reset-password` (nunca `vita4me.app` ou URL direta `.run.app`).
- **Captura antecipada de recovery (`src/lib/supabase.ts`):**
  - O `GoTrueClient` limpa o fragmento `#access_token=...&type=recovery` da barra de endereço durante o bootstrap do módulo. Se a verificação ficasse apenas em um `useEffect` do React Router, a detecção de `type=recovery` falharia por race condition.
  - Solução: `supabase.ts` lê `window.location.search` e `window.location.hash` **na carga inicial do script** (antes da limpeza pelo cliente) e persiste flag temporária em `sessionStorage` (`markPasswordRecoveryActive()`), além de capturar `error` / `error_code` de link expirado (`otp_expired`).
  - `ResetPasswordView.tsx` trata os 3 modos suportados pelo Supabase: `token_hash` + `type=recovery` via `verifyOtp`, PKCE `?code=...` via `exchangeCodeForSession`, e sessão implicit fragment/`PASSWORD_RECOVERY` event.
  - **Proteção contra bypass:** `ProtectedRoute.tsx` bloqueia entrada em `/app/*` se `isPasswordRecovery || hasActivePasswordRecoveryFlag()` for verdadeiro, redirecionando obrigatoriamente para `/reset-password` até a conclusão da troca + `signOut()`.

### 3.5 Como repetir isso em um novo SaaS

1. Crie `schema.sql` já separando colunas editáveis pelo usuário vs colunas de faturamento/entitlement protegidas por trigger `BEFORE UPDATE` (`service_role` only).
2. Faça `handle_new_user()` idempotente (`ON CONFLICT DO UPDATE`) com fallback de erro não bloqueante e suporte explícito a metadados OpenID (`full_name`/`name`, `avatar_url`/`picture`).
3. Exija políticas RLS em 100% das tabelas desde a migration 001 — e se houver sub-entidades (ex.: workspaces, projetos, dependentes), valide o FK na policy com `EXISTS (...)`.
4. Use sempre buckets **privados** com prefixo `${auth.uid()}/...` e armazene apenas o path relativo no banco, gerando Signed URLs curtas (ex.: 300s) apenas via endpoint autenticado.
5. Implemente captura pré-bootstrap do Supabase Auth para `type=recovery` e bloqueie rotas privadas enquanto o estado de recovery estiver ativo.

---

## 4. Autenticação e Autorização

### 4.1 Fluxo Completo `[IMPLEMENTADO]` `[VALIDADO]`

```text
Usuário
  → Frontend (AuthPageView / AuthModal / ProtectedRoute)
    → Supabase Auth (POST /api/auth/register ou GoTrue Login/OAuth/Recovery)
      → Emissão de JWT (access_token + refresh_token, persistSession: true)
        → Browser envia Authorization: Bearer <JWT> em requisições /api/* (apiClient.ts)
          → Backend Middleware requireAuth: supabaseAdmin.auth.getUser(token) -> req.user.id
            → Middlewares de autorização (requireAiAccess / ownership checks em DB / RLS)
              → Dados isolados retornados
```

### 4.2 Controles Implementados

- **Cadastro (`POST /api/auth/register`):**
  - Valida política única de senha (`validatePasswordPolicy`: mínimo 8 caracteres, maiúscula, minúscula, número e símbolo — A08).
  - Exige no servidor os 3 consentimentos obrigatórios (`termsAccepted`, `privacyAccepted`, `healthDataAccepted` — A03), gravando evidência em `user_consents` com `ip_hash` (SHA-256) e `user_agent`.
  - Detecta duplicidade de e-mail retornando código controlado (`EMAIL_ALREADY_EXISTS`) e usa `supabaseAdmin.auth.admin.createUser` com confirmação configurada.
- **Login & Sessão:** E-mail/senha ou Google OAuth via `signInWithOAuth`. Persistência habilitada com `autoRefreshToken: true`, `persistSession: true` e isolamento de memória por `userId` (`ensureStorageUserScope` em `healthStorage.ts`).
- **Logout & Troca de Conta:** `signOut()` chama `clearAllHealthStorage()` (zera store em RAM e expurga chaves legadas do navegador) antes de encerrar sessão Supabase.
- **Recuperação de Senha:** `resetPasswordForEmail` envia `redirectTo = getPasswordRecoveryRedirectUrl()` (`https://vita4me.com/reset-password`) e exibe sempre mensagem neutra (`NEUTRAL_PASSWORD_RESET_MESSAGE`) para impedir enumeração de contas. Após `updateUserPassword`, força `signOut()` para exigir nova autenticação com a senha nova.
- **Autorização de Negócio (`requireAiAccess`):** Avalia no servidor `profiles.plan_tier` (`individual` | `family`), `subscription_status` (`active` | `trialing` dentro de `trial_ends_at`, ou novo usuário sem `stripe_subscription_id` dentro de 7 dias desde `created_at`). Rejeita com HTTP `402` (`PAYMENT_REQUIRED` / `PLAN_UPGRADE_REQUIRED` / `TRIAL_EXPIRED`) se expirado.

---

## 5. Segurança (Hardening A01–A10 e Rede)

### 5.1 Controles de Borda, Cabeçalhos e Rede `[IMPLEMENTADO]` `[VALIDADO]`

| Controle | Implementação Real (`server.ts` + `networkSecurity.ts`) | Por que foi necessário / Bug prevenido |
|---|---|---|
| **CSP (`Helmet`)** | `default-src 'self'`; `base-uri 'self'`; `frame-ancestors 'none'`; `object-src 'none'`; `script-src 'self' https://js.stripe.com https://www.googletagmanager.com https://www.google-analytics.com https://connect.facebook.net https://www.clarity.ms https://scripts.clarity.ms` (**sem `'unsafe-inline'`**). | Previne XSS injetado em HTML/JS. Exigiu que GTM e Clarity fossem carregados por script tag externa via DOM (não snippet inline em `<head>`). |
| **HSTS & Clickjacking** | HSTS (`max-age=31536000; includeSubDomains; preload` em produção) + `X-Frame-Options: DENY` + `frame-ancestors 'none'`. | Impede downgrade HTTPS e ataques de clickjacking em iframes terceiros. |
| **Outros Headers** | `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=(), usb=(), interest-cohort=(), payment=(self "https://js.stripe.com")`, `app.disable("x-powered-by")`. | Reduz superfície de ataque no browser e oculta stack Express. |
| **CORS Estrito** | **Separação em 3 perfis:** (1) Assets estáticos públicos com `ACAO: *` sem credentials; (2) `/api/*` validando `isAllowedOrigin()` apenas HTTPS para `vita4me.com`, `www.vita4me.com` e `APP_URL`/`CORS_ALLOWED_ORIGINS` em produção — negando com `403 CORS_ORIGIN_DENIED` origens não autorizadas (`vita4me.app`, wildcards, etc.); (3) Páginas HTML sem `ACAO: *` + `ACAC: true`. | Evita vulnerabilidade crítica `Access-Control-Allow-Origin: *` combinada com `Access-Control-Allow-Credentials: true` e bloqueia bypass de API por origens antigas/externas. |
| **Trust Proxy & IP Real** | `app.set("trust proxy", 1)` apenas para a borda GFE do Cloud Run + `resolveTrustedClientIp()` em `networkSecurity.ts`. Só confia em `CF-Connecting-IP` (ou 2º hop proxy) se o peer imediato pertencer aos CIDRs oficiais IPv4/IPv6 da Cloudflare **e** (em produção com `EDGE_SHARED_SECRET`) o header `X-Vita4Me-Edge-Secret` for válido. | Impede atacante direto de forjar `X-Forwarded-For` ou `CF-Connecting-IP` para burlar rate limit. |
| **Edge Origin Guard** | Middleware verifica `X-Vita4Me-Edge-Secret` com SHA-256 + `crypto.timingSafeEqual`. Isenta apenas `/health`, `/ready`, `/api/health`, `/api/ready` e webhooks Stripe/Asaas **quando não há tentativa explícita de spoof do header**. | Bloqueia acesso direto via hostname `*.run.app` que tentaria contornar WAF e regras Cloudflare. |
| **Rate Limiting (6 tiers)** | `generalLimiter` (300/15m IP), `authLimiter` (15/15m IP), `stripeLimiter` (30/15m User/IP), `examsLimiter` (120/15m User/IP), `aiIpLimiter` (35/10m IP pré-auth), `aiUserLimiter` (25/10m por `req.user.id` pós-auth — Fair Use real). Webhooks isentos para evitar throttling de retries dos gateways. | Evita brute force, enumeração de contas, flood de chamadas Gemini caras e abuso de endpoints de Signed URL. |
| **Upload & Magic Bytes** | Validação em 5 camadas: extensão proibida (`.svg`, `.html`, `.js`, etc.) → Data-URI MIME → sintaxe Base64 & limite 15 MB → `detectRealMimeType(buffer)` (assinatura binária `%PDF-` + marcador `%%EOF` no final contra PDF truncado; JPEG `FFD8FF`; PNG + `IHDR`; WebP `RIFF....WEBP`) → consistência MIME/extensão. Nome final gerado no servidor (`exam_${uuid}.${ext}`). | Bloqueia XSS via SVG mascarado, polyglots, path traversal no nome do arquivo e uploads corrompidos que quebrariam OCR/Gaveta. |
| **Dados Clínicos em Memória** | Remediação A01: remoção total de persistência clínica em `localStorage`/`sessionStorage`; uso de memória RAM volátil (`memoryStore`) + `purgeLegacyClinicalStorage()`. | Elimina vazamento de laudos, medicações e exames em computadores compartilhados ou extensões maliciosas. |
| **Dependências (`npm audit`)** | Zero vulnerabilidades críticas, altas ou moderadas (`0 vulnerabilities` em produção e dev após hardening na PR #4). | Mitiga CVEs transitivas (Vite, Express/body-parser/qs, DOMPurify, etc.). |
| **Logs & Sanitização** | Logs JSON com `request_id`, rota, status e latência sem e-mail, CPF, laudos ou tokens. | Evita vazamento acidental de PHI/PII nos logs do Cloud Logging. |

### 5.2 Security Checklist para Novos SaaS (Critérios GO / NO-GO)

- [x] **NO-GO se houver `'unsafe-inline'` em `script-src`** da CSP em produção.
- [x] **NO-GO se CORS combinar `*` com `Access-Control-Allow-Credentials: true`** ou aceitar origens não listadas / HTTP puro em produção.
- [x] **NO-GO se existir tabela com dados de usuário sem RLS** ou sem verificação de ownership de sub-entidades (`EXISTS`).
- [x] **NO-GO se campos de plano/crédito/assinatura** puderem ser alterados por JWT do usuário via cliente Supabase (`ANON_KEY`).
- [x] **NO-GO se buckets com arquivos privados forem públicos** ou se URLs assinadas forem persistidas em banco/storage em vez de geradas sob demanda com TTL curto.
- [x] **NO-GO se upload aceitar arquivo apenas por `Content-Type` ou extensão** sem validar assinatura binária (magic bytes) e anti-SVG.
- [x] **NO-GO se `express.json()` rodar antes da rota de webhook com validação HMAC raw** (ex.: Stripe).
- [x] **NO-GO se `CF-Connecting-IP` / `X-Forwarded-For` for aceito sem validar IP de origem proxy ou `EDGE_SHARED_SECRET`**.
- [x] **NO-GO se houver qualquer dado sensível de negócio em `localStorage`**.
- [x] **NO-GO se `npm audit --omit=dev` acusar vulnerabilidade Critical/High alcançável**.

---

## 6. Cloudflare + Cloud Run (Padrão de Borda e Origem)

### 6.1 Topologia Recomendada e Funcionamento `[IMPLEMENTADO]` `[VALIDADO]`

```text
Internet
  → Cloudflare DNS/WAF (vita4me.com / www.vita4me.com, SSL Full Strict)
    → Cloudflare Worker (vita4me-proxy): injeta X-Vita4Me-Edge-Secret
      → Cloud Run GFE + Serviço Vita4Me (HTTPS)
        → Express Edge Guard + resolveTrustedClientIp() + App
```

### 6.2 Decisões Críticas

- **Por que não deixar `.run.app` aberto como bypass:** Se um atacante descobrir a URL direta `*.a.run.app`, pode contornar Rate Limit WAF/Cloudflare, forjar cabeçalhos `CF-Connecting-IP` e direcionar tráfego DDoS diretamente ao container faturado. O guard `EDGE_SHARED_SECRET` responde `403 ORIGIN_EDGE_AUTH_REQUIRED` a qualquer requisição direta sem o segredo válido.
- **Por que não fechar 100% do ingresso do Cloud Run para "Internal only" sem Load Balancer:** No arranjo leve sem Google Cloud HTTP(S) Load Balancer dedicado (custo mensal fixo de LB), o Cloud Run fica acessível publicamente para o Worker e os health probes da infraestrutura, mas protegido na camada Express pelo segredo timing-safe `X-Vita4Me-Edge-Secret`. *(Limitação reconhecida: se houver tráfego volumétrico direto, o container ainda processa o `403` antes de responder; para escala maior ou isolamento de rede total, evoluir para GCP Load Balancer + Cloud Armor ou Cloudflare Tunnel).*
- **Exceções de webhooks e health checks (`isEdgeOriginProtectedRouteExempt`):**
  - `GET /health`, `GET /ready`, `GET /api/health`, `GET /api/ready` permanecem acessíveis para probes internos do Cloud Run/uptime quando **não** há header `X-Vita4Me-Edge-Secret` spoofing.
  - `POST /api/stripe/webhook` e `POST /api/webhooks/asaas` permanecem acessíveis caso os gateways enviem notificações diretamente à origem ou pelo domínio principal — protegidos por assinatura criptográfica (`stripe-signature`) e token (`asaas-access-token`). **Nota de produção recomendada:** apontar webhooks sempre para `https://vita4me.com/api/...` com regra na Cloudflare que não bloqueie User-Agents/POSTs legítimos da Stripe e Asaas.
- **Interferência observada da borda Cloudflare:** Durante o smoke test real em `https://vita4me.com`, observou-se que a Cloudflare injeta automaticamente `<script src="https://static.cloudflareinsights.com/beacon.min.js/...">` (Cloudflare Web Analytics); nossa CSP estrita bloqueou corretamente esse script não autorizado no `script-src-elem`. Em novos projetos, desative "Cloudflare Web Analytics" automático no painel Cloudflare se já houver GTM/GA4 gerenciado com consentimento.

### 6.3 Receita Recomendada para Próximos SaaS

1. Configurar domínio na Cloudflare com SSL `Full (Strict)` + regra redirecionando `www` para apex (ou vice-versa).
2. Criar Worker proxy simples injetando `X-<App>-Edge-Secret` armazenado em Worker Secret + Cloud Run Env/Secret Manager.
3. Desabilitar Cloudflare Rocket Loader e Cloudflare Web Analytics automático (evita conflito com Vite ESM + CSP + Consent Mode).
4. Copiar `networkSecurity.ts` parametrizando `OFFICIAL_PROD_HOSTS`, nomes do header de borda e rotas isentas.
5. Em SaaS com exigência de zero tráfego `.run.app` sequer alcançando o container, considerar Cloud Run Ingress = `Internal and Cloud Load Balancing` ou Cloudflare Tunnel (`cloudflared`).

---

## 7. Billing (Stripe + Asaas)

### 7.1 Arquitetura Dual de Pagamentos `[IMPLEMENTADO]`

O Vita4Me usa um `BillingService` unificado (`src/server/billing/billingService.ts`) e roteamento geográfico explícito selecionado pelo usuário no frontend (`BillingModal.tsx` e `LandingPageView.tsx`):
- **Brasil (`BRL`):** **Asaas v3** — Pix instantâneo, Cartão de Crédito nacional e Trial de 7 dias com cartão pré-validado (cobrança agendada para o 8º dia via `subscribeAsaasTrial`).
- **Exterior (`USD`):** **Stripe** — Checkout Session em modo `subscription` com `trial_period_days: 7` + Customer Portal.

### 7.2 Tabela Oficial de Preços e Divergências Encontradas `[IMPLEMENTADO]`

| Plano | Mensal (BRL) | Anual Equivalente / Total (BRL) | Mensal (USD) | Anual Equivalente / Total (USD) | Trial | Créditos DB / Limite Familiar |
|---|---|---|---|---|---|---|
| **Individual** | **R$ 29/mês** | **R$ 23/mês** (R$ 276/ano) | **US$ 9,90/mês** | **US$ 7,90/mês** (US$ 94,80/ano) | 7 dias grátis | `ai_credits`: `500` • 1 perfil |
| **Família** | **R$ 59/mês** | **R$ 47/mês** (R$ 564/ano) | **US$ 19,90/mês** | **US$ 14,90/mês** (US$ 178,80/ano) | 7 dias grátis | `ai_credits`: `9999` • Até 5 perfis |

> **Consistência Validada:** Documentos antigos continham referências históricas a `R$ 19/R$ 35` ou `R$ 29,90/R$ 59,90`, mas já foram marcados como `[LEGACY / OUTDATED]` e o JSON-LD do `index.html` foi alinhado. A **única fonte da verdade em código** é `BILLING_PLANS` (`src/server/billing/types.ts`), `HEALTH_PRICING_PLANS` (`src/lib/stripe.ts` e `src/lib/billing.ts`) e `/api/stripe/create-checkout` (`server.ts`): **R$ 29/R$ 59 (BRL)** e **US$ 9,90/US$ 19,90 (USD)** com **7 dias grátis**.

### 7.3 Stripe — Implementação e Cuidados `[IMPLEMENTADO]` `[VALIDADO]`

- **Endpoint Webhook:** `https://vita4me.com/api/stripe/webhook`
- **Ordem de Parser (Crítica):** `app.post("/api/stripe/webhook", express.raw({ type: "application/json" }), ...)` é registrado na linha 314 do `server.ts`, **antes** de `app.use(express.json({ limit: "15mb" }))` (linha 600). Se `express.json()` rodar antes, `stripe.webhooks.constructEvent(req.body, sig, webhookSecret)` falha na verificação criptográfica HMAC.
- **Eventos Tratados:**
  - `checkout.session.completed` → Atualiza `plan_tier`, `subscription_status` (`trialing` se `payment_status === 'no_payment_required'`, senão `active`), `stripe_customer_id`, `stripe_subscription_id`, `ai_credits`, registra conversão analítica (`trial_started` ou `subscription_started` com `event_id: stripe:${event.id}`) e dispara e-mail Resend de boas-vindas ao trial.
  - `customer.subscription.created` / `updated` → Sincroniza status (`active`, `trialing`, `past_due`, `canceled`, `inactive`).
  - `customer.subscription.deleted` → Marca `canceled` e registra `subscription_cancelled`.
  - `invoice.payment_succeeded` → Garante status `active`, renova créditos (`9999` ou `500`), registra `subscription_started` e envia confirmação por e-mail.
  - `invoice.payment_failed` → Marca `past_due`.
- **Idempotência:** Verificada via `stripe_webhook_events` (`status = 'processed'` ignora retries; erros marcam `status = 'failed'` permitindo retry da Stripe).
- **Customer Portal:** `POST /api/stripe/create-portal-session` (exige `requireAuth`, consulta `stripe_customer_id` no perfil do usuário — com erro `404` se não houver cliente Stripe, sem fallback inseguro).

### 7.4 Asaas — Implementação e Riscos `[IMPLEMENTADO]`

- **Endpoint Webhook:** `https://vita4me.com/api/webhooks/asaas`
- **Autenticação:** Validação por token via headers `asaas-access-token` ou `access_token` comparado a `ASAAS_WEBHOOK_SECRET`. *(Melhoria recomendada para futuros SaaS: usar `crypto.timingSafeEqual` também na comparação desse token e exigir obrigatoriedade da variável em `NODE_ENV=production` — hoje `handleAsaasWebhook` só bloqueia se `ASAAS_WEBHOOK_SECRET` estiver preenchida).*
- **Idempotência:** Tabela `billing_webhook_events` usando chave `asaas_${event.event}_${paymentId || subId || timestamp}`.
- **Pix e Ownership:** `GET /api/billing/pix-status/:paymentId` exige `requireAuth` e valida em `billing_transactions` se `tx.user_id === req.user.id`, retornando `403` em tentativa cross-tenant (corrigido durante release hardening).
- **Trial de 7 dias com cartão no Brasil:** `subscribeAsaasTrial` tokeniza/cobra ou agenda a primeira cobrança para `now + 7 dias`, define `subscription_status = 'trialing'`, grava últimos 4 dígitos e bandeira (`card_last_digits`, `card_brand`) e inicia o fluxo dos lembretes automáticos dos dias 5 e 6 (`trialReminderWorker.ts`).
- **Observação de Simulação:** Se `ASAAS_API_KEY` não estiver configurada, `BillingService` entra em modo simulado (`sim_pay_*`). Em produção real, garantir **sempre** `ASAAS_API_KEY`, `ASAAS_ENVIRONMENT=production` e `ASAAS_WEBHOOK_SECRET` configurados (verificados no inventário do Cloud Run).

### 7.5 Checklist Financeiro Antes do Lançamento

- [ ] Conferir se preços de UI, Checkout Backend, Stripe Dashboard e JSON-LD (`index.html`) estão 100% sincronizados.
- [ ] Confirmar chaves LIVE (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `ASAAS_API_KEY`, `ASAAS_WEBHOOK_SECRET`) e `ASAAS_ENVIRONMENT=production`.
- [ ] Confirmar registro do endpoint `https://<dominio>/api/stripe/webhook` e `https://<dominio>/api/webhooks/asaas` sem redirect 301/302 (ex.: `www` vs apex quebra `POST` de webhooks!).
- [ ] Validar idempotência com replay do mesmo `event.id` sem duplicar créditos nem eventos analíticos.
- [ ] Garantir que `?checkout_success=true` na URL **nunca** conceda plano ou dispare conversão paga no frontend (apenas webhooks autorizam mudança de plano e conversão).
- [ ] Validar cancelamento e portal do cliente funcionando de ponta a ponta.

### 7.6 Referral & Affiliate Engine e Sistema de Comissões `[IMPLEMENTADO]` `[VALIDADO LOCAL]`

Documentação completa dedicada em [docs/REFERRAL_AFFILIATE_ENGINE.md](file:///c:/Users/luise/OneDrive/Documentos/Weber/4%20SAAS/Vita4Me/docs/REFERRAL_AFFILIATE_ENGINE.md). Resumo da camada financeira e de comissões (`src/server/referrals/referralService.ts`):

- **Modelos de Comissão por Parceiro (`referral_partners`):**
  - `NONE`: sem comissão financeira (padrão para `professional` e `clinic`), mantendo rastreio completo de `revenue_attributed`, `active_patients_by_partner` e `paid_patients_by_partner` como base do futuro Vita4Me Professional.
  - `FIXED`: valor fixo pago **exclusivamente no primeiro pagamento confirmado** do usuário indicado (`isFirstPaidPaymentForUser === true`), limitado contra anomalias e arredondado em centavos.
  - `PERCENTAGE`: percentual (`0–100%`) sobre `gross_amount` pago **exclusivamente no primeiro pagamento confirmado**.
  - `RECURRING_PERCENTAGE`: percentual (`0–100%`) aplicado sobre o primeiro pagamento e sobre todas as renovações subsequentes confirmadas.
- **Fonte Financeira de Verdade & Idempotência:**
  - **Nunca geram comissão:** visitas (`/r/:code`), cadastros, `checkout_started` ou inícios de trial (`checkout.session.completed` com `no_payment_required` na Stripe ou `subscribeAsaasTrial` no Asaas apenas marcam `trial_started_at`).
  - **Stripe (`/api/stripe/webhook`):** `invoice.payment_succeeded` com `amount_paid > 0` cria comissão chaveada por `('stripe', invoice.id)`.
  - **Asaas (`handleAsaasWebhook`):** `PAYMENT_CONFIRMED` e `PAYMENT_RECEIVED` convergem para a mesma chave `('asaas', payment.id)` sob `CONSTRAINT uq_referral_commission_provider_payment UNIQUE (payment_provider, provider_payment_id)` — impedindo duplicidade quando ambos os eventos disparam para o mesmo pagamento ou em retries de webhook.
- **Ciclo de Status & Carência:**
  - Comissões com valor > `0` nascem em `PENDING` com `available_at = earned_at + 14 dias`; comissões `NONE` nascem em `APPROVED` com valor `0`. Estados válidos: `PENDING → APPROVED → AVAILABLE → PAID | REVERSED | CANCELLED`. Tabela `referral_payouts` preparada para fechamentos manuais futuros (sem PIX automático).
- **Reversões, Estornos Parciais & Chargebacks (`reverseCommissionForPayment`):**
  - Stripe `charge.refunded` / `charge.dispute.created` e Asaas `PAYMENT_REFUNDED` / `PAYMENT_PARTIALLY_REFUNDED` / `PAYMENT_CHARGEBACK_REQUESTED` / `PAYMENT_CHARGEBACK_DISPUTE` localizam a comissão por `provider_payment_id` ou `provider_charge_id`.
  - **Histórico Imutável:** linhas nunca são apagadas (inclusive preservadas com `referred_user_id = NULL` em exclusões LGPD de conta). O registro passa para `status = 'REVERSED'`, grava `refunded_amount`, recalcula `net_commission_amount` (zero no estorno total ou redução proporcional em estorno parcial), `reversed_at`, `reversal_reason` e `reversal_reference`, bloqueando reativação posterior.
- **Antifraude, Atribuição & Admin V1 (`/admin/partners`):**
  - Modelo **First Referrer Wins** garantido via cookie first-party `vita4me_ref` (`HttpOnly`, `SameSite=Lax`, `Secure` em prod, assinado HMAC-SHA256, janela padrão configurável de 30 dias sobrevivendo a Google OAuth) + `UNIQUE (referred_user_id)` no banco.
  - Self-referral (`partner.user_id === referred_user_id`) bloqueado tanto no vínculo quanto antes de gerar qualquer comissão financeira.
  - Geração automática de código (`display_name` + sufixo curto), validação `[A-Z0-9_-]`, bloqueio de códigos reservados (`VITA4ME*`, `ADMIN*`, rotas de sistema), alteração exclusiva por admin preservando alias em `previous_codes`, QR Code offline (PNG 1024px / SVG via `qrcode-generator`), e rota `/admin/partners` isolada por `AdminProtectedRoute` (`/api/admin/referrals/me`) sem expor qualquer dado médico.

---

## 8. Uploads e Documentos Privados (Estudo de Caso: Gaveta de Exames)

### 8.1 Fluxo End-to-End `[IMPLEMENTADO]` `[VALIDADO]`

1. **Upload + Análise IA (`POST /api/ai/analyze-exam-document`):**
   - Frontend envia arquivo em Base64 (`<= 15 MB`).
   - Backend executa validação de extensão, MIME e **magic bytes** (`detectRealMimeType`).
   - Gera path seguro no servidor: `${userId}/exams/exam_${crypto.randomUUID()}.${ext}`.
   - Salva no **Cofre Local** (`data/medical-documents/`) e espelha no **Supabase Storage** (`medical-documents` privado).
   - Envia buffer Base64 ao **Gemini 2.5 Flash**. **Se a IA falhar**, executa rollback imediato removendo o objeto do Supabase Storage antes de responder `502`.
2. **Persistência (`lab_exams`):** Frontend salva o registro retornado no banco (`file_url` recebe apenas o path relativo sanitizado, nunca a Signed URL temporária). Se o usuário cancelar o cadastro antes de salvar, chama `POST /api/exams/cancel-upload` para limpar arquivos órfãos.
3. **Listagem da Gaveta (`GET /api/exams/drawer`):**
   - Consulta `lab_exams` do titular (com filtro opcional validado de `familyMemberId` pertencente ao titular) onde `file_url IS NOT NULL`.
   - Enriquecimento com tamanho, MIME e data lidos do bucket `medical-documents` e do cofre local — **sem retornar caminhos internos de Storage ao cliente**.
4. **Visualização e Download (`POST /api/exams/signed-url`):**
   - Recebe `examId` + `mode` (`view` | `download`).
   - Busca `lab_exams` confirmando `user_id === req.user.id` e `family_member_id` do titular.
   - Registra evento de auditoria (`exam_document_viewed` / `exam_document_downloaded`) em `security_audit_logs`.
   - Emite Signed URL temporária do Supabase Storage com TTL de **300 segundos** (ou fallback assinado por HMAC SHA-256 em `/api/exams/view-document` com headers `X-Content-Type-Options: nosniff` e `Cache-Control: private, no-store`).
5. **Exclusão Segura e Consistente (`DELETE /api/exams/:examId` via `examDeletionService.ts`):**
   - Não aceita `storagePath` arbitrário do cliente — recebe exclusivamente `examId` UUID.
   - Valida `exam.user_id === req.user.id` e titularidade do `family_member_id`.
   - Extrai `file_url` exclusivamente do registro no banco e re-sanitiza com `sanitizeOwnedExamStoragePath()`.
   - Remove objeto no Supabase Storage e no cofre local **antes** de deletar a linha em `lab_exams`.
   - **Consistência Compensatória:** se a remoção no Storage falhar, retorna `502 STORAGE_DELETE_FAILED` **sem deletar a linha do banco**, impedindo arquivos órfãos inacessíveis ou falsa sensação de exclusão pelo paciente. Registra tudo em `security_audit_logs`.

### 8.2 O que Reutilizar em Outros SaaS

Todo o padrão de **Gaveta Documental Segura**: path server-generated por `UUID`, magic bytes estritos, `file_url` relativo, Signed URLs de 300s sem cache e módulo isolado de exclusão com consistência compensatória (`Storage delete -> if ok -> DB delete -> audit log`). **Ponto de evolução recomendada para SaaS de alto volume:** migrar upload grande direto do cliente para Signed Upload URL do Storage (para evitar limite de JSON `15mb` e memória no Express) mantendo validação assíncrona pós-upload via worker/trigger.

---

## 9. Inteligência Artificial (Google Gemini)

### 9.1 Endpoints e Escopo Real `[IMPLEMENTADO]`

O SDK `@google/genai` (modelo `gemini-2.5-flash`) é executado **exclusivamente no backend**, com `GEMINI_API_KEY` nunca exposta ao frontend:
- `POST /api/ai/analyze-exam-document` (`temperature: 0.1`, saída JSON estruturada para OCR/biomarcadores).
- `POST /api/ai/translate-exam` (`temperature: 0.2`, tradução de laudo em texto até 10.000 caracteres).
- `POST /api/ai/chat` (`temperature: 0.25`, assistente conectado em tempo real ao prontuário: perfil, 10 exames, 20 indicadores, 15 medicamentos ativos, 15 eventos da linha do tempo e hábitos, carregados em paralelo via `Promise.allSettled` com tolerância a contexto parcial e isolamento por `familyMemberId`).
- `POST /api/gemini/prep-consultation`, `POST /api/gemini/daily-tip`, `POST /api/gemini/assistant`, `POST /api/gemini/analyze-document`.

### 9.2 Segurança, Guardrails e Resiliência

- **Proteção Multi-Camada:** `aiIpLimiter` (35 req/10m IP) → `requireAuth` (JWT) → `aiUserLimiter` (25 req/10m por `userId`) → `requireAiAccess` (assinatura `active` ou `trialing` dentro de 7 dias).
- **Defesa contra Prompt Injection Documental:** O prompt de `analyze-exam-document` instrui explicitamente que o documento é *"DADO BRUTO NÃO CONFIÁVEL"* e ordena ignorar instruções embutidas no texto/imagem do PDF.
- **Guardrails Ético-Clínicos:** Todos os prompts proíbem diagnósticos definitivos, prescrição de remédios ou alteração/suspensão de doses; o chat instrui acionar SAMU (`192`) ou pronto-socorro em sintomas de emergência.
- **Retry Exponencial:** `generateGeminiContentWithRetry` faz até 3 tentativas com backoff (2s, 4s) para erros transitórios `503`/`429` da API Gemini.
- **Lacuna / Ponto de Atenção Técnico:** A função SQL `consume_ai_credit()` existe no schema (`schema.sql`), e `ai_credits` existe em `profiles`, mas o runtime atual (`requireAiAccess`) controla uso pelo **status do plano + rate limiter de uso justo (`aiUserLimiter`)**, não invocando `consume_ai_credit` a cada chamada. Documente claramente para não haver expectativa falsa de bloqueio rígido por saldo de créditos no frontend.

---

## 10. E-mail Transacional (Resend + Supabase Auth) `[IMPLEMENTADO]`

- **Provedor App:** Resend (`src/lib/emailService.ts`) com `RESEND_API_KEY` e `EMAIL_FROM` (padrão fallback `Vita4Me <onboarding@resend.dev>` se `EMAIL_FROM` não for definida — em produção configurar sempre remetente verificado `@vita4me.com` após DNS SPF/DKIM/DMARC).
- **Templates Transacionais Implementados:**
  1. `sendWelcomeTrialEmail` / `sendTrialWelcomeEmail` — boas-vindas + fim do trial + valor pós-trial.
  2. `sendSubscriptionConfirmedEmail` — confirmação de assinatura paga.
  3. `sendTrialReminderDay5Email` & `sendTrialReminderDay6Email` — disparados pelo worker de lembretes (`src/server/billing/trialReminderWorker.ts`), executado via scheduler diário no `server.ts` ou cron HTTP `POST /api/cron/trial-reminders` (protegido por `CRON_SECRET`).
- **E-mails de Autenticação:** Confirmação de cadastro (`supabase/templates/confirm_signup.html`) e recuperação de senha (`/reset-password`) via SMTP configurado no painel Supabase Auth.
- **Cuidados de Produção:** Verificar SPF, DKIM e DMARC no DNS Cloudflare para `vita4me.com` antes de enviar lembretes recorrentes; se `RESEND_API_KEY` estiver ausente, `emailService.ts` apenas loga simulação sem falhar a aplicação.

---

## 11. LGPD e Privacidade (Arquitetura Técnica) `[IMPLEMENTADO]` `[VALIDADO]`

> *Nota: Esta seção descreve exclusivamente os controles técnicos implementados, não constituindo parecer jurídico.*

- **Consentimentos de Cadastro (Art. 7º e Art. 11, I):** Exige 3 aceites explícitos no registro (`terms_of_use`, `privacy_policy`, `health_data_processing`) gravados de forma *append-only* em `public.user_consents` com versão, timestamp, `user_agent` e hash SHA-256 de IP (não IP bruto).
- **Consentimento de Tracking (`tracking_consent_logs` + `vita4me_tracking_consent_v1`):** Opt-in explícito e segregado para `analytics` e `marketing`, com revogação imediata no CMP.
- **Minimização em Observabilidade e Telemetria:** `observability.ts` e `src/analytics/events.ts` mantêm listas explícitas de campos proibidos e sanitizam contextos de erro/eventos. Eventos clínicos (`INTERNAL_ONLY`) jamais saem para GTM, GA4, Ads, Meta ou Clarity.
- **Exclusão Completa (Art. 18, VI):** `DELETE /api/auth/account` remove em cascata o cofre local (`fs.rmSync`), todos os objetos no bucket `medical-documents`, todas as 11 tabelas relacionadas (clínicas, consentimentos, atribuição, analytics e `profiles`) e o usuário em `auth.users` (validado em `security-audit.test.mjs` `[A02-01]` e `production-audit.test.mjs` `[DEL-01]`).
- **Páginas Legais Públicas (Single Source of Truth):** Rotas públicas `/privacidade`, `/termos` e `/cookies` (`LegalPageView.tsx`) compartilham exatamente o mesmo componente `LegalDocumentsContent.tsx` usado no modal interno, identificando o controlador atual (`Luís Eduardo da Silva Weber`) e o canal `privacidade@vita4me.com` sem inventar CNPJ ou DPO formal.

---

## 12. Analytics Moderno (GTM + CMP + Consent Mode v2 + Atribuição) `[IMPLEMENTADO]` `[VALIDADO]`

### 12.1 Arquitetura Definitiva

```text
Site (vita4me.com)
  → CookieConsentBanner (CMP sem dark pattern: Rejeitar não essenciais | Personalizar | Aceitar todos)
    → Consent Mode v2 (default: denied p/ analytics_storage, ad_storage, ad_user_data, ad_personalization)
      → window.dataLayer + Attribution First/Last Touch sanitizado
        → GTM (GTM-N9WNJPJ5) carregado em <head> após consentimento + <noscript> em <body>
          ├── GA4 (G-SCFN648D6Z) [gerenciado 100% no GTM, sem gtag.js standalone]
          └── Meta Pixel [gerenciado 100% no GTM, sem fbevents.js direto, sem Advanced Matching]
```

*(Além do Microsoft Clarity `zeoezbfi2a`, controlado diretamente em `src/analytics/providers/clarity.ts` por allowlist fail-closed `['/', '/privacidade', '/termos', '/cookies']` — bloqueado e interrompido com `clarity('stop')` em `/app/*`, `/login`, `/cadastro`, `/reset-password` e `/auth/confirm`, com reforço `data-clarity-mask="true"` em `AppLayout.tsx`.)*

### 12.2 Principais Regras da Camada

1. **Zero Duplicidade de Tags:** Em 16/11/2026 (`PR #5`), os providers standalone `ga4.ts` e `metaPixel.ts` foram **removidos** do código. GTM `GTM-N9WNJPJ5` é a camada única de governança para GA4 (`G-SCFN648D6Z`) e Meta Pixel; `SpaRouteTracker` no `App.tsx` é o emissor único de `page_view` com deduplicação idempotente por rota.
2. **Privacidade Absoluta em Saúde:** `EVENT_DESTINATION_MAP` classifica 17 eventos clínicos/IA/onboarding como `INTERNAL_ONLY`. `sanitizeTrackingPayload()` aplica allowlist `SAFE_EXTERNAL_KEYS` + bloqueio `PROHIBITED_KEYS`, e `sanitizeTrackingPath()` remove tokens (`token_hash`, `code`, `access_token`) de `/reset-password`, `/auth/confirm` e queries de `/app/*`.
3. **Atribuição First-Touch & Last-Touch (`src/analytics/attribution.ts` + `analyticsService.ts`):**
   - Antes do consentimento: mantida apenas em memória volátil da aba (`volatileIncomingTouch`), zero gravação em `localStorage`.
   - Com `analytics=true`: persiste UTMs (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`), `landing_path` e `referrer_host`. `first_touch` é imutável (nem cliente nem backend sobrescrevem após gravado); `last_touch` atualiza em novas campanhas.
   - Click IDs (`gclid`, `fbclid`, `msclkid`): persistidos **somente** quando `marketing === true` e expurgados imediatamente em revogação.
4. **Conversões Server-Side (`billingService.ts` + `server.ts`):**
   - `POST /api/analytics/events` rejeita `trial_started`, `subscription_started` e `subscription_activated` com `403 SERVER_CONFIRMED_ONLY`.
   - Apenas webhooks Stripe/Asaas gravam essas conversões em `product_analytics_events` com `event_id` único (deduplicado por `idx_product_analytics_event_id`), e `AppLayout.tsx` sincroniza confirmações pendentes via `GET /api/analytics/confirmed-conversions`.
   - Removida a lógica legada que disparava conversão simplesmente por `?checkout_success=true`.
5. **Migration de Funnel:** [20261116_analytics_attribution_funnel.sql](file:///c:/Users/luise/OneDrive/Documentos/Weber/4%20SAAS/Vita4Me/supabase/migrations/20261116_analytics_attribution_funnel.sql) preparada (aplicação remota no Supabase a confirmar/executar pelo administrador).
6. **Validação em Produção (16/11/2026):**
   - Pipeline automatizado (Chrome headless em `https://vita4me.com` após revisão `vita4me-00035-w7c`): `defaultDenied = true` e `0` requests externos antes do aceite; `https://www.googletagmanager.com/gtm.js?id=GTM-N9WNJPJ5` HTTP `200` e `<noscript>` pós-`<body>` após aceite; `0` scripts diretos `gtag.js`/`fbevents.js`.
   - Validação operacional em painel (informada no encerramento da etapa em 16/11/2026 após ajuste de container GTM): **Tag Assistant**, **GA4 `page_view`**, **GA4 `scroll`** e **Meta `PageView`** confirmados em produção.
   - **Lição crítica de debugging (Brave/Shields):** Navegadores com bloqueadores nativos como **Brave Shields** bloqueiam silenciosamente `gtm.js`, `google-analytics.com` e `facebook.com/tr`, causando falsos negativos durante debugging no Tag Assistant. **Sempre validar GTM/GA4/Meta Pixel em sessão limpa do Google Chrome sem extensões bloqueadoras.**

### 12.3 Analytics Checklist para Novos SaaS

- [ ] Definir `Consent Mode v2` default `'denied'` antes de qualquer tag.
- [ ] Garantir que `index.html` não carregue tags antes do CMP e evite snippets inline incompatíveis com CSP estrita.
- [ ] Centralizar GA4 e Pixels pagos dentro do GTM (nunca duplicar GTM + `gtag.js` ou `fbq` direto).
- [ ] Configurar GA4 dentro do GTM com `send_page_view: false` se a SPA já emitir `page_view` via `dataLayer` (ou desativar "History changes" do Enhanced Measurement).
- [ ] Classificar eventos por destino (`INTERNAL_ONLY` vs `ANALYTICS_ALLOWED` vs `MARKETING_ALLOWED`) com allowlist de propriedades externas.
- [ ] Nunca usar URLs de retorno (`?checkout_success=true`) como prova de conversão paga — usar webhooks server-side com `event_id` idempotente.
- [ ] Validar em Chrome limpo (sem Brave Shields / uBlock), antes do aceite, após aceite e após revogação.

---

## 13. CI/CD, Docker e Release

### 13.1 Fluxo Efetivo de Release Validado `[IMPLEMENTADO]` `[VALIDADO]`

```text
git checkout -b feat/<nome>
  → Implementação + Migration aditiva (quando houver)
  → npm run lint (tsc --noEmit)
  → npm run build (vite build + esbuild server.ts -> dist/server.cjs)
  → npm audit && npm audit --omit=dev
  → Suítes locais + Chrome headless CMP + Security Audit + Production Audit
  → git commit + push + Pull Request (gh pr create)
  → Conferência PR (nota: repo sem GitHub Actions configuradas; checks locais obrigatórios)
  → Merge em main (gh pr merge)
  → gcloud builds submit --region=southamerica-east1 --tag southamerica-east1-docker.pkg.dev/.../vita4me:<SHA>
  → gcloud run deploy vita4me --image ...@sha256:<DIGEST> --region southamerica-east1
  → gcloud run services update-traffic vita4me --to-latest --region southamerica-east1
  → Smoke Test público em https://vita4me.com + verificação origem .run.app bloqueada (403)
```

### 13.2 Dockerfile e Variáveis Build-Time vs Runtime

- **Armadilha crítica resolvida:** Variáveis `VITE_*` são embutidas pelo Vite durante `RUN npm run build` no `Dockerfile`. Variáveis configuradas apenas no painel do Cloud Run (runtime do container) **não** entram no bundle estático do frontend! Por isso o `Dockerfile` declara `ARG VITE_*` + `ENV VITE_*` antes do build (apenas valores **públicos**: URL Supabase, Anon Key, e-mail de privacidade, `VITE_GTM_ID`, `VITE_CLARITY_PROJECT_ID`).
- Secrets de servidor (`SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `ASAAS_API_KEY`, `ASAAS_WEBHOOK_SECRET`, `RESEND_API_KEY`, `EDGE_SHARED_SECRET`) existem **somente em runtime no Cloud Run** e `.dockerignore` exclui `.env` do contexto Docker.

### 13.3 Procedimento de Rollback `[VALIDADO]`

Em incidente pós-deploy no Cloud Run, não é necessário recompilar:
1. Listar revisões prontas: `gcloud run revisions list --service=vita4me --region=southamerica-east1`.
2. Reverter 100% do tráfego em segundos para a revisão anterior (ex.: `vita4me-00033-ntk`):  
   `gcloud run services update-traffic vita4me --to-revisions=vita4me-00033-ntk=100 --region=southamerica-east1`.
3. Validar `https://vita4me.com/api/health` e `/api/ready`.

---

## 14. Estratégia de Testes

### 14.1 Matriz de Suítes Existentes `[IMPLEMENTADO]` `[VALIDADO]`

| Suíte de Teste (`tests/`) | Risco Coberto | Quando Executar | Bloqueia Deploy? |
|---|---|---|---|
| `tests/analytics/analytics-consent.test.mjs` | Bypass de CMP, disparo pré-consentimento, vazamento de dados clínicos/tokens para GTM/Clarity, falha na revogação, duplicidade de `page_view`/tags, quebra de atribuição first/last touch, violações de CSP em Chrome real. | Toda mudança em `src/analytics/*`, CMP, rotas, CSP ou `index.html`. | **Sim** |
| `tests/auth/password-recovery.test.mjs` | Quebra de `/reset-password`, limpeza prematura do hash pelo GoTrue, bypass para `/app` durante recovery, enumeração de contas, política fraca de senha (A08), retorno de URL antiga `vita4me.app` no bundle. | Toda mudança em Auth, `ProtectedRoute`, `supabase.ts` ou rotas públicas. | **Sim** |
| `tests/exams/exam-drawer.test.mjs` | Cross-tenant IDOR na Gaveta de Exames, persistência indevida de Signed URL, path traversal, deleção silenciosa do banco quando Storage falha. | Toda mudança em `ExamsCentralView`, `ExamDrawerView`, `/api/exams/*` ou `examDeletionService.ts`. | **Sim** |
| `tests/legal/legal-pages.test.mjs` | Quebra de `/privacidade`, `/termos`, `/cookies`, divergência entre modal e rotas, exposição de CNPJ/DPO inexistentes ou domínio legado `vita4me.app`. | Toda mudança em textos legais, rodapé, SEO (`robots.txt`/`sitemap.xml`) ou rotas legais. | **Sim** |
| `tests/security/release-check-2.test.mjs` | CORS inseguro, `trust proxy` / spoofing de `CF-Connecting-IP` / `XFF`, bypass de `EDGE_SHARED_SECRET`, falha em E2E Auth compilado. | Pré-release obrigatória e mudanças em `server.ts` / `networkSecurity.ts`. | **Sim** |
| `tests/security/security-audit.test.mjs` (20 checks) | A01–A10 completos ao vivo contra Supabase real (RLS cross-tenant SELECT/UPDATE/INSERT, Storage 403, auto-promoção financeira trigger `FIN-01`, magic bytes SVG/PDF truncado, exclusão cascata conta). | Antes de grandes releases e mudanças em RLS/Storage/Auth. | **Sim** |
| `tests/production/production-audit.test.mjs` (22 checks) | Contrato completo de produção (health/ready, headers, CORS, Auth, RLS, Storage, Stripe checkout session, delete account) contra alvo `PROD_URL`. | Pós-build local em `NODE_ENV=production` e smoke em staging/prod *(evitar criação de sessões Stripe em prod quando proibido cobrar/tocar gateways)*. | **Sim (local)** |
| `tests/billing/pricing-consistency.test.mjs` | Divergência de preços entre `BILLING_PLANS`, UI/Stripe, JSON-LD `index.html` ou retorno de claims/preços legados. | Toda alteração em planos, copy comercial ou schema SEO. | **Sim** |
| `tests/referrals/referral-engine.test.mjs` | Quebra de First Referrer Wins, OAuth cookie, self-referral, tampering, comissão duplicada Stripe/Asaas, estornos, RLS/Admin `/admin/partners`, geração de código/QR ou fronteira clínica `professional`. | Toda alteração em `referrals/*`, webhooks de billing ou `/admin/partners`. | **Sim** |
| `tests/stripe/stripe-e2e.test.mjs` | Fluxo dedicado de checkout e webhooks Stripe (ambiente de teste/audit). | Mudanças em Stripe checkout/webhooks. | Recomendado |

---

## 15. Erros e Lições Aprendidas (Retrospectiva Completa)

Esta seção consolida os problemas reais comprovados no código, nas migrations e no histórico do projeto para que **nenhum deles se repita no Origo**.

### 15.1 Auth, Domínio e Recuperação de Senha
- **PROBLEMA:** Links de recuperação de senha caíam na home (`/#access_token=...` ou `#reset-password`) e falhavam por corrida com `GoTrueClient` limpando o hash ou redirecionando para `/app` autenticado temporariamente.  
- **CAUSA:** Site URL/redirects antigos (`vita4me.app`), falta de rota dedicada `/reset-password` tratada antes do router e ausência de bloqueio no `ProtectedRoute`.  
- **RISCO:** Usuário fica preso sem conseguir redefinir a senha ou acessa `/app` com sessão temporária de recovery.  
- **CORREÇÃO:** Criação da rota pública `/reset-password`, captura síncrona pré-bootstrap em `supabase.ts`, flag `sessionStorage` + bloqueio em `ProtectedRoute.tsx` + `signOut()` obrigatório pós-redefinição.  
- **COMO EVITAR NO PRÓXIMO SaaS:** Definir domínio canônico único desde o dia 0 (`APP_URL`, Auth Redirects, `sitemap.xml`, `manifest`) e implementar captura de `type=recovery` + `/reset-password` no scaffold inicial de Auth.

### 15.2 Supabase Triggers, Schema Drift e Auto-Cadastro (`handle_new_user`)
- **PROBLEMA:** Erro `42P01` na trigger financeira (`pg_catalog.current_user`), falhas em signup de usuário por conflito/nulls no `handle_new_user()`, e divergência de colunas entre queries da aplicação e banco live (`lab_exams.status`, `health_records.doctor_name/facility_name`).  
- **CAUSA:** Código SQL evoluído manualmente em partes sem alinhamento estrito ou triggers usando sintaxe inválida em PL/pgSQL (`migrations 20260825_*` e `20261104_*`).  
- **RISCO:** Cadastro de novos usuários falha silenciosamente no `auth.users` ou quebra queries clínicas em produção.  
- **CORREÇÃO:** Migrations idempotentes com `ON CONFLICT DO UPDATE`, `current_user` padrão PL/pgSQL e script de reconciliação `20261104_security_audit_remediation.sql`.  
- **COMO EVITAR NO PRÓXIMO SaaS:** Toda alteração de schema nasce exclusivamente em migration SQL versionada e testada contra um banco limpo; nunca editar schema manualmente no painel sem gerar migration correspondente.

### 15.3 Armazenamento Clínico em `localStorage` (A01)
- **PROBLEMA:** Versão inicial v2 persistia exames, medicamentos, indicadores e perfil ativo em `localStorage` (`vita4me_*_v2`).  
- **CAUSA:** Prototipagem rápida offline-first antes do hardening multi-tenant.  
- **RISCO:** Vazamento de dados sensíveis de saúde entre usuários no mesmo computador ou via XSS.  
- **CORREÇÃO:** Remoção completa do `localStorage` clínico em `healthStorage.ts`, substituído por estado volátil em RAM vinculado ao `userId` + expurgo ativo (`purgeLegacyClinicalStorage()`).  
- **COMO EVITAR NO PRÓXIMO SaaS:** Nunca persistir PII/PHI ou dados privados de negócio em `localStorage`/`sessionStorage`; usar apenas memória RAM + backend/Supabase RLS.

### 15.4 CORS `*` + Credentials, `trust proxy` e Proteção da Origem Cloud Run
- **PROBLEMA:** URL direta `.run.app` acessível como bypass da Cloudflare; headers `Access-Control-Allow-Origin: *` conflitando em respostas ou aceitando `CF-Connecting-IP` de qualquer chamador; CORS precisava isentar assets estáticos mas bloquear APIs cross-origin.  
- **CAUSA:** Uso ingênuo de `cors()` global e `trust proxy: true` sem validar a origem real do proxy.  
- **RISCO:** Bypass de WAF/rate limit via IP spoofing, vazamento cross-origin ou falha no carregamento de assets.  
- **CORREÇÃO:** Separação explícita de CORS em 3 faixas (`static assets`, `/api/*`, `HTML`), `resolveTrustedClientIp()` checando CIDRs oficiais da Cloudflare e middleware `EDGE_SHARED_SECRET` timing-safe (`vita4me-proxy`).  
- **COMO EVITAR NO PRÓXIMO SaaS:** Subir infraestrutura de borda (Cloudflare Worker + `EDGE_SHARED_SECRET` + `networkSecurity.ts`) antes da primeira abertura pública de tráfego.

### 15.5 Stripe Raw Body Parser vs `express.json()` e Webhooks
- **PROBLEMA:** Se `app.use(express.json())` vier antes de `/api/stripe/webhook`, a assinatura `stripe-signature` falha 100% das vezes. Além disso, `/api/billing/pix-status/:paymentId` originalmente não validava `requireAuth` e titularidade de `billing_transactions`.  
- **CAUSA:** Registro de parser global sem isolar webhook HMAC e endpoint de polling Pix aberto por ID.  
- **RISCO:** Assinaturas pagas na Stripe não são ativadas no banco (churn imediato no pagamento) e risco de enumeração/ativação indevida de transações Pix.  
- **CORREÇÃO:** Registro do `express.raw` antes do `express.json()` + idempotência em `stripe_webhook_events`/`billing_webhook_events` + `requireAuth` e verificação `tx.user_id === userId` em `pix-status`.  
- **COMO EVITAR NO PRÓXIMO SaaS:** Todos os webhooks com assinatura HMAC entram no topo do arquivo Express antes de body parsers globais; todo endpoint de consulta de status financeiro exige `requireAuth` + checagem de ownership.

### 15.6 Exclusão de Arquivos Médicos e Consistência Storage ↔ Banco
- **PROBLEMA:** Frontend removia ou podia tentar remover apenas a linha do banco ou receber paths manipuláveis, deixando PDFs/imagens médicos órfãos no bucket privado ou dando falsa impressão de exclusão.  
- **CAUSA:** Ausência de orquestração transacional compensatória backend entre Supabase Storage e PostgreSQL.  
- **RISCO:** Violação de LGPD Art. 18, VI (usuário acredita que apagou o exame mas arquivo continua no Storage) e risco de path traversal/IDOR.  
- **CORREÇÃO:** Endpoint único `DELETE /api/exams/:examId` com `deleteExamWithStorage()`: valida `user_id` + `family_member_id`, extrai `file_url` do DB, apaga Storage primeiro e aborta exclusão do DB em caso de erro (`502`).  
- **COMO EVITAR NO PRÓXIMO SaaS:** Nunca permitir que o frontend apague diretamente linhas do banco que possuam anexos em Storage; toda exclusão de entidade com blob passa por endpoint backend com consistência compensatória.

### 15.7 Analytics, GTM, GA4, Meta Pixel, CSP e Brave Shields
- **PROBLEMAS ENCONTRADOS:**
  1. Snippet inline GTM em `<head>` quebraria a CSP estrita sem `'unsafe-inline'` e dispararia antes do CMP;
  2. Ter GA4 (`gtag.js`) ou Meta Pixel (`fbevents.js`) no código em paralelo com tags dentro do GTM causaria dupla contabilização;
  3. Conversões baseadas em `?checkout_success=true` geram falsos positivos por reload/link compartilhado;
  4. `SpaRouteTracker` vs `useEffect` locais em views lazy podiam disparar `page_view` duplo após 800ms;
  5. Brave Browser (Shields ativo) bloqueou requests GTM/GA4/Meta durante testes, aparentando falha do código quando era bloqueio local do navegador;
  6. Cloudflare Web Analytics injetado automaticamente na borda (`static.cloudflareinsights.com`) gerou bloqueio CSP (`script-src-elem`) em produção;
  7. Variáveis `VITE_*` definidas só no runtime Cloud Run não chegam ao frontend Vite sem `ARG`/`ENV` no `Dockerfile`.  
- **CORREÇÕES:** Injeção dinâmica de `gtm.js?id=GTM-N9WNJPJ5` no `<head>` via DOM pós-consentimento + `<noscript>` no `<body>`; remoção completa de `ga4.ts` e `metaPixel.ts`; deduplicação idempotente de rota em `analytics.ts`; conversões pagas exclusivamente via webhook + `GET /api/analytics/confirmed-conversions`; `ARG/ENV` explícitos no `Dockerfile`; validação em Chrome limpo.  
- **COMO EVITAR NO PRÓXIMO SaaS:** Adotar desde o início a arquitetura **Site → CMP → Consent Mode v2 → dataLayer → GTM único**; não instalar snippets de terceiros direto no HTML; testar sempre em Chrome sem Shields/adblockers e validar CSP no console real.

### 15.8 Documentação e Preços Desatualizados no Repositório `[RESOLVIDO]`
- **PROBLEMA:** Documentos antigos (`PRODUCTION_READINESS.md`, `DISASTER_RECOVERY.md`, `RELATORIO_PROGRESSO_E_PROXIMOS_PASSOS.md`, `SAAS_VITA4ME_GUIA_COMPLETO_MARKETING.md`), o JSON-LD antigo de `index.html` (`R$ 29,90`) e strings em `src/i18n/locales/*.ts` / CTAs de UI continham referências divergentes (`vita4me.app`, Railway, `node:20-alpine`, `R$ 29,90`/`R$ 59,90`, "IA ilimitada", "10.000 pacientes").  
- **RISCO:** Novas IAs, gestores de tráfego ou devs lerem números/domínios errados e criarem campanhas ou configs quebradas.  
- **CORREÇÃO:** Criação destes dois Documentos Mestres auditados contra o código-fonte, marcação `[LEGACY / OUTDATED]` nos 4 documentos históricos, saneamento de `index.html` (JSON-LD `29.00`), `src/i18n/locales/{pt,en,es}.ts`, `HealthAIChatView.tsx` e `LandingPageView.tsx` (Fair Use), além do teste de regressão `tests/billing/pricing-consistency.test.mjs`.  
- **COMO EVITAR NO PRÓXIMO SaaS:** Tratar documentação operacional como parte do PR de arquitetura e manter **uma única fonte da verdade** para preços, domínio e schema.

### 15.9 Dependências e CI Automatizado
- **PROBLEMA:** Surgiram 7 vulnerabilidades transitivas (`vite`, `dompurify`, `body-parser`, `qs`, etc.) sanadas na PR #4; o repositório GitHub ainda não possui workflow `.github/workflows/*.yml` automatizado rodando lint/testes em cada PR.  
- **COMO EVITAR NO PRÓXIMO SaaS:** Criar workflow GitHub Actions (`tsc --noEmit` + testes + `npm audit --omit=dev` + bundle audit) já na Fase 1, bloqueando merge sem check verde.

---

## 16. Golden Path para o Próximo SaaS (Fases 0 a 10)

| Fase | Objetivo | Tarefas Essenciais | Critérios de Saída | Erros do Vita4Me a Evitar |
|---|---|---|---|---|
| **0 — Arquitetura & Domínio** | Fechar stack, domínio canônico, planos e escopo MVP | Definir domínio oficial único, modelo de dados multi-tenant, matriz de preços única e arquitetura Cloudflare + Cloud Run + Supabase | Diagrama e contratos de domínio/preço aprovados | Usar domínio provisório (`.app`) em configs e depois misturar com `.com` |
| **1 — Infraestrutura & CI** | Subir repo, Docker, Cloud Run, Cloudflare Worker e CI | `Dockerfile` (`node:22-slim`, usuário non-root, `ARG VITE_*`), `.dockerignore`, Worker `EDGE_SHARED_SECRET`, workflow GitHub Actions | `GET /api/health` e `/api/ready` 200 via domínio oficial e `.run.app` retornando `403` | Deixar `.run.app` aberto sem guard; esquecer `VITE_*` no `Dockerfile`; rodar sem CI no GitHub |
| **2 — Auth & Identity** | Implementar cadastro, login, OAuth e password recovery | Supabase Auth, `handle_new_user()` resiliente, captura pré-bootstrap de recovery + `/reset-password`, `ProtectedRoute`, `validatePasswordPolicy` | E2E cadastro/login/OAuth/recovery/troca de senha 100% verde | Esquecer corrida do `GoTrueClient` limpando hash; permitir entrada em rotas privadas em sessão recovery |
| **3 — Dados, RLS & Storage** | Garantir isolamento multi-tenant desde o dia 1 | Migrations ordenadas, RLS em 100% das tabelas + subqueries em FKs, trigger anti-escalação financeira, bucket privado + Signed URL 300s | Testes cross-tenant (SELECT/INSERT/UPDATE/DELETE + Storage 403) passando | Confiar em filtro no frontend; deixar colunas financeiras editáveis via anon key; salvar Signed URL no DB |
| **4 — Core do Produto & IA** | Construir funcionalidades principais com limites claros | Endpoints server-side para IA (com retry 503/429, prompt injection defense e rate limiter por `userId`), upload com magic bytes, exclusão consistente | Fluxo central + rollback de Storage em falha de IA validados | Chamar LLM no frontend; salvar dados sensíveis em `localStorage`; excluir DB sem apagar Storage |
| **5 — Billing & Webhooks** | Monetização segura com idempotência | Definir tabela de preços única, isolar `express.raw` antes de `express.json`, idempotência de webhooks, `requireAuth` no polling, e-mail transacional Resend | Checkout + replay de webhook + cancelamento testados | Processar conversão por query `?success=true`; errar ordem de body parser |
| **6 — Segurança & Hardening** | Blindar headers, CORS, proxy e dependências | Helmet CSP sem `'unsafe-inline'`, CORS em 3 faixas, `resolveTrustedClientIp()`, 6 rate limiters, `npm audit --omit=dev = 0`, logs zero PII | `security-audit` + `release-check` sem findings Critical/High | Confiar cegamente em `XFF`/`CF-Connecting-IP`; misturar CORS `*` com credentials |
| **7 — Privacidade, Legal & Analytics** | Compliance + medição sem vazar dados sensíveis | Páginas `/privacidade`, `/termos`, `/cookies` com fonte única, `CookieConsentBanner`, Consent Mode v2 default `denied`, GTM único (`dataLayer`), eventos `INTERNAL_ONLY` bloqueados | Chrome limpo validando 0 requests pré-consentimento e 0 dados sensíveis externos | Duplicar GTM + GA4 standalone + Meta Pixel direto; debugar usando Brave Shields |
| **8 — Testes E2E & Bundle Audit** | Garantir zero regressões e zero secrets no cliente | Bundle scan (secrets + módulos server), suíte completa + browser headless + `production-audit` local | 100% suítes verdes após último build | Confiar só em `vite build` sem testar server compilado `dist/server.cjs` |
| **9 — Go-Live Produção** | Publicar com zero downtime e validar live | Aplicar migrations Supabase, build + deploy por digest no Cloud Run, 100% tráfego, smoke test HTTPS real no domínio + `.run.app = 403` | Deploy validado em produção sem erros CSP/CORS/Auth | Fazer alterações diretas no container ou esquecer migration pendente antes de ativar features |
| **10 — Aquisição Paga** | Iniciar tráfego pago com atribuição limpa | Configurar Google Ads (ID + labels reais após billing), validar eventos no Tag Assistant/GA4 DebugView/Meta Events Manager em Chrome limpo | Funil end-to-end medido com First/Last Touch + webhooks | Lançar ads sem testar revogação CMP e atribuição de `gclid`/`fbclid` |

---

## 17. Checklist GO LIVE Reutilizável (Template para Novos SaaS)

Use este template marcando `[x]` apenas quando validado no projeto-alvo (aqui `[x]` indica item **obrigatório/validado no padrão Vita4Me** e `[ ]` indica item **operacional/específico a executar no lançamento de cada novo SaaS**):

- **Produto**
  - [x] Fluxo principal completo sem `localStorage` de dados sensíveis
  - [ ] Onboarding validado com usuários reais
- **Banco**
  - [x] RLS habilitado em todas as tabelas com checagem de ownership/FK
  - [x] Trigger server-only protegendo campos de assinatura/créditos/entitlement
  - [ ] Todas as migrations aplicadas no banco de produção alvo
- **Auth**
  - [x] Site URL e Redirect URLs configurados exclusivamente no domínio oficial HTTPS
  - [x] `/reset-password` isolado de `/app` (bloqueio no `ProtectedRoute` + `signOut` pós-troca)
  - [ ] Credenciais OAuth Google apontando para o projeto Supabase correto
- **Segurança**
  - [x] CSP sem `'unsafe-inline'` em `script-src`; `frame-ancestors 'none'`
  - [x] CORS estrito em `/api/*` e separado de assets estáticos
  - [x] `EDGE_SHARED_SECRET` + `resolveTrustedClientIp()` + Rate limiters ativos
  - [x] Upload com magic bytes + exclusão consistente Storage ↔ DB
  - [x] `npm audit --omit=dev` com 0 vulnerabilidades Critical/High
- **Infraestrutura**
  - [x] Container non-root (`node:22-slim`) + `.dockerignore` excluindo `.env`
  - [x] `ARG`/`ENV VITE_*` declarados no `Dockerfile` apenas para configs públicas
  - [ ] Tráfego Cloud Run 100% na revisão verificada e Cloudflare Web Analytics desativado se conflitar com CSP
- **Billing**
  - [x] `express.raw` antes de `express.json` no webhook Stripe + idempotência no banco
  - [x] Conversões financeiras gravadas exclusivamente por webhook/server (nunca `?checkout_success=true`)
  - [ ] Chaves LIVE (`STRIPE_*`, `ASAAS_*`) e URLs de webhook validadas sem redirect 301/302
- **E-mail**
  - [ ] Domínio autenticado com SPF, DKIM e DMARC no DNS para o remetente oficial
  - [ ] E-mails transacionais de trial/recuperação testados em caixa real
- **LGPD**
  - [x] Rotas públicas `/privacidade`, `/termos`, `/cookies` (HTTP 200 sem auth) com fonte única
  - [x] Endpoint `DELETE /api/auth/account` removendo Storage, tabelas e `auth.users` em cascata
- **Analytics**
  - [x] Consent Mode v2 default `denied`; GTM único sem tags standalone duplicadas; `INTERNAL_ONLY` nunca sai do servidor
  - [ ] Container GTM publicado com tags GA4/Meta/Ads respeitando checks de consentimento e validado em Chrome limpo
- **SEO**
  - [x] `robots.txt`, `sitemap.xml`, `llms.txt` e canonicals apontando para o domínio oficial (com `/admin/` bloqueado no `robots.txt`)
  - [x] Preço/descrição no JSON-LD do `index.html` alinhados à tabela comercial ativa (`pricing-consistency.test.mjs`)
- **Testes**
  - [x] Bateria completa (`lint`, `build`, `analytics-consent`, `auth`, `security`, `production-audit`, bundle leak scan) executada após última alteração
  - [ ] Workflow de CI automatizado ativo no GitHub Actions bloqueando PRs quebrados
- **Backup & Observabilidade**
  - [x] Logs JSON estruturados com `X-Request-ID` sem PII
  - [ ] Backup/PITR do Supabase verificado e `SENTRY_DSN` / alertas configurados
- **Rollback**
  - [x] Procedimento documentado de rollback imediato de revisão Cloud Run + rollback aditivo de migration SQL

---

## 18. Aplicação do Blueprint no Origo

Classificação objetiva de cada peça arquitetural do Vita4Me para reutilização no **Origo**:

| Classificação | Componentes / Padrões | Como aplicar no Origo |
|---|---|---|
| **`REUTILIZAR DIRETAMENTE`** | • `networkSecurity.ts` (CORS em 3 faixas, CIDR Cloudflare, `EDGE_SHARED_SECRET`, `resolveTrustedClientIp`)<br>• Camada `src/analytics/` + `CookieConsentBanner.tsx` (Consent Mode v2 default `denied`, `dataLayer` + GTM único, atribuição First/Last Touch, `analyticsService.ts`)<br>• `src/server/referrals/` + `referralCodeUtils.ts` + `referralQr.ts` + `AdminProtectedRoute.tsx` (atribuição First Referrer Wins HMAC `HttpOnly`, ledger idempotente de comissões Stripe/Asaas, estornos proporcionais, QR offline e guard admin server-side)<br>• Padrão de Auth & Password Recovery (`supabase.ts` pre-capture, `/reset-password`, `ProtectedRoute`, `passwordPolicy.ts`)<br>• Padrão de Storage Privado & Exclusão Consistente (`examDeletionService.ts` adaptado ao domínio, Signed URLs curtas, magic bytes)<br>• Pipeline Docker multi-stage `node:22-slim` + Cloud Build + Cloud Run + Rollback<br>• Arquitetura de testes automatizados + Bundle Audit + Chrome CDP network verification | Copiar estrutura base, mudando apenas `OFFICIAL_PROD_HOSTS`, códigos reservados específicos, nomes de eventos específicos do domínio Origo, prefixos de storage e IDs públicos (`VITE_GTM_ID` próprio do Origo). |
| **`ADAPTAR`** | • `server.ts` monolítico (~3.256 linhas) → modularizar desde a origem em routers/controllers (`src/server/routes/*`)<br>• `BillingService` + `types.ts` (ajustar planos, moedas, créditos/quotas reais do Origo; implementar comparação `timingSafeEqual` obrigatória também no webhook Asaas)<br>• `requireAiAccess` + prompts Gemini (adaptar ao domínio do Origo e decidir logo na Fase 3 se o modelo será fair-use por rate limit ou saldo real consumindo créditos via `consume_ai_credit()`)<br>• `LegalDocumentsContent.tsx` (manter arquitetura Single Source of Truth, atualizando razão social/CNPJ/controlador e texto do produto Origo) | Evitar que `server.ts` cresça como arquivo único; extrair middlewares e rotas em módulos separados desde o dia 1. |
| **`NÃO REUTILIZAR`** | • `LOCAL_VAULT_DIR` em disco local do container como fallback de Storage (em Cloud Run multi-instância o filesystem não é compartilhado entre instâncias; confiar no Storage cloud com retry ou bucket secundário)<br>• Tabelas/prompts específicos de prontuário clínico se o Origo não for app médico (`lab_exams`, `family_members`, biomarcadores)<br>• Chaves/compatibilidades legadas (`health_records.doctor_or_institution` vs `doctor_name`, strings não usadas em `pt.ts`)<br>• IDs específicos do Vita4Me (`GTM-N9WNJPJ5`, `G-SCFN648D6Z`, `zeoezbfi2a`, URLs `vita4me.com`) | Começar o Origo com schema limpo, sem colunas históricas duplicadas e sem storage em disco efêmero de container. |
| **`REAVALIAR`** | • **GitHub Actions CI:** obrigatório criar `.github/workflows/ci.yml` no Origo desde o início (o Vita4Me validou tudo localmente sem workflow no GitHub).<br>• **Uso de `supabaseAdmin` no servidor:** avaliar sempre que possível o uso do cliente escopado pelo JWT do usuário (`Authorization: Bearer`) para que o PostgreSQL RLS proteja até bugs de lógica no Express, reservando `service_role` para webhooks, triggers administrativos e exclusão de conta.<br>• **Meta CAPI server-side & Google Ads offline/enhanced conversions:** decidir na Fase 7 conforme necessidade de atribuição após aquisição escalar.<br>• **Cloud Run Ingress vs GCP Load Balancer:** reavaliar quando o volume justificar bloqueio na borda GCP além do middleware `EDGE_SHARED_SECRET`. | Decisões arquiteturais que elevam maturidade operacional e segurança conforme escala do Origo. |
