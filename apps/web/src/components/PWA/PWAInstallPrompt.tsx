import { useState, useEffect } from "react";
import { Download, Smartphone } from "lucide-react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@courseweb/ui";
import useDictionary from "@/dictionaries/useDictionary";
import { trackEvent } from "@/lib/analytics";

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
  prompt(): Promise<void>;
}

declare global {
  interface WindowEventMap {
    beforeinstallprompt: BeforeInstallPromptEvent;
  }
}

const PWAInstallPrompt = () => {
  const dict = useDictionary();
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstallable, setIsInstallable] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);

  useEffect(() => {
    // Check if it's iOS
    const isIOSDevice = /iPad|iPhone|iPod/.test(navigator.userAgent);
    setIsIOS(isIOSDevice);

    // Check if app is already running in standalone mode
    const isInStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      // @ts-ignore
      window.navigator.standalone === true;
    setIsStandalone(isInStandalone);

    // Listen for beforeinstallprompt event (Android/Chrome)
    const handleBeforeInstallPrompt = (e: BeforeInstallPromptEvent) => {
      // Keep the default mini-infobar to help more users discover PWA installation
      // Stash the event so it can be triggered later by our custom button
      setDeferredPrompt(e);
      setIsInstallable(true);
      trackEvent("pwa_lifecycle", {
        action: "prompt_available",
        platform: isIOSDevice ? "ios" : "web",
      });
    };

    // Listen for app installed event
    const handleAppInstalled = () => {
      trackEvent("pwa_lifecycle", {
        action: "installed",
        platform: isIOSDevice ? "ios" : "web",
      });
      setIsInstallable(false);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    // For iOS, check if it's installable (not in standalone and is iOS Safari)
    if (isIOSDevice && !isInStandalone) {
      // Check if it's Safari
      const isSafari =
        /Safari/.test(navigator.userAgent) &&
        !/Chrome/.test(navigator.userAgent);
      if (isSafari) {
        setIsInstallable(true);
      }
    }

    return () => {
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt,
      );
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    trackEvent("pwa_lifecycle", {
      action: "prompt_click",
      platform: isIOS ? "ios" : "web",
    });
    if (deferredPrompt) {
      // Show the install prompt for Android/Chrome
      try {
        await deferredPrompt.prompt();
        const choiceResult = await deferredPrompt.userChoice;

        trackEvent("pwa_lifecycle", {
          action:
            choiceResult.outcome === "accepted"
              ? "prompt_accepted"
              : "prompt_dismissed",
          platform: choiceResult.platform || "web",
        });

        setDeferredPrompt(null);
        setIsInstallable(false);
      } catch (error) {
        console.error("Error showing install prompt:", error);
        // Fallback to instructions dialog
        trackEvent("pwa_lifecycle", {
          action: "instructions_open",
          platform: isIOS ? "ios" : "web",
        });
        setShowInstructions(true);
      }
    } else {
      // Show instructions dialog for iOS or unsupported browsers
      trackEvent("pwa_lifecycle", {
        action: "instructions_open",
        platform: isIOS ? "ios" : "web",
      });
      setShowInstructions(true);
    }
  };

  // Don't show the button if app is already installed or not installable
  if (isStandalone || !isInstallable) {
    return null;
  }

  const InstallInstructionsContent = () => (
    <div className="flex flex-col gap-4">
      {isIOS ? (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-2 text-sm">
            <span className="bg-muted px-2 py-1 rounded text-muted-foreground">
              1
            </span>
            <span>{dict.pwa.ios.share}</span>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <span className="bg-muted px-2 py-1 rounded text-muted-foreground">
              2
            </span>
            <span>{dict.pwa.ios.home_screen}</span>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <span className="bg-muted px-2 py-1 rounded text-muted-foreground">
              3
            </span>
            <span>{dict.pwa.ios.confirm}</span>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-muted-foreground">
            {dict.pwa.android.intro}
          </p>
          <div className="flex items-center gap-2 text-sm">
            <span className="bg-muted px-2 py-1 rounded text-muted-foreground">
              1
            </span>
            <span>{dict.pwa.android.address_bar}</span>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <span className="bg-muted px-2 py-1 rounded text-muted-foreground">
              2
            </span>
            <span>{dict.pwa.android.menu}</span>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      <Button
        onClick={handleInstallClick}
        variant="ghost"
        size="sm"
        className="w-full justify-start gap-2 text-sm font-medium"
      >
        <Download className="h-4 w-4" />
        {dict.pwa.install}
      </Button>

      <Dialog open={showInstructions} onOpenChange={setShowInstructions}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Smartphone className="h-5 w-5" />
              {dict.pwa.title}
            </DialogTitle>
            <DialogDescription className="leading-relaxed">
              {dict.pwa.description}
            </DialogDescription>
          </DialogHeader>
          <InstallInstructionsContent />
        </DialogContent>
      </Dialog>
    </>
  );
};

export default PWAInstallPrompt;
