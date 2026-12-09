# Vita4Me — Referral & Affiliate Engine

> **Versão:** 1.0 • 16 de novembro de 2026  
> **Escopo:** Infraestrutura de aquisição por indicação, atribuição **First Referrer Wins**, receita atribuída, ledger idempotente de comissões, auditoria, analytics privacy-safe e preparação estrutural para o futuro **Vita4Me Professional**.  
> **O que NÃO faz:** Não implementa CRM/prontuário profissional, PIX automático para parceiros, MLM multinível nem alterações nos preços/planos ativos (`R$ 29/mês` Individual e `R$ 59/mês` Família).

---

## 1. Arquitetura Implementada

```text
Visitante → GET /r/:code (ou /?ref=CODIGO)
  → Valida parceiro ACTIVE em referral_partners
  → Grava acesso anônimo em referral_visits (sem IP bruto / sem PII)
  → Emite cookie HttpOnly, SameSite=Lax, Secure (prod), assinado HMAC-SHA256 (vita4me_ref)
  → Mantém FIRST REFERRER WINS (nunca sobrescreve cookie válido dentro da janela)
  → Redireciona 302 para / preservando UTMs (utm_source, utm_medium, utm_campaign, utm_content, utm_term)

Signup (Email/Senha ou Google OAuth callback)
  → POST /api/auth/register ou POST /api/referrals/bind (via AppLayout)
  → Lê exclusivamente o cookie HttpOnly assinado no servidor
  → Bloqueia self-referral e contas pré-existentes fora da janela de cadastro
  → Grava referral_attributions com UNIQUE(referred_user_id)

Trial & Pagamento Confirmado (Stripe / Asaas Webhooks)
  → Trial (Stripe no_payment_required / Asaas subscribeAsaasTrial): marca trial_started_at (ZERO comissão)
  → Pagamento Real Confirmado (Stripe invoice.payment_succeeded > 0 / Asaas PAYMENT_CONFIRMED|PAYMENT_RECEIVED):
     - Idempotente via UNIQUE(payment_provider, provider_payment_id)
     - Calcula comissão (NONE | FIXED | PERCENTAGE | RECURRING_PERCENTAGE)
     - Grava referral_commissions + marca first_paid_at + emite evento confirmado
  → Estorno / Chargeback (charge.refunded / charge.dispute.created / PAYMENT_REFUNDED / PAYMENT_CHARGEBACK_*):
     - Atualiza status para REVERSED preservando histórico completo (suporta estorno parcial e total)
```

---

## 2. Schema & Migration

Arquivo: `supabase/migrations/20261116_referral_affiliate_engine.sql` *(pendente aplicação remota após revisão)*.

- `public.profiles.is_admin` (`BOOLEAN NOT NULL DEFAULT FALSE`) protegido na trigger `protect_profile_financial_fields()` e por grants granulares de coluna.
- `public.referral_partners`: cadastro de parceiros (`affiliate`, `influencer`, `user`, `professional`, `clinic`, `other`), status (`ACTIVE`, `PAUSED`, `DISABLED`), modelo (`NONE`, `FIXED`, `PERCENTAGE`, `RECURRING_PERCENTAGE`), janela configurável (`attribution_window_days`, padrão `30`), campo extensível `benefit_config` para benefícios futuros.
- `public.referral_visits`: log anônimo de acessos aos links `/r/:code` e `?ref=`.
- `public.referral_attributions`: vínculo `PARCEIRO → USUÁRIO` com `UNIQUE(referred_user_id)`, marcos de funil (`first_touch_at`, `signup_at`, `trial_started_at`, `checkout_started_at`, `first_paid_at`), UTMs preservadas separadamente e `benefit_snapshot`.
- `public.referral_commissions`: ledger financeiro imutável com `UNIQUE(payment_provider, provider_payment_id)`, suporte a estorno (`refunded_amount`, `net_commission_amount`, `reversed_at`, `reversal_reason`, `reversal_reference`) e `ON DELETE SET NULL` em `referred_user_id` para preservar contabilidade financeira em exclusão LGPD de usuário.
- `public.referral_payouts`: ledger manual de repasses (`PENDING`, `APPROVED`, `PAID`, `CANCELLED`).
- `public.get_referral_partner_metrics()`: função `SECURITY DEFINER` restrita a `service_role` derivando `visits_count`, `registered_count`, `trial_count`, `active_patients_by_partner`, `paid_patients_by_partner`, `revenue_attributed_brl/usd` e totais de comissões.

