import React, { Suspense, lazy, useEffect } from "react";
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation, useOutletContext } from "react-router-dom";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { trackPageView } from "./analytics/analytics";
import { applyClientSeoForPath } from "./lib/seoRoutes";
import { CookieConsentBanner } from "./components/CookieConsentBanner";
import { hasActivePasswordRecoveryFlag } from "./lib/supabase";
import { ThemeProvider } from "./contexts/ThemeContext";
import { LanguageProvider } from "./contexts/LanguageContext";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { AdminProtectedRoute } from "./components/AdminProtectedRoute";
import { AppLayout } from "./layouts/AppLayout";
import { AuthPageView } from "./components/AuthPageView";
import { ActiveTab } from "./components/Sidebar";
import { LabExam, HealthIndicator, Medication, HealthRecord, FamilyMember, DailyHabit } from "./types";

// Lazy-loaded Views
const LandingPageView = lazy(() => import("./components/LandingPageView").then(m => ({ default: m.LandingPageView })));
const DashboardView = lazy(() => import("./components/DashboardView").then(m => ({ default: m.DashboardView })));
const ExamsCentralView = lazy(() => import("./components/ExamsCentralView").then(m => ({ default: m.ExamsCentralView })));
const IndicatorsView = lazy(() => import("./components/IndicatorsView").then(m => ({ default: m.IndicatorsView })));
const TimelineView = lazy(() => import("./components/TimelineView").then(m => ({ default: m.TimelineView })));
const MedicationsView = lazy(() => import("./components/MedicationsView").then(m => ({ default: m.MedicationsView })));
const HabitsView = lazy(() => import("./components/HabitsView").then(m => ({ default: m.HabitsView })));
const HealthAIChatView = lazy(() => import("./components/HealthAIChatView").then(m => ({ default: m.HealthAIChatView })));
const SettingsView = lazy(() => import("./components/SettingsView").then(m => ({ default: m.SettingsView })));
const AuthConfirmView = lazy(() => import("./components/AuthConfirmView").then(m => ({ default: m.AuthConfirmView })));
const ResetPasswordView = lazy(() => import("./components/ResetPasswordView").then(m => ({ default: m.ResetPasswordView })));
const LegalPageView = lazy(() => import("./components/LegalPageView").then(m => ({ default: m.LegalPageView })));
const BillingModal = lazy(() => import("./components/BillingModal").then(m => ({ default: m.BillingModal })));
const ReferralRedirectView = lazy(() => import("./components/ReferralRedirectView").then(m => ({ default: m.ReferralRedirectView })));
const ReferralAdminView = lazy(() => import("./components/ReferralAdminView").then(m => ({ default: m.ReferralAdminView })));

const LoadingSpinner = () => (
  <div className="flex items-center justify-center p-12 min-h-[300px]">
    <div className="w-8 h-8 rounded-full border-2 border-emerald-500 border-t-transparent animate-spin" />
  </div>
);

// Interface para o contexto do Outlet em AppLayout
interface AppLayoutContext {
  activeMember: FamilyMember | null;
  familyMembers: FamilyMember[];
  onSelectFamilyMember: (id: string) => void;
  exams: LabExam[];
  indicators: HealthIndicator[];
  medications: Medication[];
  records: HealthRecord[];
  todayHabit: DailyHabit;
  refreshAllData: () => void;
  onOpenExportDossierModal: () => void;
  onOpenBillingModal: () => void;
  onOpenOnboarding: () => void;
}

// ── ROTAS EMBUTIDAS EM /app ──
const TAB_ROUTES: Record<ActiveTab, string> = {
  overview: "/app",
  exams: "/app/exames",
  indicators: "/app/indicadores",
  timeline: "/app/linha-do-tempo",
  medications: "/app/medicamentos",
  habits: "/app/rotina",
  chat: "/app/assistente",
  settings: "/app/configuracoes",
  admin: "/admin/partners",
};

const DashboardRoute: React.FC = () => {
  const ctx = useOutletContext<AppLayoutContext>();
  const navigate = useNavigate();
  return (
    <DashboardView
      activeMember={ctx.activeMember}
      exams={ctx.exams}
      indicators={ctx.indicators}
      medications={ctx.medications}
      records={ctx.records}
      todayHabit={ctx.todayHabit}
      onNavigate={(tab) => navigate(TAB_ROUTES[tab] || "/app")}
      onOpenExportDossierModal={ctx.onOpenExportDossierModal}
      onOpenOnboarding={ctx.onOpenOnboarding}
    />
  );
};

