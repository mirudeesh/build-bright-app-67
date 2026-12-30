import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";

const MAX_SHARED_CONTENT_CHARS = 32000;
const MAX_SHARED_PROMPT_CHARS = 8000;
const SHARE_ID_REGEX = /^[A-Za-z0-9_-]{16,64}$/;

export const POST_AUTH_NEXT_KEY = "liqueno_post_auth_next";

export function isValidShareId(shareId?: string | null): shareId is string {
  return Boolean(shareId && SHARE_ID_REGEX.test(shareId));
}

export function getSafeNextPath(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^\/shared\/[A-Za-z0-9_-]{16,64}$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function savePendingNextPath(path: string | null) {
  try {
    if (path && getSafeNextPath(path)) {
      sessionStorage.setItem(POST_AUTH_NEXT_KEY, path);
    } else {
      sessionStorage.removeItem(POST_AUTH_NEXT_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function consumePendingNextPath(fallbackSearch?: string): string | null {
  if (fallbackSearch) {
    const params = new URLSearchParams(fallbackSearch);
    const fromQuery = getSafeNextPath(params.get("next"));
    if (fromQuery) {
      savePendingNextPath(null);
      return fromQuery;
    }
  }
  try {
    const fromStorage = getSafeNextPath(sessionStorage.getItem(POST_AUTH_NEXT_KEY));
    if (fromStorage) {
      sessionStorage.removeItem(POST_AUTH_NEXT_KEY);
      return fromStorage;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function generateShareId(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}`.slice(0, 24).padEnd(16, "0");
}

export interface SharedMessageDoc {
  id: string;
  createdBy: string;
  prompt?: string;
  content: string;
  createdAt?: unknown;
}

/**
 * Stores ONLY the user prompt (optional) and this single assistant reply in Firestore
 * (`shared_messages/{shareId}`) and returns its shareable URL (`/shared/{shareId}`).
 * Never includes any other messages from the conversation.
 */
export async function createSharedMessageUrl(
  content: string,
  prompt?: string
): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error("Please sign in to share a message.");
  }

  const trimmed = content.trim().slice(0, MAX_SHARED_CONTENT_CHARS);
  if (!trimmed) {
    throw new Error("Nothing to share.");
  }

  const trimmedPrompt = typeof prompt === "string"
    ? prompt.trim().slice(0, MAX_SHARED_PROMPT_CHARS)
    : "";

  const shareId = generateShareId();
  const payload: {
    id: string;
    createdBy: string;
    content: string;
    prompt?: string;
    createdAt: ReturnType<typeof serverTimestamp>;
  } = {
    id: shareId,
    createdBy: currentUser.uid,
    content: trimmed,
    createdAt: serverTimestamp(),
  };
  if (trimmedPrompt) {
    payload.prompt = trimmedPrompt;
  }

  await setDoc(doc(db, "shared_messages", shareId), payload);

  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "https://liqueno.cloud.run";
  return `${origin}/shared/${shareId}`;
}

export async function fetchSharedMessage(shareId: string): Promise<SharedMessageDoc | null> {
  if (!isValidShareId(shareId)) return null;
  const snap = await getDoc(doc(db, "shared_messages", shareId));
  if (!snap.exists()) return null;
  const data = snap.data();
  if (typeof data?.content !== "string" || !data.content.trim()) return null;
  return {
    id: String(data.id || shareId),
    createdBy: String(data.createdBy || ""),
    prompt: typeof data.prompt === "string" && data.prompt.trim() ? data.prompt : undefined,
    content: data.content,
    createdAt: data.createdAt,
  };
}
