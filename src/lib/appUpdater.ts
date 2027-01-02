export type PlatformKey = "android" | "ios" | "windows" | "macos" | "linux";

export interface DesktopUpdateStatus {
  state: "checking" | "available" | "downloading" | "downloaded" | "not-available" | "error";
  version?: string;
  percent?: number;
  message?: string;
}

export interface LiquenoDesktopBridge {
  isDesktop: true;
  platform: "win32" | "darwin" | "linux" | string;
  version: string;
  checkForUpdates: () => Promise<{ ok: boolean; version?: string; error?: string }>;
  downloadUpdate: () => Promise<{ ok: boolean; error?: string }>;
  installUpdate: () => void;
  onUpdateStatus: (cb: (status: DesktopUpdateStatus) => void) => () => void;
}

declare global {
  const __APP_VERSION__: string;
  const __APP_BUILD_ID__: string;
  interface Window {
    liquenoDesktop?: LiquenoDesktopBridge;
  }
}

export const GITHUB_REPO = "mirudeesh/build-bright-app-67";
export const GITHUB_RELEASES_URL = `https://github.com/${GITHUB_REPO}/releases`;
export const LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;

export const APP_VERSION: string =
  typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "1.7.0";
export const APP_BUILD_ID: string =
  typeof __APP_BUILD_ID__ !== "undefined" ? __APP_BUILD_ID__ : "";

export interface ReleaseAssetMap {
  android?: string;
  ios?: string;
  windows?: string;
  macos?: string;
  linuxAppImage?: string;
  linuxDeb?: string;
}

export interface LatestReleaseInfo {
  tagName: string;
  version: string;
  url: string;
  publishedAt?: string;
  assets: ReleaseAssetMap;
}

export function getDesktopBridge(): LiquenoDesktopBridge | undefined {
  if (typeof window === "undefined") return undefined;
  return window.liquenoDesktop;
}

export function getCurrentAppVersion(): string {
  return getDesktopBridge()?.version || APP_VERSION;
}

export function detectPlatform(): PlatformKey {
  if (typeof window === "undefined") return "windows";
  const bridge = getDesktopBridge();
  if (bridge) {
    if (bridge.platform === "win32") return "windows";
    if (bridge.platform === "darwin") return "macos";
    if (bridge.platform === "linux") return "linux";
  }
  const ua = (navigator.userAgent || "").toLowerCase();
  if (/android/.test(ua)) return "android";
  if (/iphone|ipad|ipod/.test(ua)) return "ios";
  if (/macintosh|mac os x/.test(ua)) return "macos";
  if (/linux/.test(ua)) return "linux";
  return "windows";
}

export function isCapacitorNative(): boolean {
  if (typeof window === "undefined") return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

export function normalizeVersion(raw: string): number[] {
  return raw
    .trim()
    .replace(/^v/i, "")
    .split(/[^0-9]+/)
    .filter(Boolean)
    .map((n) => parseInt(n, 10));
}

export function isNewerVersion(remote: string, current: string): boolean {
  const r = normalizeVersion(remote);
  const c = normalizeVersion(current);
  const len = Math.max(r.length, c.length, 3);
  for (let i = 0; i < len; i++) {
    const rv = r[i] ?? 0;
    const cv = c[i] ?? 0;
    if (rv !== cv) return rv > cv;
  }
  return false;
}

export async function checkForWebUpdate(): Promise<{
  hasUpdate: boolean;
  remoteVersion?: string;
  remoteBuildId?: string;
}> {
  if (typeof window === "undefined" || !import.meta.env.PROD) {
    return { hasUpdate: false };
  }
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, {
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return { hasUpdate: false };
    const data = (await res.json()) as { version?: string; buildId?: string };
    const hasNewBuild = Boolean(data.buildId && APP_BUILD_ID && data.buildId !== APP_BUILD_ID);
    const hasNewVersion = Boolean(data.version && isNewerVersion(data.version, APP_VERSION));
    return {
      hasUpdate: hasNewBuild || hasNewVersion,
      remoteVersion: data.version,
      remoteBuildId: data.buildId,
    };
  } catch {
    return { hasUpdate: false };
  }
}

export async function applyWebUpdate(): Promise<void> {
  try {
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg?.waiting) {
        reg.waiting.postMessage({ type: "SKIP_WAITING" });
      }
      if (reg) {
        await reg.update().catch(() => {});
      }
      if (navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ type: "CLEAR_CACHES" });
      }
    }
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {
    // Reload regardless so browser fetches fresh index & bundle
  }
  window.location.reload();
}

export async function fetchLatestRelease(): Promise<LatestReleaseInfo | null> {
  try {
    const res = await fetch(LATEST_RELEASE_API, {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      tag_name?: string;
      html_url?: string;
      published_at?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    };
    const tagName = data.tag_name || "";
    const assets: ReleaseAssetMap = {};
    for (const a of data.assets || []) {
      const name = (a.name || "").toLowerCase();
      const url = a.browser_download_url;
      if (!url) continue;
      if (name.endsWith(".apk")) assets.android = url;
      else if (name.endsWith(".ipa")) assets.ios = url;
      else if (name.endsWith(".exe")) assets.windows = url;
      else if (name.endsWith(".dmg")) assets.macos = url;
      else if (name.endsWith(".appimage")) assets.linuxAppImage = url;
      else if (name.endsWith(".deb")) assets.linuxDeb = url;
    }
    return {
      tagName,
      version: tagName.replace(/^v/i, ""),
      url: data.html_url || GITHUB_RELEASES_URL,
      publishedAt: data.published_at,
      assets,
    };
  } catch {
    return null;
  }
}