const ExamsRoute: React.FC = () => {
  const ctx = useOutletContext<AppLayoutContext>();
  const navigate = useNavigate();
  return (
    <ExamsCentralView
      exams={ctx.exams}
      activeMember={ctx.activeMember}
      familyMembers={ctx.familyMembers}
      onSelectFamilyMember={ctx.onSelectFamilyMember}
      onRefreshExams={ctx.refreshAllData}
      onBack={() => navigate("/app")}
    />
  );
};

const IndicatorsRoute: React.FC = () => {
  const ctx = useOutletContext<AppLayoutContext>();
  const navigate = useNavigate();
  return (
    <IndicatorsView
      indicators={ctx.indicators}
      activeMember={ctx.activeMember}
      onRefreshIndicators={ctx.refreshAllData}
      onBack={() => navigate("/app")}
    />
  );
};

const TimelineRoute: React.FC = () => {
  const ctx = useOutletContext<AppLayoutContext>();
  const navigate = useNavigate();
  return (
    <TimelineView
      records={ctx.records}
      activeMember={ctx.activeMember}
      onRefreshRecords={ctx.refreshAllData}
      onBack={() => navigate("/app")}
    />
  );
};

const MedicationsRoute: React.FC = () => {
  const ctx = useOutletContext<AppLayoutContext>();
  const navigate = useNavigate();
  return (
    <MedicationsView
      medications={ctx.medications}
      activeMember={ctx.activeMember}
      onRefreshMedications={ctx.refreshAllData}
      onBack={() => navigate("/app")}
    />
  );
};

const HabitsRoute: React.FC = () => {
  const ctx = useOutletContext<AppLayoutContext>();
  const navigate = useNavigate();
  return (
    <HabitsView
      todayHabit={ctx.todayHabit}
      onRefreshHabit={ctx.refreshAllData}
      onBack={() => navigate("/app")}
    />
  );
};

const ChatRoute: React.FC = () => {
  const ctx = useOutletContext<AppLayoutContext>();
  const navigate = useNavigate();
  return (
    <HealthAIChatView
      activeMember={ctx.activeMember}
      exams={ctx.exams}
      indicators={ctx.indicators}
      medications={ctx.medications}
      records={ctx.records}
      onOpenBillingModal={ctx.onOpenBillingModal}
      onBack={() => navigate("/app")}
    />
  );
};

const SettingsRoute: React.FC = () => {
  const ctx = useOutletContext<AppLayoutContext>();
  const navigate = useNavigate();
  return (
    <SettingsView
      onOpenBillingModal={ctx.onOpenBillingModal}
      onOpenOnboarding={ctx.onOpenOnboarding}
      onBack={() => navigate("/app")}
    />
  );
};

const ReferralAdminRoute: React.FC = () => {
  const navigate = useNavigate();
  return <ReferralAdminView onBack={() => navigate("/app")} />;
};

// ── COMPONENTE DE WRAPPER DA LANDING PAGE COM SUPORTE A BILLING MODAL ──
const LandingPageWrapper: React.FC = () => {
  const { user, isPasswordRecovery } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [isBillingModalOpen, setIsBillingModalOpen] = React.useState(false);

  const searchParams = new URLSearchParams(location.search);
  const hashRaw = location.hash.startsWith("#") ? location.hash.slice(1) : location.hash;
  const hashParams = new URLSearchParams(hashRaw);
  const urlType = (searchParams.get("type") || hashParams.get("type") || "").toLowerCase();
  const urlErrorCode = (searchParams.get("error_code") || hashParams.get("error_code") || "").toLowerCase();
  const urlError = (searchParams.get("error") || hashParams.get("error") || "").toLowerCase();
  const urlErrorDesc = (searchParams.get("error_description") || hashParams.get("error_description") || "").toLowerCase();

  const hasRecoveryFallbackError =
    urlErrorCode === "otp_expired" ||
    urlErrorCode === "otp_disabled" ||
    (urlError === "access_denied" && (Boolean(urlErrorCode) || urlErrorDesc.includes("email link") || urlErrorDesc.includes("expired")));

  const shouldRouteToResetPassword =
    isPasswordRecovery ||
    hasActivePasswordRecoveryFlag() ||
    urlType === "recovery" ||
    location.hash.startsWith("#reset-password") ||
    hasRecoveryFallbackError;

  if (shouldRouteToResetPassword) {
    return <Navigate to={`/reset-password${location.search}${location.hash}`} replace />;
  }

  return (
    <>
      <LandingPageView
        onEnterApp={() => {
          if (user) {
            navigate("/app");
          } else {
            navigate("/login");
          }
        }}
        onOpenAuthModal={() => navigate("/login")}
        onOpenBillingModal={() => setIsBillingModalOpen(true)}
      />

      <Suspense fallback={null}>
        {isBillingModalOpen && (
          <BillingModal
            isOpen={isBillingModalOpen}
            onClose={() => setIsBillingModalOpen(false)}
          />
        )}
      </Suspense>
    </>
  );
};

