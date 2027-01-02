import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Laptop,
  Loader2,
  RefreshCw,
  Smartphone,
  Terminal,
  Apple,
  Monitor,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import {
  applyWebUpdate,
  checkForWebUpdate,
  detectPlatform,
  fetchLatestRelease,
  getCurrentAppVersion,
  getDesktopBridge,
  GITHUB_RELEASES_URL,
  isNewerVersion,
  type DesktopUpdateStatus,
  type LatestReleaseInfo,
  type PlatformKey,
} from "@/lib/appUpdater";

interface AppsAndUpdatesCardProps {
  canInstallPrompt: boolean;
  isInstalled: boolean;
  isIos: boolean;
  promptInstall: () => Promise<"accepted" | "dismissed" | "unavailable">;
}

const PLATFORM_LABELS: Record<PlatformKey, string> = {
  android: "Android",
  ios: "iOS",
  windows: "Windows",
  macos: "macOS",
  linux: "Linux",
};

export function AppsAndUpdatesCard({
  canInstallPrompt,
  isInstalled,
  isIos,
  promptInstall,
}: AppsAndUpdatesCardProps) {
  const { toast } = useToast();
  const currentVersion = getCurrentAppVersion();
  const platform = detectPlatform();
  const desktopBridge = getDesktopBridge();

  const [checking, setChecking] = useState(false);
  const [webUpdateAvailable, setWebUpdateAvailable] = useState(false);
  const [applyingWeb, setApplyingWeb] = useState(false);
  const [release, setRelease] = useState<LatestReleaseInfo | null>(null);
  const [desktopStatus, setDesktopStatus] = useState<DesktopUpdateStatus | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetchLatestRelease().then((info) => {
      if (active && info) setRelease(info);
    });
    const unsub = desktopBridge?.onUpdateStatus((st) => {
      if (!active) return;
      setDesktopStatus(st);
      if (st.state === "not-available") {
        setStatusMessage(`You're on the latest desktop version (v${currentVersion}).`);
      } else if (st.state === "available") {
        setStatusMessage(`Desktop update v${st.version} is available.`);
      } else if (st.state === "downloaded") {
        setStatusMessage(`v${st.version} downloaded — ready to restart & update.`);
      } else if (st.state === "error") {
        setStatusMessage(st.message || "Could not check desktop updates.");
      }
    });
    return () => {
      active = false;
      unsub?.();
    };
  }, [desktopBridge, currentVersion]);

  const handleCheckUpdates = async () => {
    setChecking(true);
    setStatusMessage(null);
    try {
      const [webRes, latestRel] = await Promise.all([
        checkForWebUpdate(),
        fetchLatestRelease(),
      ]);
      if (latestRel) setRelease(latestRel);
      setWebUpdateAvailable(webRes.hasUpdate);

      if (desktopBridge) {
        const dRes = await desktopBridge.checkForUpdates();
        if (!dRes.ok && dRes.error) {
          setStatusMessage(dRes.error);
        }
        return;
      }

      if (webRes.hasUpdate) {
        setStatusMessage(
          `Update${webRes.remoteVersion ? ` v${webRes.remoteVersion}` : ""} is ready to apply in-app.`
        );
      } else if (latestRel?.version && isNewerVersion(latestRel.version, currentVersion)) {
        setStatusMessage(`Newer installer release v${latestRel.version} is available below.`);
      } else {
        setStatusMessage(`You're up to date on v${currentVersion}.`);
      }
    } finally {
      setChecking(false);
    }
  };

  const hasNewerBinary = Boolean(release?.version && isNewerVersion(release.version, currentVersion));
  const releasesFallback = release?.url || GITHUB_RELEASES_URL;

  const platformRows: Array<{
    key: PlatformKey;
    title: string;
    subtitle: string;
    icon: React.ReactNode;
    primaryUrl: string;
    primaryLabel: string;
    secondaryUrl?: string;
    secondaryLabel?: string;
  }> = [
    {
      key: "android",
      title: "Android",
      subtitle: "Direct APK · Live web sync",
      icon: <Smartphone className="h-4 w-4 shrink-0" />,
      primaryUrl: release?.assets.android || releasesFallback,
      primaryLabel: release?.assets.android ? "Download .apk" : "View release",
    },
    {
      key: "ios",
      title: "iOS",
      subtitle: "Unsigned .ipa (AltStore/Sideloadly) or Safari PWA",
      icon: <Apple className="h-4 w-4 shrink-0" />,
      primaryUrl: release?.assets.ios || releasesFallback,
      primaryLabel: release?.assets.ios ? "Download .ipa" : "View release",
    },
    {
      key: "windows",
      title: "Windows",
      subtitle: "NSIS installer · In-app auto-update",
      icon: <Monitor className="h-4 w-4 shrink-0" />,
      primaryUrl: release?.assets.windows || releasesFallback,
      primaryLabel: release?.assets.windows ? "Download .exe" : "View release",
    },
    {
      key: "macos",
      title: "macOS",
      subtitle: "Apple Silicon & Intel · In-app auto-update",
      icon: <Laptop className="h-4 w-4 shrink-0" />,
      primaryUrl: release?.assets.macos || releasesFallback,
      primaryLabel: release?.assets.macos ? "Download .dmg" : "View release",
    },
    {
      key: "linux",
      title: "Linux",
      subtitle: "AppImage & Debian · In-app auto-update",
      icon: <Terminal className="h-4 w-4 shrink-0" />,
      primaryUrl: release?.assets.linuxAppImage || releasesFallback,
      primaryLabel: release?.assets.linuxAppImage ? "AppImage" : "View release",
      secondaryUrl: release?.assets.linuxDeb,
      secondaryLabel: release?.assets.linuxDeb ? ".deb" : undefined,
    },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2 flex-wrap">
          <span className="flex items-center gap-2">
            <Download className="h-5 w-5" />
            Apps &amp; Updates
          </span>
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full border border-border bg-muted/50 text-foreground">
              v{currentVersion} · {PLATFORM_LABELS[platform]}
            </span>
            {isInstalled && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                Installed
              </span>
            )}
          </div>
        </CardTitle>
        <CardDescription>
          Download Liqueno for Android, iOS, Windows, macOS, and Linux — and update directly inside the app.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* In-app update controls */}
        <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="text-xs space-y-0.5">
              <p className="font-medium text-foreground">In-app Updates</p>
              <p className="text-muted-foreground">
                {statusMessage ||
                  (release?.tagName
                    ? `Latest release: ${release.tagName}. Web & mobile UI updates apply in-place.`
                    : "Check for the latest app and installer updates.")}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {desktopStatus?.state === "downloaded" ? (
                <Button
                  type="button"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => desktopBridge?.installUpdate()}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Restart &amp; Update
                </Button>
              ) : desktopStatus?.state === "available" ? (
                <Button
                  type="button"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => void desktopBridge?.downloadUpdate()}
                >
                  <Download className="h-3.5 w-3.5" />
                  Download v{desktopStatus.version}
                </Button>
              ) : webUpdateAvailable ? (
                <Button
                  type="button"
                  size="sm"
                  className="gap-1.5"
                  disabled={applyingWeb}
                  onClick={async () => {
                    setApplyingWeb(true);
                    await applyWebUpdate();
                  }}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${applyingWeb ? "animate-spin" : ""}`} />
                  {applyingWeb ? "Updating..." : "Update in App"}
                </Button>
              ) : null}

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                disabled={checking || desktopStatus?.state === "downloading"}
                onClick={handleCheckUpdates}
              >
                {checking || desktopStatus?.state === "downloading" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                {desktopStatus?.state === "downloading"
                  ? `Downloading ${Math.round(desktopStatus.percent || 0)}%`
                  : checking
                    ? "Checking..."
                    : "Check for updates"}
              </Button>
            </div>
          </div>

          {hasNewerBinary && !desktopBridge && (
            <p className="text-[11px] text-amber-600 dark:text-amber-400">
              A newer release ({release?.tagName}) is available in the downloads list below.
            </p>
          )}
        </div>

        {/* Instant PWA install option */}
        {!isInstalled && canInstallPrompt && (
          <Button
            type="button"
            className="w-full gap-2"
            onClick={async () => {
              const outcome = await promptInstall();
              if (outcome === "accepted") {
                toast({ description: "Liqueno app installed on your device!" });
              }
            }}
          >
            <Download className="h-4 w-4" />
            Install Liqueno App (Instant)
          </Button>
        )}

        {/* All 5 platform downloads */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {platformRows.map((row) => {
            const isCurrent = row.key === platform;
            return (
              <div
                key={row.key}
                className={`rounded-lg border p-3 flex flex-col justify-between gap-2.5 ${
                  isCurrent
                    ? "border-primary/50 bg-primary/5"
                    : "border-border bg-background/40"
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <div className="mt-0.5 text-foreground">{row.icon}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-medium text-foreground">{row.title}</span>
                      {isCurrent && (
                        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-primary/15 text-primary">
                          This device
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-snug mt-0.5">
                      {row.subtitle}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <Button asChild size="sm" variant={isCurrent ? "default" : "outline"} className="h-7 px-2.5 text-xs gap-1 flex-1">
                    <a href={row.primaryUrl} target="_blank" rel="noopener noreferrer">
                      <Download className="h-3 w-3" />
                      {row.primaryLabel}
                    </a>
                  </Button>
                  {row.secondaryUrl && row.secondaryLabel && (
                    <Button asChild size="sm" variant="outline" className="h-7 px-2.5 text-xs gap-1">
                      <a href={row.secondaryUrl} target="_blank" rel="noopener noreferrer">
                        {row.secondaryLabel}
                      </a>
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {isIos && !isInstalled && (
          <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground space-y-1">
            <p className="font-medium text-foreground">Instant iPhone / iPad install (no sideload needed)</p>
            <p>1. Open in <strong>Safari</strong> and tap <strong>Share</strong>.</p>
            <p>2. Tap <strong>Add to Home Screen</strong> → <strong>Add</strong>.</p>
          </div>
        )}

        <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1">
          <span>All official builds are hosted on GitHub Releases.</span>
          <a
            href={GITHUB_RELEASES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-foreground hover:underline"
          >
            All releases
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </CardContent>
    </Card>
  );
}
