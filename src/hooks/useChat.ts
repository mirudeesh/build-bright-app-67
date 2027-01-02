import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from "firebase/firestore";
import { useToast } from "@/hooks/use-toast";
import { auth, db } from "@/lib/firebase";
import {
  ChatMessageRecord,
  computeConversationInsights,
  ConversationRecord,
  sanitizeMessagesForStorage,
} from "@/lib/conversationInsights";
import { getStoredVoiceAutoDetect, getStoredVoiceLanguage } from "@/lib/voiceConfig";
import { buildRecentsRagContext, getStoredRecentsRagEnabled } from "@/lib/recentsRag";
import {
  describeFallbackReason,
  getChatEndpoint,
  getImageEndpoint,
  getModelOption,
  getStoredModelId,
} from "@/lib/modelConfig";

const CODE_HINT_RE =
  /\b(?:html|css|javascript|typescript|react|tsx|jsx|python|java|c\+\+|rust|golang|sql|json|svg|component|slider|carousel|button|navbar|api|script|function|app|website|code|regex)\b/i;

const IMAGE_CREATE_RE =
  /\b(?:create|generate|make|draw|paint|design|render|sketch)\s+(?:me\s+)?(?:an?\s+|the\s+)?(?:image|picture|photo|logo|sticker|illustration|art|artwork|poster|wallpaper|avatar|icon|drawing|sketch|portrait|banner|thumbnail)\b/i;

const MAKE_IT_RE =
  /^(?:please\s+|pls\s+|yo\s+)?(?:make\s+it|do\s+it|generate\s+it|create\s+it|render\s+it|draw\s+it|go\s+ahead|yes[,\s]+(?:make|do|create|generate)\s+it|build\s+it)[!.?\s]*$/i;

function extractPromptFromMarkdown(text: string): string | null {
  const promptBlock = /```(?:prompt|image-prompt)\s*\n([\s\S]*?)```/i.exec(text);
  if (promptBlock?.[1]?.trim()) {
    return promptBlock[1].trim();
  }
  return null;
}

function findLatestPromptAndImage(history: Message[]): { prompt: string; image?: string } | null {
  for (let i = history.length - 1; i >= 0; i--) {
    const msg = history[i];
    if (msg.role !== "assistant") continue;
    const text =
      typeof msg.content === "string"
        ? msg.content
        : msg.content
            .filter((p) => p.type === "text" && p.text)
            .map((p) => p.text || "")
            .join("\n");
    const prompt = extractPromptFromMarkdown(text);
    if (prompt) {
      let refImage: string | undefined;
      for (let j = i - 1; j >= 0; j--) {
        const prev = history[j];
        if (prev.role === "user" && Array.isArray(prev.content)) {
          const imgPart = prev.content.find((p) => p.type === "image_url" && p.image_url?.url);
          if (imgPart?.image_url?.url) {
            refImage = imgPart.image_url.url;
            break;
          }
        }
        if (prev.role === "user") break;
      }
      return { prompt, image: refImage };
    }
  }
  return null;
}

export type Message = ChatMessageRecord;

const STORAGE_PREFIX = "liqueno_conversations_v1_";
const MAX_LOCAL_CONVERSATIONS = 40;
const MAX_MESSAGES_JSON_BYTES = 180000;

