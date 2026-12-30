export interface ChatMessagePart {
  type: string;
  text?: string;
  image_url?: { url: string };
}

export interface ChatMessageRecord {
  role: "user" | "assistant";
  content: string | ChatMessagePart[];
}

export interface ConversationInsights {
  topic: string;
  about: string;
  keywords: string[];
  keypoints: string[];
}

export interface ConversationRecord {
  id: string;
  topic: string;
  about: string;
  customTitle: boolean;
  keywords: string[];
  keypoints: string[];
  messages: ChatMessageRecord[];
  createdAt: number;
  updatedAt: number;
}

const STOP_WORDS = new Set([
  "a", "an", "the", "and", "or", "but", "if", "then", "else", "when", "at", "by", "for", "with",
  "about", "against", "between", "into", "through", "during", "before", "after", "above", "below",
  "to", "from", "up", "down", "in", "out", "on", "off", "over", "under", "again", "further", "once",
  "here", "there", "where", "why", "how", "all", "any", "both", "each", "few", "more", "most",
  "other", "some", "such", "no", "nor", "not", "only", "own", "same", "so", "than", "too", "very",
  "s", "t", "can", "will", "just", "don", "should", "now", "is", "am", "are", "was", "were", "be",
  "been", "being", "have", "has", "had", "do", "does", "did", "would", "could", "shall", "may",
  "might", "must", "i", "me", "my", "myself", "we", "our", "ours", "you", "your", "yours", "he",
  "him", "his", "she", "her", "hers", "it", "its", "they", "them", "their", "theirs", "what",
  "which", "who", "whom", "this", "that", "these", "those", "tell", "give", "make", "know", "take",
  "want", "need", "like", "use", "using", "used", "help", "please", "thanks", "thank", "hello",
  "hi", "hey", "ok", "okay", "yes", "no", "also", "really", "very", "well", "good", "best",
  "something", "anything", "everything", "nothing", "let", "lets", "get", "got", "going", "go",
  "one", "two", "first", "second", "third", "new", "old", "way", "things", "thing", "like",
  "sure", "here's", "heres", "that's", "it's", "you're", "i'm", "don't", "can't", "won't",
  "actually", "basically", "simply", "easily", "step", "steps", "example", "below", "following",
]);

const LEADING_FILLER_RE =
  /^(?:hey|hi|hello|yo|please|pls|can you|could you|would you|will you|i want to|i need to|i'd like to|help me|tell me|explain|show me|give me|write|create|make|find|what is|what are|who is|who's|how do i|how to|how can i|why is|why do|when is|where is)\s+(?:a|an|the|about|me|some|how|to|with|for)?\s*/i;

export function extractMessageText(content: ChatMessageRecord["content"]): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      if (part?.type === "text" && typeof part.text === "string") return part.text;
      if (part?.type === "image_url") return "[image]";
      return "";
    })
    .filter(Boolean)
    .join(" ");
}

function cleanMarkdown(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_~>#]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const MINOR_TITLE_WORDS = new Set([
  "a", "an", "and", "as", "at", "but", "by", "for", "from", "in", "into", "of", "on", "or", "the", "to", "with",
]);

