import React, { useEffect, useState } from "react";
import { Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { ShieldAlert } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { getAuthHeaders } from "../lib/apiClient";
import { hasActivePasswordRecoveryFlag } from "../lib/supabase";

/**
 * Guard de rota administrativa (/admin/*).
 * Nunca confia em localStorage, e-mail hardcoded ou flags editáveis pelo cliente:
 * consulta exclusivamente GET /api/admin/referrals/me validado no servidor via JWT + banco.
 */
export const AdminProtectedRoute: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const { user, isLoading, isPasswordRecovery } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [checkingServer, setCheckingServer] = useState(true);
  const [serverIsAdmin, setServerIsAdmin] = useState(false);

  useEffect(() => {
    let active = true;
    if (isLoading) return;

    if (!user) {
      setCheckingServer(false);
      setServerIsAdmin(false);
      return;
    }

    setCheckingServer(true);
    (async () => {
      try {
        const headers = await getAuthHeaders();
        if (!headers.Authorization) {
          if (active) setServerIsAdmin(false);
          return;
        }
        const res = await fetch("/api/admin/referrals/me", {
          headers,
          credentials: "same-origin",
        });
        const json = (await res.json().catch(() => ({}))) as { isAdmin?: boolean };
        if (active) {
          setServerIsAdmin(Boolean(res.ok && json.isAdmin === true));
        }
      } catch {
        if (active) setServerIsAdmin(false);
      } finally {
        if (active) setCheckingServer(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [user?.id, isLoading]);

  if (isLoading || (user && checkingServer)) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center p-6 space-y-4">
        <div className="w-10 h-10 rounded-full border-3 border-emerald-500 border-t-transparent animate-spin" />
        <span className="text-xs font-mono text-slate-500 dark:text-slate-400 font-semibold tracking-wider uppercase animate-pulse">
          Validando Autorização Administrativa...
        </span>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (isPasswordRecovery || hasActivePasswordRecoveryFlag()) {
    return <Navigate to="/reset-password" replace />;
  }

  if (!serverIsAdmin) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="max-w-md w-full p-6 rounded-2xl bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/60 text-center space-y-4 shadow-sm">
          <ShieldAlert className="w-10 h-10 text-red-500 mx-auto" />
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">
            Acesso Não Autorizado
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            A área administrativa de parceiros é restrita a administradores verificados pelo servidor.
          </p>
          <button
            type="button"
            onClick={() => navigate("/app", { replace: true })}
            className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
          >
            Voltar ao App
          </button>
        </div>
      </div>
    );
  }

  return children ? <>{children}</> : <Outlet />;
};