---

## 3. Fluxo de Attribution, Cookie & OAuth

1. **First Referrer Wins:** se já existir um cookie `vita4me_ref` válido dentro de `attribution_window_days`, visitas subsequentes a outro parceiro (`/r/ANA`) são registradas em `referral_visits`, mas o cookie principal (`WEBER`) **não é sobrescrito**. Após o signup, `UNIQUE(referred_user_id)` impede qualquer troca no banco.
2. **Cookie First-Party Assinado (`vita4me_ref`):**
   - `HttpOnly: true`, `SameSite: Lax`, `Path: /`, `Secure: true` em produção/HTTPS, `Max-Age` configurável (`30 dias` por padrão via `attribution_window_days` / `REFERRAL_ATTRIBUTION_WINDOW_DAYS`).
   - Assinado com HMAC-SHA256 usando `REFERRAL_COOKIE_SECRET` (ou hash derivado de `SUPABASE_SERVICE_ROLE_KEY`). Alterações client-side invalidam a assinatura imediatamente.
   - Compatível com o CMP LGPD por ser estritamente funcional e não armazenar PII, dados médicos nem IDs de anúncios terceiros; eventos para GA4/Meta continuam respeitando integralmente o Consent Mode v2.
3. **Google OAuth:** o cookie `SameSite=Lax` sobrevive ao redirecionamento `accounts.google.com → /auth/confirm → /app`. Ao hidratar o usuário autenticado, `AppLayout.tsx` chama `POST /api/referrals/bind` (validando janela de 24h de conta recém-criada para não atribuir usuários orgânicos antigos fazendo login comum).

---

## 4. Fluxo Financeiro, Idempotência & Estornos

- **Stripe (`/api/stripe/webhook` em `server.ts`):**
  - `checkout.session.completed` (`no_payment_required`): apenas registra `trial_started_at` e `REFERRAL_TRIAL_STARTED` (**zero comissão**).
  - `invoice.payment_succeeded` (`amount_paid > 0`): registra receita e comissão com chave `('stripe', invoice.id)`. Replays do webhook retornam deduplicação sem duplicar comissão.
  - `charge.refunded` / `charge.dispute.created`: chama `reverseCommissionForPayment`, aplicando redução total ou proporcional em `net_commission_amount` e status `REVERSED`.
- **Asaas (`src/server/billing/billingService.ts`):**
  - `subscribeAsaasTrial`: apenas registra `trial_started_at` (**zero comissão**).
  - `PAYMENT_CONFIRMED` e `PAYMENT_RECEIVED`: ambos usam a mesma chave única `('asaas', payment.id)`. Se ambos chegarem para o mesmo pagamento, apenas o primeiro cria a linha em `referral_commissions`.
  - `PAYMENT_REFUNDED`, `PAYMENT_PARTIALLY_REFUNDED`, `PAYMENT_CHARGEBACK_REQUESTED`, `PAYMENT_CHARGEBACK_DISPUTE`: revertem ou ajustam a comissão mantendo todo o histórico no ledger.

---

## 5. Antifraude, RLS, Admin e Separação Clínica

