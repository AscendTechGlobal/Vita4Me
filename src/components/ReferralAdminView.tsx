import React, { useEffect, useState } from "react";
import {
  Users,
  Link2,
  DollarSign,
  Plus,
  RefreshCw,
  ShieldAlert,
  PauseCircle,
  PlayCircle,
  Ban,
  Wallet,
  Copy,
  Check,
  ArrowLeft,
  QrCode,
  Download,
  Wand2,
  Pencil,
  X,
} from "lucide-react";
import { getAuthHeaders } from "../lib/apiClient";
import {
  buildOfficialReferralUrl,
  generateReferralCodeCandidate,
  sanitizeReferralCodeDraft,
  validateCustomReferralCode,
} from "../lib/referralCodeUtils";
import {
  downloadReferralQrPng,
  downloadReferralQrSvg,
  generateReferralQrForCode,
} from "../lib/referralQr";

type AdminTab = "partners" | "attributions" | "commissions";
type CommissionModel = "NONE" | "FIXED" | "PERCENTAGE" | "RECURRING_PERCENTAGE";

const COMMISSION_MODEL_OPTIONS: Array<{ value: CommissionModel; label: string }> = [
  { value: "NONE", label: "Sem comissão" },
  { value: "FIXED", label: "Valor fixo" },
  { value: "PERCENTAGE", label: "Percentual" },
  { value: "RECURRING_PERCENTAGE", label: "Percentual recorrente" },
];

function getCommissionValueFieldMeta(model: CommissionModel): {
  label: string;
  prefix: string | null;
  suffix: string | null;
  placeholder: string;
} {
  if (model === "FIXED") {
    return {
      label: "Comissão (valor fixo)",
      prefix: "R$",
      suffix: null,
      placeholder: "Ex: 15,00",
    };
  }
  if (model === "NONE") {
    return {
      label: "Comissão",
      prefix: null,
      suffix: null,
      placeholder: "Sem comissão",
    };
  }
  return {
    label: "Comissão (%)",
    prefix: null,
    suffix: "%",
    placeholder: "Ex: 15",
  };
}

interface PartnerRow {
  partner: {
    id: string;
    code: string;
    previous_codes?: string[];
    display_name: string;
    partner_type: "affiliate" | "influencer" | "user" | "professional" | "clinic" | "other";
    status: "ACTIVE" | "PAUSED" | "DISABLED";
    commission_model: "NONE" | "FIXED" | "PERCENTAGE" | "RECURRING_PERCENTAGE";
    commission_value: number;
    attribution_window_days: number;
    created_at: string;
  };
  visits_count: number;
  referred_count: number;
  registered_count: number;
  trial_count: number;
  active_patients_by_partner: number;
  paid_patients_by_partner: number;
  revenue_attributed_brl: number;
  revenue_attributed_usd: number;
  commission_pending: number;
  commission_approved: number;
  commission_available: number;
  commission_paid: number;
  commission_reversed: number;
}

interface AttributionRow {
  id: string;
  partner_id: string;
  partner_name: string;
  referral_code: string;
  user_ref: string;
  source: string | null;
  medium: string | null;
  campaign: string | null;
  signup_at: string | null;
  trial: boolean;
  active: boolean;
  paid: boolean;
  lifecycle_stage: string;
  first_touch_at: string;
}

interface CommissionRow {
  id: string;
  partner_id: string;
  partner_name: string;
  referral_code: string;
  user_ref: string;
  payment_provider: "stripe" | "asaas";
  provider_payment_id: string;
  gross_amount: number;
  refunded_amount: number;
  commission_amount: number;
  net_commission_amount: number;
  currency: "BRL" | "USD";
  status: "PENDING" | "APPROVED" | "AVAILABLE" | "PAID" | "REVERSED" | "CANCELLED";
  earned_at: string;
  paid_at: string | null;
  reversed_at: string | null;
  reversal_reason: string | null;
}

interface ReferralAdminViewProps {
  onBack: () => void;
}

