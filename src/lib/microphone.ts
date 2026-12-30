export type MicPermissionState = "granted" | "prompt" | "denied" | "busy" | "unavailable";

export const MIC_BLOCKED_HINT =
  "Tap the sliders icon next to liqueno.cloud.run → Permissions → Microphone → Allow.";

export const MIC_DEVICE_HINT =
  "If it stays blocked, also check Phone Settings → Apps → your browser (or Liqueno) → Permissions → Microphone → Allow.";

export async function getMicrophonePermissionState(): Promise<MicPermissionState> {
  if (typeof navigator === "undefined") return "unavailable";
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
    return "prompt";
  }
  if (navigator.permissions && typeof navigator.permissions.query === "function") {
    try {
      const status = await navigator.permissions.query({
        name: "microphone" as PermissionName,
      });
      if (status.state === "granted" || status.state === "denied" || status.state === "prompt") {
        return status.state;
      }
    } catch {
      // Safari / older WebViews may throw for "microphone" in permissions.query
    }
  }
  return "prompt";
}

/**
 * Watches microphone permission changes live (Permissions API + tab focus/visibility)
 * so the UI unlocks automatically the moment the user allows microphone access.
 */
export function subscribeToMicrophonePermission(
  onChange: (state: MicPermissionState) => void
): () => void {
  let active = true;
  let statusObj: PermissionStatus | null = null;

  const refresh = () => {
    void getMicrophonePermissionState().then((state) => {
      if (active) onChange(state);
    });
  };

  if (typeof navigator !== "undefined" && navigator.permissions?.query) {
    navigator.permissions
      .query({ name: "microphone" as PermissionName })
      .then((status) => {
        if (!active) return;
        statusObj = status;
        onChange(
          status.state === "granted" || status.state === "denied" || status.state === "prompt"
            ? status.state
            : "prompt"
        );
        status.onchange = () => {
          if (!active) return;
          onChange(
            status.state === "granted" || status.state === "denied" || status.state === "prompt"
              ? status.state
              : "prompt"
          );
        };
      })
      .catch(() => {
        // Ignore browsers that don't support querying microphone permission
      });
  }

  const handleVisibility = () => {
    if (document.visibilityState === "visible") refresh();
  };

  if (typeof window !== "undefined") {
    window.addEventListener("focus", refresh);
  }
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibility);
  }

  return () => {
    active = false;
    if (statusObj) {
      statusObj.onchange = null;
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("focus", refresh);
    }
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", handleVisibility);
    }
  };
}

/**
 * Triggers the native browser/app microphone permission prompt inside a user gesture,
 * then immediately stops the temporary stream so SpeechRecognition can claim the mic.
 */
export async function requestMicrophonePermission(): Promise<MicPermissionState> {
  if (typeof navigator === "undefined") return "unavailable";
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
    return "unavailable";
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // Ignore stop errors
      }
    });
    return "granted";
  } catch (err) {
    const name = (err as { name?: string })?.name || "";
    if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
      return "denied";
    }
    if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      return "unavailable";
    }
    if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") {
      return "busy";
    }
    return "prompt";
  }
}
