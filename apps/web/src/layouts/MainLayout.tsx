import { AppBadge } from "@/components/PWA/AppBadge";
import { useLocation, useParams, useRoutes } from "react-router-dom";
import { Suspense, useEffect, useState } from "react";
import { ErrorBoundary } from "react-error-boundary";
import ModsError from "@/app/[lang]/(mods-pages)/error";
import { SidebarProvider, SidebarInset } from "@courseweb/ui";
import { CalendarProvider } from "@/components/Calendar/calendar_hook";
import { HeaderPortalProvider } from "@/components/Portal/HeaderPortal";
import { ChatProvider, useChatContext } from "@/components/Chat/ChatProvider";
import { ChatFAB } from "@/components/Chat/ChatFAB";
import Header from "@/components/Header";
import BottomNav from "@/components/BottomNav";
import ConsoleLogger from "@/components/ConsoleLogger";
import AppSidebar from "@/components/AppSidebar";
import { useCookies } from "react-cookie";
import { CourseDialogProvider } from "@/components/Courses/CourseDialog";
import CommandPalette from "@/components/CommandPalette/CommandPalette";
import CustomCSSInjector from "@/components/CustomCSS/CustomCSSInjector";
import SeasonalEffects from "@/components/Seasonal/SeasonalEffects";
import AnnouncementBar from "@/components/Alerts/AnnouncementBar";
import CourseSelectionBar from "@/components/Alerts/CourseSelectionBar";
import NewSemesterBar from "@/components/Alerts/NewSemesterBar";
import ReviewPromptBar from "@/components/Alerts/ReviewPromptBar";
import useDictionary from "@/dictionaries/useDictionary";
import { lazyWithRetry } from "@/lib/chunk-recovery";
import { router } from "@/router";

const getMainRouteChildren = () => {
  const langRoute = router.routes[0]?.children?.find(
    (route) => route.path === "/:lang",
  );
  const mainRoute = langRoute?.children?.find((route) =>
    route.children?.some((child) => child.path === "today"),
  );
  return mainRoute?.children ?? [];
};

const InstallHint = lazyWithRetry(
  () => import("@/components/PWA/PWAInstallPrompt"),
);

const WhatsNewDialogDynamic = lazyWithRetry(
  () => import("@/components/Changelog/WhatsNewDialog"),
);

const ChatContainerDynamic = lazyWithRetry(() =>
  import("@/components/Chat/ChatContainer").then((module) => ({
    default: module.ChatContainer,
  })),
);

const ChatContainerWhenOpen = () => {
  const { isOpen } = useChatContext();
  // Load on first open, then stay mounted so closing keeps the conversation.
  const [hasOpened, setHasOpened] = useState(isOpen);

  useEffect(() => {
    if (isOpen) setHasOpened(true);
  }, [isOpen]);

  if (!hasOpened) return null;

  return (
    <Suspense fallback={null}>
      <ChatContainerDynamic />
    </Suspense>
  );
};

const MainLayout = () => {
  const { lang } = useParams<{ lang: string }>();
  const location = useLocation();
  const dict = useDictionary();
  const [cookies] = useCookies(["sidebar:state"]);
  const defaultOpen = (cookies["sidebar:state"] ?? "true") === "true";
  const dialogState =
    location.state && typeof location.state === "object"
      ? (location.state as { dialog?: { background?: unknown } }).dialog
      : undefined;
  const backgroundLocation =
    dialogState?.background && typeof dialogState.background === "object"
      ? dialogState.background
      : location;
  const page = useRoutes(getMainRouteChildren(), backgroundLocation);

  return (
    <ChatProvider>
      <HeaderPortalProvider>
        <CalendarProvider>
          <SidebarProvider defaultOpen={defaultOpen}>
            <CourseDialogProvider>
              <ConsoleLogger />
              <AppBadge />
              <AppSidebar
                lang={lang === "en" ? "en" : lang === "zh-cn" ? "zh-cn" : "zh"}
              />
              <SidebarInset className="min-w-0 overflow-x-hidden">
                <Header />
                <AnnouncementBar />
                <CourseSelectionBar />
                <NewSemesterBar />
                <ReviewPromptBar />
                <div className="pt-4 pb-[calc(var(--bottom-nav-height)+env(safe-area-inset-bottom))] md:pb-0 md:pl-2">
                  <ErrorBoundary FallbackComponent={ModsError}>
                    <Suspense
                      fallback={
                        <div className="flex flex-col gap-4 px-4">
                          <div className="flex flex-col gap-4">
                            <span className="text-muted-foreground font-medium">
                              {dict.common.loading}
                            </span>
                            <div className="h-2 w-36 bg-muted rounded-full animate-pulse"></div>
                          </div>
                        </div>
                      }
                    >
                      {page}
                    </Suspense>
                  </ErrorBoundary>
                </div>
              </SidebarInset>
              <BottomNav />
              <ChatContainerWhenOpen />
              <ChatFAB />
              <CommandPalette />
              <CustomCSSInjector />
              <SeasonalEffects />
              <Suspense fallback={null}>
                <WhatsNewDialogDynamic />
                <InstallHint />
              </Suspense>
            </CourseDialogProvider>
          </SidebarProvider>
        </CalendarProvider>
      </HeaderPortalProvider>
    </ChatProvider>
  );
};

export default MainLayout;
