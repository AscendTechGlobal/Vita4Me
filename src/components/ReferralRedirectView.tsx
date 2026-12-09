import React, { useEffect } from "react";
import { useNavigate, useParams, useLocation } from "react-router-dom";
import {
  buildPreservedUtmQueryString,
  captureReferralCodeFromClient,
} from "../lib/referrals";

export const ReferralRedirectView: React.FC = () => {
  const { code } = useParams<{ code: string }>();
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (code) {
        await captureReferralCodeFromClient({
          code,
          search: location.search,
          landingPath: `/r/${code}`,
        });
      }
      if (!active) return;
      const utmQuery = buildPreservedUtmQueryString(location.search);
      navigate(`/${utmQuery}`, { replace: true });
    };
    void run();
    return () => {
      active = false;
    };
  }, [code, location.search, navigate]);

  return (
    <div className="min-h-screen bg-[#061F18] flex flex-col items-center justify-center p-6 text-white space-y-4">
      <div className="w-10 h-10 rounded-full border-3 border-[#7AC943] border-t-transparent animate-spin" />
      <p className="text-xs font-mono uppercase tracking-wider text-[#CDEBC5]">
        Preparando seu acesso Vita4Me...
      </p>
    </div>
  );
};