function generateConversationId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().replace(/-/g, "").slice(0, 24);
  }
  return `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function readLocalConversations(uid: string): ConversationRecord[] {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is ConversationRecord => Boolean(item?.id && Array.isArray(item?.messages)))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  } catch {
    return [];
  }
}

function writeLocalConversations(uid: string, list: ConversationRecord[]) {
  try {
    const compact = list.slice(0, MAX_LOCAL_CONVERSATIONS).map((c) => ({
      ...c,
      messages: sanitizeMessagesForStorage(c.messages),
    }));
    localStorage.setItem(`${STORAGE_PREFIX}${uid}`, JSON.stringify(compact));
  } catch {
    // Ignore localStorage quota errors
  }
}

function serializeMessagesForFirestore(messages: Message[]): string {
  let sanitized = sanitizeMessagesForStorage(messages);
  let json = JSON.stringify(sanitized);
  while (json.length > MAX_MESSAGES_JSON_BYTES && sanitized.length > 2) {
    sanitized = sanitized.slice(2);
    json = JSON.stringify(sanitized);
  }
  if (json.length > MAX_MESSAGES_JSON_BYTES) {
    json = "[]";
  }
  return json;
}

function toMillis(value: unknown): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === "number") return value;
  return Date.now();
}

async function readSseStream(
  body: ReadableStream<Uint8Array>,
  onDelta: (fullAssistantText: string) => void
): Promise<string> {
  let assistantContent = "";
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  onDelta("");

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let newlineIndex: number;
    while ((newlineIndex = buffer.indexOf("\n")) !== -1) {
      let line = buffer.slice(0, newlineIndex);
      buffer = buffer.slice(newlineIndex + 1);
      if (line.endsWith("\r")) line = line.slice(0, -1);
      if (line.startsWith(":") || line.trim() === "") continue;
      if (!line.startsWith("data: ")) continue;

      const jsonStr = line.slice(6).trim();
      if (jsonStr === "[DONE]") return assistantContent;

      try {
        const parsed = JSON.parse(jsonStr);
        const delta = parsed.choices?.[0]?.delta?.content;
        if (delta) {
          assistantContent += delta;
          onDelta(assistantContent);
        }
      } catch {
        buffer = line + "\n" + buffer;
        break;
      }
    }
  }

  return assistantContent;
}

export const useChat = (userId?: string | null, isIncognito = false) => {
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const { toast } = useToast();

  // Track which conversation IDs are confirmed created in Firestore
  const remoteIdsRef = useRef<Set<string>>(new Set());
  const writeQueueRef = useRef<Map<string, Promise<void>>>(new Map());
  const conversationsRef = useRef<ConversationRecord[]>([]);
  conversationsRef.current = conversations;

  // Hydrate conversations whenever signed-in user changes
  useEffect(() => {
    remoteIdsRef.current.clear();
    writeQueueRef.current.clear();
    if (!userId) {
      setConversations([]);
      setActiveConversationId(null);
      setMessages([]);
      return;
    }

    const local = readLocalConversations(userId);
    setConversations(local);

    let cancelled = false;
    setHistoryLoading(true);

    const loadRemote = async () => {
      try {
        const convRef = collection(db, "users", userId, "conversations");
        const q = query(convRef, orderBy("updatedAt", "desc"));
        const snap = await getDocs(q);
        if (cancelled) return;

        const remoteList: ConversationRecord[] = [];
        snap.forEach((docSnap) => {
          const data = docSnap.data();
          let parsedMsgs: Message[] = [];
          try {
            const raw = JSON.parse(String(data.messagesJson || "[]"));
            if (Array.isArray(raw)) parsedMsgs = raw;
          } catch {
            parsedMsgs = [];
          }
          remoteIdsRef.current.add(docSnap.id);
          remoteList.push({
            id: docSnap.id,
            topic: String(data.topic || "New conversation"),
            about: String(data.about || ""),
            customTitle: Boolean(data.customTitle),
            keywords: Array.isArray(data.keywords) ? data.keywords.map(String) : [],
            keypoints: Array.isArray(data.keypoints) ? data.keypoints.map(String) : [],
            messages: parsedMsgs,
            createdAt: toMillis(data.createdAt),
            updatedAt: toMillis(data.updatedAt),
          });
        });

        // Merge local-only unsynced conversations with remote
        const mergedMap = new Map<string, ConversationRecord>();
        for (const item of remoteList) mergedMap.set(item.id, item);
        for (const item of readLocalConversations(userId)) {
          const existing = mergedMap.get(item.id);
          if (!existing || item.updatedAt > existing.updatedAt) {
            mergedMap.set(item.id, item);
          }
        }
        const merged = [...mergedMap.values()].sort((a, b) => b.updatedAt - a.updatedAt);
        setConversations(merged);
        writeLocalConversations(userId, merged);
      } catch (err) {
        console.warn("Could not load remote conversations (using local cache):", err);
      } finally {
        if (!cancelled) setHistoryLoading(false);
      }
    };

    void loadRemote();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const persistConversationToFirestore = useCallback(
    async (uid: string, record: ConversationRecord) => {
      const prev = writeQueueRef.current.get(record.id) || Promise.resolve();
      const task = prev
        .catch(() => {})
        .then(async () => {
          const docRef = doc(db, "users", uid, "conversations", record.id);
          const topic = (record.topic || "New conversation").slice(0, 120);
          const about = (record.about || "").slice(0, 300);
          const keywords = record.keywords.slice(0, 12).map((k) => String(k).slice(0, 40));
          const keypoints = record.keypoints.slice(0, 10).map((k) => String(k).slice(0, 200));
          const messagesJson = serializeMessagesForFirestore(record.messages);

          try {
            if (remoteIdsRef.current.has(record.id)) {
              await updateDoc(docRef, {
                topic,
                about,
                customTitle: record.customTitle,
                keywords,
                keypoints,
                messagesJson,
                updatedAt: serverTimestamp(),
              });
            } else {
              await setDoc(docRef, {
                id: record.id,
                uid,
                topic,
                about,
                customTitle: record.customTitle,
                keywords,
                keypoints,
                messagesJson,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
              remoteIdsRef.current.add(record.id);
            }
          } catch (err) {
            console.warn("Failed to sync conversation to Firestore:", err);
          }
        });

      writeQueueRef.current.set(record.id, task);
      return task;
    },
    []
  );

  const upsertConversationState = useCallback(
    (uid: string | null | undefined, record: ConversationRecord) => {
      setConversations((prev) => {
        const next = [record, ...prev.filter((c) => c.id !== record.id)].sort(
          (a, b) => b.updatedAt - a.updatedAt
        );
        if (uid) writeLocalConversations(uid, next);
        return next;
      });
    },
    []
  );

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) || null,
    [conversations, activeConversationId]
  );

  const activeInsights = useMemo(() => {
    if (messages.length === 0) return null;
    return computeConversationInsights(
      messages,
      activeConversation?.topic,
      activeConversation?.customTitle
    );
  }, [messages, activeConversation?.topic, activeConversation?.customTitle]);

  const sendMessage = async (
    content: string | { text: string; image: string },
    options?: {
      think?: boolean;
      mode?: string;
      fromVoice?: boolean;
      forceImage?: boolean;
      referenceImage?: string;
    }
  ) => {
    let messageContent: Message["content"];
    if (typeof content === "string") {
      messageContent = content;
    } else {
      messageContent = [
        { type: "text", text: content.text },
        { type: "image_url", image_url: { url: content.image } },
      ];
    }

    const currentUser = auth.currentUser;
    if (!currentUser) {
      toast({
        title: "Error",
        description: "You must be logged in to use the chat",
        variant: "destructive",
      });
      return;
    }

    const convId = activeConversationId || generateConversationId();
    const existing = !isIncognito
      ? conversationsRef.current.find((c) => c.id === convId)
      : undefined;
    const createdAt = existing?.createdAt || Date.now();
    const userMessage: Message = { role: "user", content: messageContent };
    const nextHistory = [...messages, userMessage];

    if (!isIncognito && !activeConversationId) {
      setActiveConversationId(convId);
    }
    setMessages(nextHistory);
    setIsLoading(true);

    const initialInsights = computeConversationInsights(
      nextHistory,
      existing?.topic,
      existing?.customTitle
    );
    const initialRecord: ConversationRecord = {
      id: convId,
      ...initialInsights,
      customTitle: existing?.customTitle || false,
      messages: nextHistory,
      createdAt,
      updatedAt: Date.now(),
    };
    if (!isIncognito) {
      upsertConversationState(currentUser.uid, initialRecord);
    }

    const queryText = (typeof content === "string" ? content : content.text || "").trim();
    const attachedRefImage = typeof content === "string" ? undefined : content.image;
    const forceMakeItPrompt = options?.mode === "image" && Boolean((options as { forceImage?: boolean })?.forceImage);
    const isShortMakeIt = MAKE_IT_RE.test(queryText);
    const previousPromptBundle = isShortMakeIt ? findLatestPromptAndImage(messages) : null;
    const wantsNaturalImage =
      !CODE_HINT_RE.test(queryText) &&
      (options?.mode === "image" || IMAGE_CREATE_RE.test(queryText));

    const shouldGenerateImage =
      forceMakeItPrompt || Boolean(previousPromptBundle) || wantsNaturalImage;

    const imagePromptText = previousPromptBundle?.prompt || queryText;
    const imageRefToUse =
      attachedRefImage ||
      (options as { referenceImage?: string })?.referenceImage ||
      previousPromptBundle?.image;

    if (shouldGenerateImage && imagePromptText) {
      setIsGeneratingImage(true);
      try {
        const idToken = await currentUser.getIdToken();
        const imgResp = await fetch(getImageEndpoint(), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            prompt: imagePromptText,
            ...(imageRefToUse ? { image: imageRefToUse } : {}),
          }),
        });

        if (imgResp.ok) {
          const imgData = (await imgResp.json()) as {
            mimeType?: string;
            data?: string;
            text?: string;
          };
          if (imgData?.data) {
            const mime = imgData.mimeType || "image/png";
            const dataUrl = `data:${mime};base64,${imgData.data}`;
            const caption = imgData.text?.trim()
              ? imgData.text.trim()
              : "Here is your generated image.";
            const assistantMsg: Message = {
              role: "assistant",
              content: [
                { type: "text", text: caption },
                { type: "image_url", image_url: { url: dataUrl } },
              ],
            };
            const finalMessages: Message[] = [...nextHistory, assistantMsg];
            setMessages(finalMessages);
            if (!isIncognito) {
              const finalInsights = computeConversationInsights(
                finalMessages,
                existing?.topic,
                existing?.customTitle
              );
              const finalRecord: ConversationRecord = {
                id: convId,
                ...finalInsights,
                customTitle: existing?.customTitle || false,
                messages: finalMessages,
                createdAt,
                updatedAt: Date.now(),
              };
              upsertConversationState(currentUser.uid, finalRecord);
              void persistConversationToFirestore(currentUser.uid, finalRecord);
            }
            setIsLoading(false);
            return;
          }
        } else {
          const errBody = await imgResp.json().catch(() => ({}));
          toast({
            description:
              errBody.error || "Image renderer is busy — generating a detailed prompt instead.",
          });
        }
      } catch {
        toast({
          description: "Could not render image right now — generating a detailed prompt instead.",
        });
      } finally {
        setIsGeneratingImage(false);
      }
    }

    try {
      const chatEndpoint = getChatEndpoint();
      const idToken = await currentUser.getIdToken();
      const selectedModelId = getStoredModelId();
      const selectedModel = getModelOption(selectedModelId);

      let outgoingMessages: Message[] = nextHistory;
      if (!isIncognito && getStoredRecentsRagEnabled() && conversationsRef.current.length > 0) {
        const ragBundle = buildRecentsRagContext(conversationsRef.current, queryText, convId);
        if (ragBundle && nextHistory.length > 0) {
          const prior = nextHistory.slice(0, -1);
          const latest = nextHistory[nextHistory.length - 1];
          outgoingMessages = [
            ...prior,
            { role: "user", content: ragBundle.contextText },
            { role: "assistant", content: "Understood." },
            latest,
          ];
          toast({
            description: `Used context from ${ragBundle.sources.length} recent chat${ragBundle.sources.length === 1 ? "" : "s"}`,
          });
        }
      }

      const response = await fetch(chatEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          messages: outgoingMessages,
          think: Boolean(options?.think),
          mode: options?.mode || "default",
          model: selectedModelId,
          preferredLanguage: getStoredVoiceLanguage(),
          autoDetectLanguage: getStoredVoiceAutoDetect(),
        }),
      });

      if (!response.ok || !response.body) {
        const errorData = await response.json().catch(() => ({}));
        toast({
          title: "AI Chat Unavailable",
          description: errorData.error || "Failed to get response",
          variant: "destructive",
        });
        if (!isIncognito) {
          void persistConversationToFirestore(currentUser.uid, initialRecord);
        }
        return;
      }

      const fallbackTarget = response.headers.get("X-Liqueno-Fallback");
      const fallbackCode = response.headers.get("X-Liqueno-Fallback-Code");
      const autoRoute = response.headers.get("X-Liqueno-Route");
      if (selectedModel.id === "auto" && autoRoute && typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("liqueno:auto-route", { detail: { route: autoRoute } }));
      }
      if (fallbackTarget && (selectedModel.provider === "nvidia" || selectedModel.provider === "deepseek")) {
        const targetLabel =
          fallbackTarget === "gemini"
            ? "Gemini"
            : getModelOption(fallbackTarget).shortName;
        toast({
          description: `${selectedModel.shortName} ${describeFallbackReason(fallbackCode)} — replied with ${targetLabel} instead.`,
        });
      }

      const finalAssistantText = await readSseStream(response.body, (assistantContent) => {
        setMessages([...nextHistory, { role: "assistant", content: assistantContent }]);
      });

      const finalMessages: Message[] = finalAssistantText
        ? [...nextHistory, { role: "assistant", content: finalAssistantText }]
        : nextHistory;
      setMessages(finalMessages);

      if (!isIncognito) {
        const finalInsights = computeConversationInsights(
          finalMessages,
          existing?.topic,
          existing?.customTitle
        );
        const finalRecord: ConversationRecord = {
          id: convId,
          ...finalInsights,
          customTitle: existing?.customTitle || false,
          messages: finalMessages,
          createdAt,
          updatedAt: Date.now(),
        };
        upsertConversationState(currentUser.uid, finalRecord);
        void persistConversationToFirestore(currentUser.uid, finalRecord);
      }
    } catch (error) {
      console.error("Error sending message:", error);
      toast({
        title: "Error",
        description:
          error instanceof Error ? error.message : "Failed to send message. Please try again.",
        variant: "destructive",
      });
      setMessages(nextHistory);
      if (!isIncognito) {
        void persistConversationToFirestore(currentUser.uid, initialRecord);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const startNewChat = useCallback(() => {
    setActiveConversationId(null);
    setMessages([]);
  }, []);

  const selectConversation = useCallback((convId: string) => {
    const found = conversationsRef.current.find((c) => c.id === convId);
    if (!found) return;
    setActiveConversationId(found.id);
    setMessages(found.messages);
  }, []);

  const renameConversation = useCallback(
    async (convId: string, newTopic: string) => {
      const cleaned = newTopic.trim().slice(0, 120);
      if (!cleaned) return;
      const found = conversationsRef.current.find((c) => c.id === convId);
      if (!found) return;
      const updated: ConversationRecord = {
        ...found,
        topic: cleaned,
        customTitle: true,
        updatedAt: Date.now(),
      };
      const uid = userId || auth.currentUser?.uid;
      upsertConversationState(uid, updated);
      if (uid) {
        await persistConversationToFirestore(uid, updated);
      }
    },
    [userId, upsertConversationState, persistConversationToFirestore]
  );

  const deleteConversation = useCallback(
    async (convId: string) => {
      const uid = userId || auth.currentUser?.uid;
      setConversations((prev) => {
        const next = prev.filter((c) => c.id !== convId);
        if (uid) writeLocalConversations(uid, next);
        return next;
      });
      if (activeConversationId === convId) {
        setActiveConversationId(null);
        setMessages([]);
      }
      if (uid && remoteIdsRef.current.has(convId)) {
        try {
          await deleteDoc(doc(db, "users", uid, "conversations", convId));
          remoteIdsRef.current.delete(convId);
        } catch (err) {
          console.warn("Failed to delete remote conversation:", err);
        }
      }
    },
    [userId, activeConversationId]
  );

  const clearMessages = useCallback(() => {
    if (activeConversationId) {
      void deleteConversation(activeConversationId);
    } else {
      setMessages([]);
    }
  }, [activeConversationId, deleteConversation]);

  return {
    conversations,
    activeConversationId,
    activeConversation,
    activeInsights,
    messages,
    sendMessage,
    isLoading,
    isGeneratingImage,
    historyLoading,
    startNewChat,
    selectConversation,
    renameConversation,
    deleteConversation,
    clearMessages,
  };
};
