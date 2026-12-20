import { Language } from "@/types/settings";
import { useNavigate, useParams } from "react-router-dom";
import { WebStorageStateStore } from "oidc-client-ts";
import { PropsWithChildren, useEffect, useState, useMemo } from "react";
import {
  AuthProvider,
  AuthProviderProps,
  hasAuthParams,
  useAuth,
} from "react-oidc-context";
import { consumePostSigninRedirect } from "@/lib/credentialStorage";
import { trackEvent } from "@/lib/analytics";

const RefreshOnLoad = () => {
  const auth = useAuth();
  const [hasTriedSignin, setHasTriedSignin] = useState(false);

  // automatically sign-in
  useEffect(() => {
    if (
      !hasAuthParams() &&
      !auth.isAuthenticated &&
      !auth.activeNavigator &&
      !auth.isLoading &&
      !hasTriedSignin
    ) {
      // Check if user exists in local storage before signing in
      if (auth.user !== null) {
        // Only trigger sign-in if no user exists in storage
        auth.signinSilent();
      }
      setHasTriedSignin(true);
    }
  }, [auth, hasTriedSignin]);

  return <></>;
};

const OidcAuthProvider = ({ children }: PropsWithChildren) => {
  const navigate = useNavigate();
  const routeLang = useParams().lang;
  const language: Language =
    routeLang === "en" || routeLang === "zh-cn" ? routeLang : "zh";

  const oidcConfig = useMemo(() => {
    return {
      authority: import.meta.env.VITE_NTHUMODS_AUTH_URL!,
      client_id: import.meta.env.VITE_AUTH_CLIENT_ID!,
      redirect_uri: import.meta.env.VITE_NTHUMODS_AUTH_REDIRECT!,
      silent_redirect_uri: import.meta.env.VITE_NTHUMODS_AUTH_SILENT_REDIRECT!,
      scope: "openid profile offline_access email kv calendar planner",
      userStore: new WebStorageStateStore({ store: window.localStorage }),
      automaticSilentRenew: true,
      onSigninCallback() {
        trackEvent("login", { method: "oidc" });
        trackEvent("auth_action", { action: "login_success", method: "oidc" });
        navigate(consumePostSigninRedirect());
      },
      ui_locales: language,
      post_logout_redirect_uri: window.location.origin,
    } as AuthProviderProps;
  }, [language, navigate]);

  return (
    <AuthProvider {...oidcConfig}>
      <RefreshOnLoad />
      {children}
    </AuthProvider>
  );
};

export default OidcAuthProvider;
