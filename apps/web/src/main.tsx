import "@/lib/semester-runtime";
import "@/components/PWA/installStore";
import ReactDOM from "react-dom/client";
import { RouterProvider } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import { router } from "@/router";

import * as Sentry from "@sentry/browser";
import "@/lib/chunk-recovery";
import { recordClientError } from "@/lib/client-diagnostics";
import { registerSW } from "virtual:pwa-register";

import "./app/globals.css";

// Initialize Sentry
if (import.meta.env.PROD) {
  Sentry.init({
    dsn: "https://3e4ce572387315b4836eef74073f576d@o4506077215064064.ingest.sentry.io/4506077218275328",
    tracesSampleRate: 1,
    debug: false,
    replaysSessionSampleRate: 0.1,
    environment: import.meta.env.MODE,
    enabled: true,
    integrations: [
      Sentry.breadcrumbsIntegration(),
      Sentry.globalHandlersIntegration(),
    ],
    beforeSend: (event) => {
      const error = event.exception?.values?.[0];
      if (error) recordClientError(error.type);
      return event;
    },
  });
}

// Offline cache + push. Registration can fail for reasons outside our control
// (blocked or dropped sw.js download, private modes, headless crawlers); the
// app works without it, so record the failure locally instead of throwing an
// unhandled rejection into error monitoring.
if ("serviceWorker" in navigator) {
  registerSW({
    immediate: true,
    onRegisterError: (error) => recordClientError(error),
  });
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <HelmetProvider>
    <RouterProvider router={router} />
  </HelmetProvider>,
);