- **Self-referral:** bloqueado tanto no momento do vínculo (`bindUserAttribution`) quanto antes de qualquer criação de comissão (`recordConfirmedPayment`) quando `partner.user_id === referred_user_id`.
- **Tampering de Frontend:** rotas de captura/vínculo ignoram `partner_id` ou códigos enviados no body autenticado e lêem somente o cookie HMAC assinado no servidor; `POST /api/analytics/events` rejeita `referral_trial_started` e `referral_conversion` do cliente com `403 SERVER_CONFIRMED_ONLY`.
- **RLS & Autorização:** todas as 5 tabelas de referral têm `REVOKE ALL` para `public`, `anon` e `authenticated`. A rota administrativa dedicada `/admin/partners` (`/admin/*` via `AdminProtectedRoute`) e as APIs `/api/admin/referrals/*` exigem `requireAuth` + verificação server-side via `app_metadata.role === 'admin'`, coluna protegida `profiles.is_admin = true` ou allowlist verificada `ADMIN_EMAILS`. Nenhum usuário comum acessa `/admin/*` mesmo conhecendo diretamente a URL.
- **Escopo Admin V1:** restrito estritamente às 3 abas operacionais de Referral (`Parceiros`, `Indicações` e `Comissões`) — sem painel administrativo geral, gerenciamento de usuários ou acesso clínico.
- **Fronteira Clínica Absoluta:** parceiros do tipo `professional` ou `clinic` operam com `commission_model = NONE` (ou outro configurado) apenas para mensuração comercial/funil — **nunca** recebem permissão em `lab_exams`, `health_records`, `medications`, `medical-documents` ou dados clínicos de pacientes indicados.
- **Audit Log (`security_audit_logs`):** registra `PARTNER_CREATED`, `PARTNER_UPDATED`, `PARTNER_PAUSED`, `REFERRAL_ATTRIBUTED`, `REFERRAL_REGISTERED`, `REFERRAL_TRIAL_STARTED`, `REFERRAL_CONVERTED`, `COMMISSION_CREATED`, `COMMISSION_APPROVED`, `COMMISSION_REVERSED`, `COMMISSION_PAID`, `PAYOUT_CREATED` e `PAYOUT_PAID`.

---

## 6. Analytics Privacy-Safe

Eventos em `src/analytics/events.ts`:
- `referral_visit` (`ANALYTICS_ALLOWED`)
- `referral_signup` (`MARKETING_ALLOWED`)
- `referral_trial_started` (`MARKETING_ALLOWED`, confirmado server-side)
- `referral_checkout_started` (`MARKETING_ALLOWED`)
- `referral_conversion` (`MARKETING_ALLOWED`, confirmado server-side)

Somente chaves técnicas seguras (`referral_code`, `partner_type`, `attribution_model`, `plan_tier`, `provider`, `value`, `currency`, `transaction_id`, `event_id`) podem sair para GTM/GA4/Meta após aceite CMP. Zero e-mail, nome, CPF, `user_id` bruto ou dados de saúde.

---

## 7. Roadmap Futuro: Vita4Me Professional `[PLANEJADO]`

Esta arquitetura já permite consultar `active_patients_by_partner` e `paid_patients_by_partner` por parceiro (`partner_type IN ('professional', 'clinic')`) e receita atribuída em BRL/USD sem refazer o motor de atribuição.

Modelo comercial planejado para o **Vita4Me Professional**:

- `R$ X/mês OU grátis mantendo Y pacientes ativos no Vita4Me`
- `X = TBD`
- `Y = TBD`

Os parâmetros `X` e `Y` permanecem explicitamente em aberto e serão definidos após coleta de métricas reais de produção: taxa de conversão, ARPU, MRR por profissional, churn, quantidade média de pacientes ativos por profissional, margem bruta, CAC e unit economics.

---

## 8. Operação & Testes

- **Admin Endpoints (`/api/admin/referrals/*`):**
  - `GET /api/admin/referrals/partners/suggest-code?name=...` e `GET /check-code?code=...` para auto-geração de código único (`JOAOFIT7K2`), validação de caracteres seguros `[A-Z0-9_-]`, bloqueio de termos reservados (`VITA4ME*`, `ADMIN*`, `LOGIN`, `CHECKOUT`, `API`, `EXAMES`, etc.) e checagem de colisão.
  - Criação permite código automático ou personalizado; alteração posterior do código é exclusiva do ADMIN, gravada em auditoria (`PARTNER_CODE_UPDATED`) e preserva o código antigo em `referral_partners.previous_codes` para evitar quebra de links já distribuídos.
  - O painel `/admin/partners` gera automaticamente após criação o link canônico (`https://vita4me.com/r/CODIGO`), botão **Copiar link** e **QR Code offline** com download em **PNG (1024px)** e **SVG vetorial**, sem uso de serviços externos.

- **Promover um usuário administrador no Supabase (SQL seguro via dashboard/service role):**
  ```sql
  UPDATE public.profiles SET is_admin = TRUE WHERE email = 'admin@vita4me.com';
  ```
- **Suíte dedicada:** `npx tsx --test tests/referrals/referral-engine.test.mjs` valida todo o funil (normal, First Referrer Wins, inválido, orgânico sem referral, Google OAuth, self-referral, cookie tampering, idempotência Stripe/Asaas, refunds parciais/totais, payouts manuais, fronteira clínica `professional`, privacy analytics e RLS da migration).
