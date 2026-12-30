export type MicPermissionState = "granted" | "prompt" | "denied" | "unavailable";

export const MIC_BLOCKED_HINT =
  "Tap the icon next to liqueno.cloud.run → Permissions → Microphone → Allow, then tap Retry.";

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
    return "denied";
  }
}