// ── COMPONENTE DE CONFIRMAÇÃO DE AUTH ──
const AuthConfirmWrapper: React.FC = () => {
  const navigate = useNavigate();
  return <AuthConfirmView onGoToLogin={() => navigate("/login")} />;
};

// ── RASTREADOR CENTRAL DE ROTAS SPA (COM SANITIZAÇÃO DE URL + SEO + FALLBACK ?ref=) ──
const SpaRouteTracker: React.FC = () => {
  const location = useLocation();
  useEffect(() => {
    applyClientSeoForPath(location.pathname);
    trackPageView(location.pathname, document.title);

    const searchParams = new URLSearchParams(location.search);
    const refCode = searchParams.get("ref");
    if (refCode && refCode.trim() && !location.pathname.startsWith("/r/")) {
      void import("./lib/referrals").then(({ buildPreservedUtmQueryString, captureReferralCodeFromClient }) => {
        void captureReferralCodeFromClient({
          code: refCode,
          search: location.search,
          landingPath: location.pathname,
        });
        try {
          const cleanQuery = buildPreservedUtmQueryString(location.search);
          window.history.replaceState({}, document.title, `${location.pathname}${cleanQuery}`);
        } catch {
          // Silencioso
        }
      });
    }
  }, [location.pathname, location.search]);
  return null;
};

export function App() {
  return (
    <ThemeProvider>
      <LanguageProvider>
        <AuthProvider>
          <BrowserRouter>
            <SpaRouteTracker />
            <Suspense fallback={<LoadingSpinner />}>
              <Routes>
                {/* ── ROTAS PÚBLICAS ── */}
                <Route path="/" element={<LandingPageWrapper />} />
                <Route path="/r/:code" element={<ReferralRedirectView />} />
                <Route path="/login" element={<AuthPageView initialTab="login" />} />
                <Route path="/cadastro" element={<AuthPageView initialTab="signup" />} />
                <Route path="/auth/confirm" element={<AuthConfirmWrapper />} />
                <Route path="/reset-password" element={<ResetPasswordView />} />
                <Route path="/privacidade" element={<LegalPageView documentId="privacidade" />} />
                <Route path="/termos" element={<LegalPageView documentId="termos" />} />
                <Route path="/cookies" element={<LegalPageView documentId="cookies" />} />

                {/* ── ROTAS PROTEGIDAS /app/* ── */}
                <Route
                  path="/app"
                  element={
                    <ProtectedRoute>
                      <AppLayout />
                    </ProtectedRoute>
                  }
                >
                  <Route index element={<DashboardRoute />} />
                  <Route path="exames" element={<ExamsRoute />} />
                  <Route path="indicadores" element={<IndicatorsRoute />} />
                  <Route path="linha-do-tempo" element={<TimelineRoute />} />
                  <Route path="medicamentos" element={<MedicationsRoute />} />
                  <Route path="rotina" element={<HabitsRoute />} />
                  <Route path="assistente" element={<ChatRoute />} />
                  <Route path="configuracoes" element={<SettingsRoute />} />
                </Route>

                {/* ── ÁREA ADMINISTRATIVA MÍNIMA DO REFERRAL ENGINE (/admin/*) ── */}
                <Route path="/admin" element={<AdminProtectedRoute />}>
                  <Route index element={<Navigate to="/admin/partners" replace />} />
                  <Route path="partners" element={<ReferralAdminRoute />} />
                  <Route path="*" element={<Navigate to="/admin/partners" replace />} />
                </Route>

                {/* ── FALLBACK ── */}
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
            <CookieConsentBanner />
          </BrowserRouter>
        </AuthProvider>
      </LanguageProvider>
    </ThemeProvider>
  );
}

export default App;
