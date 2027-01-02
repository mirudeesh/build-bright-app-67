import { useEffect, useState } from "react";
import { RefreshCw, X, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  applyWebUpdate,
  checkForWebUpdate,
  getDesktopBridge,
  type DesktopUpdateStatus,
} from "@/lib/appUpdater";

export function AppUpdateBanner() {
  const [webUpdate, setWebUpdate] = useState<{ version?: string } | null>(null);
  const [desktopStatus, setDesktopStatus] = useState<DesktopUpdateStatus | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    let active = true;
    const checkWeb = async () => {
      const res = await checkForWebUpdate();
      if (active && res.hasUpdate) {
        setWebUpdate({ version: res.remoteVersion });
        setDismissed(false);
      }
    };

    const initialTimer = window.setTimeout(() => void checkWeb(), 4000);
    const interval = window.setInterval(() => void checkWeb(), 5 * 60 * 1000);
    const onFocus = () => void checkWeb();
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);

    const bridge = getDesktopBridge();
    const unsubDesktop = bridge?.onUpdateStatus((status) => {
      if (!active) return;
      setDesktopStatus(status);
      if (status.state === "available" || status.state === "downloaded") {
        setDismissed(false);
      }
    });

    return () => {
      active = false;
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onFocus);
      unsubDesktop?.();
    };
  }, []);

  if (dismissed) return null;

  // Desktop Electron native update ready or available
  if (desktopStatus?.state === "downloaded") {
    return (
      <div className="fixed bottom-4 right-4 z-50 max-w-sm rounded-xl border border-border bg-card p-3.5 shadow-xl text-card-foreground flex items-start gap-3">
        <RefreshCw className="h-4 w-4 mt-0.5 shrink-0 text-emerald-400" />
        <div className="flex-1 space-y-2 text-xs">
          <p className="font-semibold text-foreground">
            Update v{desktopStatus.version || "new"} ready
          </p>
          <p className="text-muted-foreground">
            Restart Liqueno to apply the update right in the app.
          </p>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              className="h-7 px-3 text-xs"
              onClick={() => getDesktopBridge()?.installUpdate()}
            >
              Restart &amp; Update
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs"
              onClick={() => setDismissed(true)}
            >
              Later
            </Button>
          </div>
        </div>
        <button
          type="button"
          aria-label="Dismiss update notification"
          onClick={() => setDismissed(true)}
          className="text-muted-foreground hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  if (desktopStatus?.state === "available" || desktopStatus?.state === "downloading") {
    return (
      <div className="fixed bottom-4 right-4 z-50 max-w-sm rounded-xl border border-border bg-card p-3.5 shadow-xl text-card-foreground flex items-start gap-3">
        <Download className="h-4 w-4 mt-0.5 shrink-0 text-primary" />
        <div className="flex-1 space-y-2 text-xs">
          <p className="font-semibold text-foreground">
            {desktopStatus.state === "downloading"
              ? `Downloading v${desktopStatus.version || "new"} (${Math.round(desktopStatus.percent || 0)}%)`
              : `Liqueno v${desktopStatus.version || "new"} is available`}
          </p>
          {desktopStatus.state === "available" && (
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                className="h-7 px-3 text-xs"
                onClick={() => void getDesktopBridge()?.downloadUpdate()}
              >
                Download &amp; Update
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-xs"
                onClick={() => setDismissed(true)}
              >
                Later
              </Button>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (!webUpdate) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 max-w-sm rounded-xl border border-border bg-card p-3.5 shadow-xl text-card-foreground flex items-start gap-3">
      <RefreshCw className={`h-4 w-4 mt-0.5 shrink-0 text-emerald-400 ${applying ? "animate-spin" : ""}`} />
      <div className="flex-1 space-y-2 text-xs">
        <p className="font-semibold text-foreground">
          {webUpdate.version ? `Liqueno v${webUpdate.version} is live` : "A new version of Liqueno is ready"}
        </p>
        <p className="text-muted-foreground">
          Tap below to update directly in the app without reinstalling.
        </p>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            className="h-7 px-3 text-xs gap-1.5"
            disabled={applying}
            onClick={async () => {
              setApplying(true);
              await applyWebUpdate();
            }}
          >
            <RefreshCw className={`h-3 w-3 ${applying ? "animate-spin" : ""}`} />
            {applying ? "Updating..." : "Update now"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs"
            onClick={() => setDismissed(true)}
          >
            Later
          </Button>
        </div>
      </div>
      <button
        type="button"
        aria-label="Dismiss update notification"
        onClick={() => setDismissed(true)}
        className="text-muted-foreground hover:text-foreground"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