function toTitleCase(str: string): string {
  const words = str.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "New Chat";
  return words
    .map((word, idx) => {
      // Preserve intentional uppercase/mixed-case words (e.g., GitHub, WiFi, 4K, LG, TV, API)
      if (/[A-Z].*[A-Z]|[0-9][A-Z]|[a-z][A-Z]/.test(word)) return word;
      const lower = word.toLowerCase();
      if (idx > 0 && MINOR_TITLE_WORDS.has(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

function truncate(str: string, maxLen: number): string {
  const trimmed = str.replace(/\s+/g, " ").trim();
  if (trimmed.length <= maxLen) return trimmed;
  const sliced = trimmed.slice(0, maxLen - 1);
  const lastSpace = sliced.lastIndexOf(" ");
  return `${(lastSpace > maxLen * 0.5 ? sliced.slice(0, lastSpace) : sliced).trim()}…`;
}

export function deriveTopic(messages: ChatMessageRecord[]): string {
  const firstUser = messages.find((m) => m.role === "user");
  if (!firstUser) return "New Chat";

  let raw = extractMessageText(firstUser.content).replace(/\[image\]/g, "").trim();
  if (!raw) return "Image Analysis";

  // Remove question marks and trailing punctuation
  raw = raw.replace(/[?!.,]+$/g, "").replace(/\s+/g, " ").trim();

  // Short bare greetings (e.g., "hi", "hello", "hey") save cleanly as "Conversation"
  if (/^(?:hi+|hey+|hello+|yo+|hlo|sup|hola|namaste|vanakkam|good\s+(?:morning|afternoon|evening|night))$/i.test(raw)) {
    return "Conversation";
  }

  // Strip common conversational prefixes once or twice
  for (let i = 0; i < 2; i++) {
    const stripped = raw.replace(LEADING_FILLER_RE, "").trim();
    if (stripped.length >= 4 && stripped.length < raw.length) {
      raw = stripped;
    } else {
      break;
    }
  }

  // Keep up to 6 concise words / 44 chars
  const words = raw.split(" ").filter(Boolean);
  const short = words.slice(0, 6).join(" ");
  return truncate(toTitleCase(short), 44);
}

export function deriveAbout(messages: ChatMessageRecord[], topic: string): string {
  const firstUser = messages.find((m) => m.role === "user");
  const firstAssistant = messages.find((m) => m.role === "assistant" && extractMessageText(m.content).trim());
  const latestUser = [...messages].reverse().find((m) => m.role === "user");

  if (firstAssistant) {
    const cleanReply = cleanMarkdown(extractMessageText(firstAssistant.content));
    const firstSentence = cleanReply.split(/(?<=[.!?])\s+/)[0] || cleanReply;
    if (firstSentence.length >= 16) {
      return truncate(firstSentence, 96);
    }
  }

  if (firstUser) {
    const userText = cleanMarkdown(extractMessageText(firstUser.content)).replace(/\[image\]/g, "Shared image");
    if (userText && userText.toLowerCase() !== topic.toLowerCase()) {
      return truncate(`About: ${userText}`, 96);
    }
  }

  if (latestUser) {
    const latestText = cleanMarkdown(extractMessageText(latestUser.content));
    if (latestText) return truncate(latestText, 96);
  }

  return "Started a new chat with Liqueno";
}

export function extractKeywords(messages: ChatMessageRecord[], topic: string): string[] {
  const scores = new Map<string, { display: string; score: number }>();

  const bump = (rawWord: string, weight: number) => {
    const cleaned = rawWord.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9+#-]+$/g, "").trim();
    if (cleaned.length < 3 || cleaned.length > 28) return;
    if (/^\d+$/.test(cleaned)) return;
    const key = cleaned.toLowerCase();
    if (STOP_WORDS.has(key)) return;
    const existing = scores.get(key);
    if (existing) {
      existing.score += weight;
      // Prefer capitalized form if seen mid-sentence (e.g., Mirudeesh, Liqueno, React)
      if (/^[A-Z]/.test(cleaned) && !/^[A-Z]/.test(existing.display)) {
        existing.display = cleaned;
      }
    } else {
      scores.set(key, { display: cleaned, score: weight });
    }
  };

  // Topic terms get strong priority
  for (const w of topic.split(/\s+/)) bump(w, 4);

  for (const msg of messages) {
    const text = extractMessageText(msg.content);
    const weightBase = msg.role === "assistant" ? 1.5 : 2;

    // Emphasize markdown bold phrases (**term**) and inline code (`term`)
    for (const match of text.matchAll(/\*\*([^*]{2,36})\*\*/g)) {
      const phrase = match[1].trim().replace(/[:.]+$/, "");
      if (phrase.split(/\s+/).length <= 3) {
        for (const w of phrase.split(/\s+/)) bump(w, 3.2);
      }
    }
    for (const match of text.matchAll(/`([^`\n]{2,26})`/g)) {
      bump(match[1], 3);
    }

    // Capitalized proper nouns / acronyms inside body text
    const stripped = cleanMarkdown(text);
    for (const match of stripped.matchAll(/\b([A-Z][a-zA-Z0-9+#-]{2,}|[A-Z]{2,6})\b/g)) {
      bump(match[1], 1.8);
    }

    // General frequency across message words
    for (const word of stripped.split(/\s+/)) {
      bump(word, weightBase * 0.5);
    }
  }

  return [...scores.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map((entry) => entry.display);
}

export function extractKeypoints(messages: ChatMessageRecord[]): string[] {
  const assistantMessages = messages.filter((m) => m.role === "assistant");
  if (assistantMessages.length === 0) return [];

  const points: string[] = [];
  const seen = new Set<string>();

  const pushPoint = (candidate: string) => {
    const cleaned = cleanMarkdown(candidate).replace(/^[-*•\d.)]+\s*/, "").trim();
    if (cleaned.length < 18 || cleaned.length > 180) return;
    const norm = cleaned.toLowerCase().slice(0, 48);
    if (seen.has(norm)) return;
    seen.add(norm);
    points.push(truncate(cleaned, 110));
  };

  for (const msg of [...assistantMessages].reverse()) {
    const raw = extractMessageText(msg.content);
    const lines = raw.split(/\r?\n/);

    // First pass: headings and bullet / numbered items (highest signal)
    for (const line of lines) {
      const trimmed = line.trim();
      if (/^(?:[-*•]|\d+[.)])\s+/.test(trimmed)) {
        pushPoint(trimmed);
      } else if (/^#{1,3}\s+/.test(trimmed)) {
        pushPoint(trimmed.replace(/^#{1,3}\s+/, ""));
      }
      if (points.length >= 4) return points;
    }

    // Second pass: crisp standalone sentences (e.g. short factual replies)
    if (points.length < 4) {
      const sentences = cleanMarkdown(raw).split(/(?<=[.!?])\s+/);
      for (const s of sentences) {
        pushPoint(s);
        if (points.length >= 4) return points;
      }
    }
  }

  return points;
}

export function computeConversationInsights(
  messages: ChatMessageRecord[],
  existingTopic?: string,
  customTitle?: boolean
): ConversationInsights {
  const topic = customTitle && existingTopic?.trim() ? existingTopic.trim() : deriveTopic(messages);
  const about = deriveAbout(messages, topic);
  const keywords = extractKeywords(messages, topic);
  const keypoints = extractKeypoints(messages);
  return { topic, about, keywords, keypoints };
}

/**
 * Removes large inline base64 data URLs before persisting to Firestore / localStorage
 * so storage stays fast and under size limits.
 */
export function sanitizeMessagesForStorage(messages: ChatMessageRecord[]): ChatMessageRecord[] {
  return messages.slice(-60).map((msg) => {
    if (typeof msg.content === "string") {
      return { role: msg.role, content: msg.content.slice(0, 12000) };
    }
    return {
      role: msg.role,
      content: msg.content.map((part) => {
        if (part.type === "image_url" && part.image_url?.url?.startsWith("data:")) {
          return {
            type: "text",
            text: msg.role === "assistant" ? "[Generated image]" : "[Attached image]",
          };
        }
        return part.type === "text" && typeof part.text === "string"
          ? { type: "text", text: part.text.slice(0, 12000) }
          : { type: part.type };
      }),
    };
  });
}

export function buildHighlightRegex(terms: string[]): RegExp | null {
  const unique = Array.from(
    new Set(
      terms
        .map((t) => t.trim())
        .filter((t) => t.length >= 3 && !STOP_WORDS.has(t.toLowerCase()))
    )
  ).sort((a, b) => b.length - a.length);

  if (unique.length === 0) return null;
  const escaped = unique.slice(0, 12).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`\\b(${escaped.join("|")})\\b`, "gi");
}