export const ReferralAdminView: React.FC<ReferralAdminViewProps> = ({ onBack }) => {
  const [tab, setTab] = useState<AdminTab>("partners");
  const [loading, setLoading] = useState(true);
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [partners, setPartners] = useState<PartnerRow[]>([]);
  const [attributions, setAttributions] = useState<AttributionRow[]>([]);
  const [commissions, setCommissions] = useState<CommissionRow[]>([]);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Criação de parceiro & geração de código
  const [showNewPartnerForm, setShowNewPartnerForm] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [codeEditedManually, setCodeEditedManually] = useState(false);
  const [codeCheckState, setCodeCheckState] = useState<{
    checking: boolean;
    valid: boolean;
    available: boolean;
    message?: string;
  } | null>(null);
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<PartnerRow["partner"]["partner_type"]>("affiliate");
  const [newModel, setNewModel] = useState<PartnerRow["partner"]["commission_model"]>("PERCENTAGE");
  const [newValue, setNewValue] = useState("15");
  const [newWindow, setNewWindow] = useState("30");
  const [saving, setSaving] = useState(false);

  // Cartão Link & QR Code (exibido automaticamente após criação ou sob demanda)
  const [activePartnerKit, setActivePartnerKit] = useState<{
    code: string;
    displayName: string;
    referralUrl: string;
  } | null>(null);

  // Edição de configurações permitidas + código (exclusivo ADMIN)
  const [editingPartner, setEditingPartner] = useState<{
    id: string;
    display_name: string;
    partner_type: PartnerRow["partner"]["partner_type"];
    commission_model: PartnerRow["partner"]["commission_model"];
    commission_value: string;
    attribution_window_days: string;
    currentCode: string;
    code: string;
  } | null>(null);

  const loadAll = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const headers = await getAuthHeaders();
      const meRes = await fetch("/api/admin/referrals/me", { headers, credentials: "same-origin" });
      const meData = await meRes.json().catch(() => ({}));
      if (!meRes.ok || !meData.isAdmin) {
        setAuthorized(false);
        setLoading(false);
        return;
      }
      setAuthorized(true);

      const [pRes, aRes, cRes] = await Promise.all([
        fetch("/api/admin/referrals/partners", { headers, credentials: "same-origin" }),
        fetch("/api/admin/referrals/attributions", { headers, credentials: "same-origin" }),
        fetch("/api/admin/referrals/commissions", { headers, credentials: "same-origin" }),
      ]);

      const [pJson, aJson, cJson] = await Promise.all([
        pRes.json().catch(() => ({})),
        aRes.json().catch(() => ({})),
        cRes.json().catch(() => ({})),
      ]);

      setPartners(Array.isArray(pJson.partners) ? pJson.partners : []);
      setAttributions(Array.isArray(aJson.attributions) ? aJson.attributions : []);
      setCommissions(Array.isArray(cJson.commissions) ? cJson.commissions : []);
    } catch {
      setErrorMsg("Falha ao carregar dados do Referral & Affiliate Engine.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  // Auto-sugerir código único baseado em display_name + sufixo curto
  useEffect(() => {
    if (!showNewPartnerForm || codeEditedManually) return;
    const trimmed = newName.trim();
    if (trimmed.length < 2) {
      setNewCode("");
      setCodeCheckState(null);
      return;
    }

    const immediateCandidate = generateReferralCodeCandidate(trimmed);
    setNewCode(immediateCandidate);

    const timer = setTimeout(async () => {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch(
          `/api/admin/referrals/partners/suggest-code?name=${encodeURIComponent(trimmed)}`,
          { headers, credentials: "same-origin" }
        );
        if (res.ok) {
          const json = await res.json().catch(() => ({}));
          if (json.code) {
            setNewCode(json.code);
            setCodeCheckState({
              checking: false,
              valid: true,
              available: true,
              message: "Código disponível",
            });
          }
        }
      } catch {
        // Mantém sugestão local
      }
    }, 260);

    return () => clearTimeout(timer);
  }, [newName, showNewPartnerForm, codeEditedManually]);

  // Validar disponibilidade, formato e códigos reservados
  useEffect(() => {
    if (!showNewPartnerForm) return;
    const trimmed = newCode.trim();
    if (!trimmed) {
      setCodeCheckState(null);
      return;
    }
    const localValidation = validateCustomReferralCode(trimmed);
    if (!localValidation.valid) {
      setCodeCheckState({
        checking: false,
        valid: false,
        available: false,
        message: localValidation.error,
      });
      return;
    }

    setCodeCheckState({ checking: true, valid: true, available: true });
    const timer = setTimeout(async () => {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch(
          `/api/admin/referrals/partners/check-code?code=${encodeURIComponent(trimmed)}`,
          { headers, credentials: "same-origin" }
        );
        if (res.ok) {
          const json = await res.json().catch(() => ({}));
          setCodeCheckState({
            checking: false,
            valid: Boolean(json.valid),
            available: Boolean(json.available),
            message: json.available ? "Código disponível" : json.error || "Código indisponível",
          });
        }
      } catch {
        setCodeCheckState(null);
      }
    }, 220);

    return () => clearTimeout(timer);
  }, [newCode, showNewPartnerForm]);

  const handleRegenerateSuggestedCode = async () => {
    const trimmed = newName.trim() || "PARCEIRO";
    setCodeEditedManually(false);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(
        `/api/admin/referrals/partners/suggest-code?name=${encodeURIComponent(trimmed)}`,
        { headers, credentials: "same-origin" }
      );
      if (res.ok) {
        const json = await res.json().catch(() => ({}));
        if (json.code) {
          setNewCode(json.code);
          return;
        }
      }
    } catch {}
    setNewCode(generateReferralCodeCandidate(trimmed));
  };

  const handleCreatePartner = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      const headers = await getAuthHeaders();
      const payloadCode = newCode.trim().toUpperCase();
      const res = await fetch("/api/admin/referrals/partners", {
        method: "POST",
        headers,
        credentials: "same-origin",
        body: JSON.stringify({
          ...(payloadCode ? { code: payloadCode } : {}),
          display_name: newName.trim(),
          partner_type: newType,
          commission_model: newModel,
          commission_value: newModel === "NONE" ? 0 : Number(newValue || 0),
          attribution_window_days: Number(newWindow || 30),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json.error || "Não foi possível criar o parceiro.");
        return;
      }
      const createdPartner = json.partner;
      if (createdPartner?.code) {
        setActivePartnerKit({
          code: createdPartner.code,
          displayName: createdPartner.display_name || newName.trim(),
          referralUrl: json.referralUrl || buildOfficialReferralUrl(createdPartner.code),
        });
      }
      setNewCode("");
      setNewName("");
      setCodeEditedManually(false);
      setCodeCheckState(null);
      setShowNewPartnerForm(false);
      await loadAll();
    } finally {
      setSaving(false);
    }
  };

  const handleSavePartnerEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPartner) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const headers = await getAuthHeaders();
      const body: Record<string, unknown> = {
        display_name: editingPartner.display_name.trim(),
        partner_type: editingPartner.partner_type,
        commission_model: editingPartner.commission_model,
        commission_value:
          editingPartner.commission_model === "NONE"
            ? 0
            : Number(editingPartner.commission_value || 0),
        attribution_window_days: Number(editingPartner.attribution_window_days || 30),
      };
      const cleanNextCode = editingPartner.code.trim().toUpperCase();
      if (cleanNextCode && cleanNextCode !== editingPartner.currentCode) {
        body.code = cleanNextCode;
      }

      const res = await fetch(`/api/admin/referrals/partners/${editingPartner.id}`, {
        method: "PATCH",
        headers,
        credentials: "same-origin",
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json.error || "Não foi possível atualizar o parceiro.");
        return;
      }
      if (json.partner?.code) {
        setActivePartnerKit({
          code: json.partner.code,
          displayName: json.partner.display_name,
          referralUrl: json.referralUrl || buildOfficialReferralUrl(json.partner.code),
        });
      }
      setEditingPartner(null);
      await loadAll();
    } finally {
      setSaving(false);
    }
  };

  const handlePartnerStatusChange = async (
    partnerId: string,
    status: "ACTIVE" | "PAUSED" | "DISABLED"
  ) => {
    const headers = await getAuthHeaders();
    await fetch(`/api/admin/referrals/partners/${partnerId}`, {
      method: "PATCH",
      headers,
      credentials: "same-origin",
      body: JSON.stringify({ status }),
    });
    await loadAll();
  };

  const copyPartnerLink = (code: string) => {
    const url = buildOfficialReferralUrl(code);
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 1800);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
        <div className="w-8 h-8 rounded-full border-2 border-emerald-500 border-t-transparent animate-spin" />
      </div>
    );
  }

  if (authorized === false) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="max-w-md w-full p-6 rounded-2xl bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/60 text-center space-y-4">
          <ShieldAlert className="w-10 h-10 text-red-500 mx-auto" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Acesso Não Autorizado
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Área administrativa de parceiros restrita a administradores autorizados pelo servidor.
          </p>
          <button
            onClick={onBack}
            className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
          >
            Voltar ao App
          </button>
        </div>
      </div>
    );
  }

  const totalPaidPatients = partners.reduce((acc, p) => acc + p.paid_patients_by_partner, 0);
  const totalRevenueBrl = partners.reduce((acc, p) => acc + p.revenue_attributed_brl, 0);
  const totalRevenueUsd = partners.reduce((acc, p) => acc + p.revenue_attributed_usd, 0);
  const totalPendingComm = partners.reduce(
    (acc, p) => acc + p.commission_pending + p.commission_approved + p.commission_available,
    0
  );
  const newCommissionMeta = getCommissionValueFieldMeta(newModel);
  const editCommissionMeta = editingPartner
    ? getCommissionValueFieldMeta(editingPartner.commission_model)
    : null;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              onClick={onBack}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h1 className="text-xl font-black text-slate-900 dark:text-white">
                Parceiros & Referral Engine
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                First Referrer Wins • Ledger Idempotente • Isolado de Dados Clínicos
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => void loadAll()}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Atualizar
            </button>
            <button
              onClick={() => {
                setTab("partners");
                setShowNewPartnerForm((v) => !v);
              }}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Novo Parceiro
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Parceiros</span>
              <Users className="w-4 h-4 text-emerald-500" />
            </div>
            <p className="text-2xl font-black text-slate-900 dark:text-white mt-1">
              {partners.length}
            </p>
          </div>
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Indicações / Pagantes</span>
              <Link2 className="w-4 h-4 text-sky-500" />
            </div>
            <p className="text-2xl font-black text-slate-900 dark:text-white mt-1">
              {attributions.length}{" "}
              <span className="text-sm font-semibold text-emerald-500">/ {totalPaidPatients}</span>
            </p>
          </div>
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Receita Atribuída</span>
              <DollarSign className="w-4 h-4 text-emerald-500" />
            </div>
            <p className="text-lg font-black text-slate-900 dark:text-white mt-1">
              R$ {totalRevenueBrl.toFixed(2)}{" "}
              {totalRevenueUsd > 0 ? `• US$ ${totalRevenueUsd.toFixed(2)}` : ""}
            </p>
          </div>
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Comissões em Aberto</span>
              <Wallet className="w-4 h-4 text-amber-500" />
            </div>
            <p className="text-2xl font-black text-slate-900 dark:text-white mt-1">
              {totalPendingComm.toFixed(2)}
            </p>
          </div>
        </div>

        {/* 3 Abas da V1 */}
        <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
          {(
            [
              ["partners", "1. Parceiros"],
              ["attributions", "2. Indicações"],
              ["commissions", "3. Comissões"],
            ] as Array<[AdminTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition ${
                tab === id
                  ? "bg-emerald-600 text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Form Criar Parceiro */}
        {showNewPartnerForm && tab === "partners" && (
          <form
            onSubmit={handleCreatePartner}
            className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900/60 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label
                  htmlFor="new-partner-name"
                  className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
                >
                  Nome do parceiro
                </label>
                <input
                  id="new-partner-name"
                  required
                  placeholder="Nome / Clínica / Parceiro (ex: João Fitness)"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                />
              </div>
              <div>
                <label
                  htmlFor="new-partner-code"
                  className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
                >
                  Código de indicação
                </label>
                <div className="flex gap-1.5">
                  <input
                    id="new-partner-code"
                    placeholder="Código automático ou personalizado"
                    value={newCode}
                    onChange={(e) => {
                      setCodeEditedManually(true);
                      setNewCode(sanitizeReferralCodeDraft(e.target.value));
                    }}
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono uppercase"
                  />
                  <button
                    type="button"
                    title="Gerar sugestão automática"
                    onClick={() => void handleRegenerateSuggestedCode()}
                    className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <div>
                <label
                  htmlFor="new-partner-type"
                  className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
                >
                  Tipo de parceiro
                </label>
                <select
                  id="new-partner-type"
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as PartnerRow["partner"]["partner_type"])}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                >
                  <option value="affiliate">affiliate</option>
                  <option value="influencer">influencer</option>
                  <option value="user">user</option>
                  <option value="professional">professional</option>
                  <option value="clinic">clinic</option>
                  <option value="other">other</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="new-commission-model"
                  className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
                >
                  Modelo de comissão
                </label>
                <select
                  id="new-commission-model"
                  value={newModel}
                  onChange={(e) =>
                    setNewModel(e.target.value as PartnerRow["partner"]["commission_model"])
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                >
                  {COMMISSION_MODEL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="new-commission-value"
                  className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
                >
                  {newCommissionMeta.label}
                </label>
                <div
                  className={`flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 ${
                    newModel === "NONE" ? "opacity-60" : ""
                  }`}
                >
                  {newCommissionMeta.prefix && (
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 mr-1.5 select-none">
                      {newCommissionMeta.prefix}
                    </span>
                  )}
                  <input
                    id="new-commission-value"
                    type="number"
                    step="0.01"
                    min="0"
                    disabled={newModel === "NONE"}
                    placeholder={newCommissionMeta.placeholder}
                    value={newValue}
                    onChange={(e) => setNewValue(e.target.value)}
                    className="w-full py-2 bg-transparent text-xs focus:outline-none disabled:cursor-not-allowed"
                  />
                  {newCommissionMeta.suffix && (
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 ml-1.5 select-none">
                      {newCommissionMeta.suffix}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap sm:flex-nowrap items-end gap-2">
                <div className="flex-1 min-w-[140px]">
                  <label
                    htmlFor="new-attribution-window"
                    className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
                  >
                    Janela de atribuição (dias)
                  </label>
                  <input
                    id="new-attribution-window"
                    type="number"
                    min="1"
                    max="365"
                    placeholder="30"
                    value={newWindow}
                    onChange={(e) => setNewWindow(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={
                    saving || Boolean(codeCheckState && (!codeCheckState.valid || !codeCheckState.available))
                  }
                  className="flex-1 px-4 py-2 rounded-xl bg-emerald-600 disabled:opacity-50 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  {saving ? "Salvando..." : "Criar Parceiro"}
                </button>
              </div>
            </div>

            {newCode && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px]">
                <span className="font-mono text-slate-600 dark:text-slate-300">
                  Link oficial:{" "}
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    https://vita4me.com/r/{newCode}
                  </strong>
                </span>
                {codeCheckState && (
                  <span
                    className={`font-semibold ${
                      codeCheckState.checking
                        ? "text-slate-400"
                        : codeCheckState.valid && codeCheckState.available
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-red-600 dark:text-red-400"
                    }`}
                  >
                    {codeCheckState.checking ? "Verificando disponibilidade..." : codeCheckState.message}
                  </span>
                )}
              </div>
            )}
          </form>
        )}

        {/* Kit Link + QR Code Offline */}
        {activePartnerKit && tab === "partners" && (() => {
          const qr = generateReferralQrForCode(activePartnerKit.code);
          return (
            <div className="p-4 sm:p-5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 flex flex-col sm:flex-row items-center justify-between gap-5">
              <div className="flex items-center gap-4">
                <div className="p-2 bg-white rounded-xl border border-slate-200 shrink-0 shadow-xs">
                  <svg
                    viewBox={`-2 -2 ${qr.size + 4} ${qr.size + 4}`}
                    className="w-28 h-28"
                    role="img"
                    aria-label={`QR Code para ${activePartnerKit.referralUrl}`}
                  >
                    <rect x={-2} y={-2} width={qr.size + 4} height={qr.size + 4} fill="#FFFFFF" />
                    {qr.modules.map((row, rIdx) =>
                      row.map((dark, cIdx) =>
                        dark ? (
                          <rect
                            key={`${rIdx}-${cIdx}`}
                            x={cIdx}
                            y={rIdx}
                            width={1}
                            height={1}
                            fill="#061F18"
                          />
                        ) : null
                      )
                    )}
                  </svg>
                </div>
                <div className="space-y-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    Link & QR Code • {activePartnerKit.displayName}
                  </span>
                  <p className="text-sm font-black font-mono text-slate-900 dark:text-white">
                    Código: {activePartnerKit.code}
                  </p>
                  <p className="text-xs font-mono text-slate-700 dark:text-slate-300 break-all">
                    {activePartnerKit.referralUrl}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => copyPartnerLink(activePartnerKit.code)}
                  className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedCode === activePartnerKit.code ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  Copiar link
                </button>
                <button
                  type="button"
                  onClick={() => downloadReferralQrPng(activePartnerKit.code)}
                  className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  QR PNG
                </button>
                <button
                  type="button"
                  onClick={() => downloadReferralQrSvg(activePartnerKit.code)}
                  className="px-3 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  QR SVG
                </button>
                <button
                  type="button"
                  onClick={() => setActivePartnerKit(null)}
                  aria-label="Fechar kit QR"
                  className="p-2 rounded-xl text-slate-500 hover:bg-white/70 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })()}

        {/* Form Editar Configurações Permitidas & Código (Admin-Only Auditado) */}
        {editingPartner && tab === "partners" && (
          <form
            onSubmit={handleSavePartnerEdit}
            className="p-4 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-900 dark:text-white">
                Editar Parceiro ({editingPartner.currentCode}) — alterações de código preservam o link antigo como alias
              </span>
              <button
                type="button"
                onClick={() => setEditingPartner(null)}
                className="p-1 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label
                  htmlFor="edit-partner-name"
                  className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
                >
                  Nome do parceiro
                </label>
                <input
                  id="edit-partner-name"
                  required
                  value={editingPartner.display_name}
                  onChange={(e) =>
                    setEditingPartner({ ...editingPartner, display_name: e.target.value })
                  }
                  placeholder="Nome"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label
                  htmlFor="edit-partner-code"
                  className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
                >
                  Código de indicação
                </label>
                <input
                  id="edit-partner-code"
                  required
                  value={editingPartner.code}
                  onChange={(e) =>
                    setEditingPartner({
                      ...editingPartner,
                      code: sanitizeReferralCodeDraft(e.target.value),
                    })
                  }
                  placeholder="Código"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono uppercase"
                />
              </div>
              <div>
                <label
                  htmlFor="edit-partner-type"
                  className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
                >
                  Tipo de parceiro
                </label>
                <select
                  id="edit-partner-type"
                  value={editingPartner.partner_type}
                  onChange={(e) =>
                    setEditingPartner({
                      ...editingPartner,
                      partner_type: e.target.value as PartnerRow["partner"]["partner_type"],
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="affiliate">affiliate</option>
                  <option value="influencer">influencer</option>
                  <option value="user">user</option>
                  <option value="professional">professional</option>
                  <option value="clinic">clinic</option>
                  <option value="other">other</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="edit-commission-model"
                  className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
                >
                  Modelo de comissão
                </label>
                <select
                  id="edit-commission-model"
                  value={editingPartner.commission_model}
                  onChange={(e) =>
                    setEditingPartner({
                      ...editingPartner,
                      commission_model: e.target.value as PartnerRow["partner"]["commission_model"],
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {COMMISSION_MODEL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="edit-commission-value"
                  className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
                >
                  {editCommissionMeta?.label || "Comissão"}
                </label>
                <div
                  className={`flex items-center rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 ${
                    editingPartner.commission_model === "NONE" ? "opacity-60" : ""
                  }`}
                >
                  {editCommissionMeta?.prefix && (
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 mr-1.5 select-none">
                      {editCommissionMeta.prefix}
                    </span>
                  )}
                  <input
                    id="edit-commission-value"
                    type="number"
                    step="0.01"
                    min="0"
                    disabled={editingPartner.commission_model === "NONE"}
                    value={editingPartner.commission_value}
                    onChange={(e) =>
                      setEditingPartner({ ...editingPartner, commission_value: e.target.value })
                    }
                    placeholder={editCommissionMeta?.placeholder || "Valor"}
                    className="w-full py-2 bg-transparent focus:outline-none disabled:cursor-not-allowed"
                  />
                  {editCommissionMeta?.suffix && (
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 ml-1.5 select-none">
                      {editCommissionMeta.suffix}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap sm:flex-nowrap items-end gap-2">
                <div className="flex-1 min-w-[140px]">
                  <label
                    htmlFor="edit-attribution-window"
                    className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
                  >
                    Janela de atribuição (dias)
                  </label>
                  <input
                    id="edit-attribution-window"
                    type="number"
                    min="1"
                    max="365"
                    value={editingPartner.attribution_window_days}
                    onChange={(e) =>
                      setEditingPartner({
                        ...editingPartner,
                        attribution_window_days: e.target.value,
                      })
                    }
                    placeholder="30"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 px-4 py-2 rounded-xl bg-amber-600 text-white font-bold cursor-pointer whitespace-nowrap"
                >
                  {saving ? "Salvando..." : "Salvar Alterações"}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* TAB 1: PARCEIROS */}
        {tab === "partners" && (
          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 uppercase text-[10px]">
                <tr>
                  <th className="p-3">Parceiro / Link</th>
                  <th className="p-3">Tipo</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Comissão</th>
                  <th className="p-3">Visitas</th>
                  <th className="p-3">Cadastros</th>
                  <th className="p-3">Trials</th>
                  <th className="p-3">Ativos</th>
                  <th className="p-3">Pagantes</th>
                  <th className="p-3">Receita</th>
                  <th className="p-3">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {partners.map((row) => (
                  <tr key={row.partner.id}>
                    <td className="p-3">
                      <div className="font-bold text-slate-900 dark:text-white">
                        {row.partner.display_name}
                      </div>
                      <button
                        onClick={() => copyPartnerLink(row.partner.code)}
                        className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400 flex items-center gap-1 cursor-pointer"
                      >
                        https://vita4me.com/r/{row.partner.code}
                        {copiedCode === row.partner.code ? (
                          <Check className="w-3 h-3" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    </td>
                    <td className="p-3 font-mono">{row.partner.partner_type}</td>
                    <td className="p-3 font-bold">{row.partner.status}</td>
                    <td className="p-3 font-mono">
                      {row.partner.commission_model} ({row.partner.commission_value})
                    </td>
                    <td className="p-3">{row.visits_count}</td>
                    <td className="p-3">{row.registered_count}</td>
                    <td className="p-3">{row.trial_count}</td>
                    <td className="p-3 font-semibold">{row.active_patients_by_partner}</td>
                    <td className="p-3 font-semibold text-emerald-600">
                      {row.paid_patients_by_partner}
                    </td>
                    <td className="p-3 font-mono">
                      R$ {row.revenue_attributed_brl.toFixed(2)}
                      {row.revenue_attributed_usd > 0
                        ? ` / US$ ${row.revenue_attributed_usd.toFixed(2)}`
                        : ""}
                    </td>
                    <td className="p-3 flex items-center gap-1">
                      <button
                        title="Ver Link e QR Code"
                        onClick={() =>
                          setActivePartnerKit({
                            code: row.partner.code,
                            displayName: row.partner.display_name,
                            referralUrl: buildOfficialReferralUrl(row.partner.code),
                          })
                        }
                        className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <QrCode className="w-4 h-4" />
                      </button>
                      <button
                        title="Editar Parceiro"
                        onClick={() =>
                          setEditingPartner({
                            id: row.partner.id,
                            display_name: row.partner.display_name,
                            partner_type: row.partner.partner_type,
                            commission_model: row.partner.commission_model,
                            commission_value: String(row.partner.commission_value),
                            attribution_window_days: String(row.partner.attribution_window_days),
                            currentCode: row.partner.code,
                            code: row.partner.code,
                          })
                        }
                        className="p-1.5 rounded-lg text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-950 cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      {row.partner.status !== "ACTIVE" && (
                        <button
                          title="Ativar"
                          onClick={() => void handlePartnerStatusChange(row.partner.id, "ACTIVE")}
                          className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950 cursor-pointer"
                        >
                          <PlayCircle className="w-4 h-4" />
                        </button>
                      )}
                      {row.partner.status === "ACTIVE" && (
                        <button
                          title="Pausar"
                          onClick={() => void handlePartnerStatusChange(row.partner.id, "PAUSED")}
                          className="p-1.5 rounded-lg text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950 cursor-pointer"
                        >
                          <PauseCircle className="w-4 h-4" />
                        </button>
                      )}
                      {row.partner.status !== "DISABLED" && (
                        <button
                          title="Desabilitar"
                          onClick={() => void handlePartnerStatusChange(row.partner.id, "DISABLED")}
                          className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950 cursor-pointer"
                        >
                          <Ban className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {partners.length === 0 && (
                  <tr>
                    <td colSpan={11} className="p-6 text-center text-slate-400">
                      Nenhum parceiro cadastrado ainda.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 2: INDICAÇÕES */}
        {tab === "attributions" && (
          <div className="space-y-4">
            {/* Resumo por parceiro */}
            <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 uppercase text-[10px]">
                  <tr>
                    <th className="p-3">Parceiro</th>
                    <th className="p-3">Indicados</th>
                    <th className="p-3">Registrados</th>
                    <th className="p-3">Trials</th>
                    <th className="p-3">Ativos</th>
                    <th className="p-3">Pagantes</th>
                    <th className="p-3">Receita Atribuída</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {partners.map((row) => (
                    <tr key={row.partner.id}>
                      <td className="p-3 font-semibold">
                        {row.partner.display_name}{" "}
                        <span className="font-mono text-emerald-600">({row.partner.code})</span>
                      </td>
                      <td className="p-3">{row.referred_count}</td>
                      <td className="p-3">{row.registered_count}</td>
                      <td className="p-3">{row.trial_count}</td>
                      <td className="p-3">{row.active_patients_by_partner}</td>
                      <td className="p-3 font-bold text-emerald-600">
                        {row.paid_patients_by_partner}
                      </td>
                      <td className="p-3 font-mono">
                        R$ {row.revenue_attributed_brl.toFixed(2)}
                        {row.revenue_attributed_usd > 0
                          ? ` / US$ ${row.revenue_attributed_usd.toFixed(2)}`
                          : ""}
                      </td>
                    </tr>
                  ))}
                  {partners.length === 0 && (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-slate-400">
                        Nenhum parceiro para exibir.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Detalhe por indicação (minimizado, zero dados médicos) */}
            <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 uppercase text-[10px]">
                  <tr>
                    <th className="p-3">Parceiro</th>
                    <th className="p-3">Usuário (Minimizado)</th>
                    <th className="p-3">Origem / Campanha</th>
                    <th className="p-3">Registro</th>
                    <th className="p-3">Trial</th>
                    <th className="p-3">Ativo</th>
                    <th className="p-3">Pagante</th>
                    <th className="p-3">Estágio</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {attributions.map((a) => (
                    <tr key={a.id}>
                      <td className="p-3 font-semibold">
                        {a.partner_name}{" "}
                        <span className="font-mono text-emerald-600">({a.referral_code})</span>
                      </td>
                      <td className="p-3 font-mono text-slate-500">{a.user_ref}</td>
                      <td className="p-3">
                        {a.source || "-"} / {a.medium || "-"} / {a.campaign || "-"}
                      </td>
                      <td className="p-3">
                        {a.signup_at ? new Date(a.signup_at).toLocaleDateString("pt-BR") : "-"}
                      </td>
                      <td className="p-3">{a.trial ? "Sim" : "Não"}</td>
                      <td className="p-3">{a.active ? "Sim" : "Não"}</td>
                      <td className="p-3 font-bold">{a.paid ? "Sim" : "Não"}</td>
                      <td className="p-3 font-mono">{a.lifecycle_stage}</td>
                    </tr>
                  ))}
                  {attributions.length === 0 && (
                    <tr>
                      <td colSpan={8} className="p-6 text-center text-slate-400">
                        Nenhuma indicação atribuída ainda.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: COMISSÕES */}
        {tab === "commissions" && (
          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 uppercase text-[10px]">
                <tr>
                  <th className="p-3">Parceiro</th>
                  <th className="p-3">Pagamento Relacionado</th>
                  <th className="p-3">Valor Receita</th>
                  <th className="p-3">Comissão</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Datas</th>
                  <th className="p-3">Reversões</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {commissions.map((c) => (
                  <tr key={c.id}>
                    <td className="p-3 font-semibold">
                      {c.partner_name}{" "}
                      <span className="font-mono text-emerald-600">({c.referral_code})</span>
                    </td>
                    <td className="p-3 font-mono">
                      {c.payment_provider} • {c.provider_payment_id}
                    </td>
                    <td className="p-3 font-mono">
                      {c.currency} {c.gross_amount.toFixed(2)}
                    </td>
                    <td className="p-3 font-mono font-bold">
                      {c.currency} {c.net_commission_amount.toFixed(2)}
                    </td>
                    <td className="p-3 font-bold">{c.status}</td>
                    <td className="p-3 font-mono text-[11px]">
                      <div>Gerada: {new Date(c.earned_at).toLocaleDateString("pt-BR")}</div>
                      {c.paid_at && (
                        <div>Paga: {new Date(c.paid_at).toLocaleDateString("pt-BR")}</div>
                      )}
                      {c.reversed_at && (
                        <div className="text-red-600">
                          Revertida: {new Date(c.reversed_at).toLocaleDateString("pt-BR")}
                        </div>
                      )}
                    </td>
                    <td className="p-3 font-mono text-[11px]">
                      {c.refunded_amount > 0 || c.status === "REVERSED" ? (
                        <span className="text-red-600 dark:text-red-400">
                          -{c.currency} {c.refunded_amount.toFixed(2)}{" "}
                          {c.reversal_reason ? `(${c.reversal_reason})` : ""}
                        </span>
                      ) : (
                        "-"
                      )}
                    </td>
                  </tr>
                ))}
                {commissions.length === 0 && (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-slate-400">
                      Nenhuma comissão registrada ainda.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
