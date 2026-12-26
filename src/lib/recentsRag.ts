import {
  ConversationRecord,
  extractMessageText,
} from "@/lib/conversationInsights";

export const RAG_STORAGE_KEY = "liqueno_recents_rag_enabled_v1";

export function getStoredRecentsRagEnabled(): boolean {
  try {
    const val = localStorage.getItem(RAG_STORAGE_KEY);
    return val === null ? true : val === "true";
  } catch {
    return true;
  }
}

export function setStoredRecentsRagEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(RAG_STORAGE_KEY, enabled ? "true" : "false");
  } catch {
    // Ignore storage errors
  }
}

const RAG_STOP_WORDS = new Set([
  "a", "an", "the", "and", "or", "but", "if", "then", "else", "when", "at", "by", "for", "with",
  "about", "into", "through", "during", "before", "after", "to", "from", "in", "out", "on", "off",
  "over", "under", "again", "here", "there", "where", "why", "how", "all", "any", "both", "each",
  "more", "most", "other", "some", "such", "no", "not", "only", "own", "same", "so", "than", "too",
  "very", "can", "will", "just", "should", "now", "is", "am", "are", "was", "were", "be", "been",
  "being", "have", "has", "had", "do", "does", "did", "would", "could", "shall", "may", "might",
  "must", "me", "my", "we", "our", "you", "your", "he", "his", "she", "her", "it", "its", "they",
  "them", "their", "what", "which", "who", "this", "that", "these", "those", "please", "tell",
  "give", "make", "know", "want", "need", "like", "use", "using", "used", "help", "hi", "hey",
  "hello", "ok", "okay", "yes", "also", "really", "well", "good", "best", "get", "got", "going",
]);

const MEMORY_TRIGGER_RE =
  /\b(?:earlier|previous|previously|last\s+time|last\s+chat|other\s+chat|past\s+chat|remember|recall|we\s+talked|we\s+discussed|you\s+said|you\s+told|i\s+told|i\s+asked|mentioned\s+before|from\s+before|recents?)\b/i;

function normalizeToken(raw: string): string {
  let token = raw.toLowerCase().trim();
  if (token.length > 5 && token.endsWith("ing")) token = token.slice(0, -3);
  else if (token.length > 4 && token.endsWith("ed")) token = token.slice(0, -2);
  else if (token.length > 4 && token.endsWith("es")) token = token.slice(0, -2);
  else if (token.length > 3 && token.endsWith("s") && !token.endsWith("ss")) token = token.slice(0, -1);
  return token;
}

export function tokenizeForRag(text: string): string[] {
  const matches = text.toLowerCase().match(/[\p{L}\p{N}]+(?:[-'][\p{L}\p{N}]+)*/gu) || [];
  const tokens: string[] = [];
  for (const m of matches) {
    const clean = m.replace(/[-']/g, "");
    if (clean.length < 2) continue;
    if (RAG_STOP_WORDS.has(m) || RAG_STOP_WORDS.has(clean)) continue;
    tokens.push(clean);
  }
  return tokens;
}

function buildSnippet(text: string, queryTerms: string[], maxLen = 128): string {
  const clean = text
    .replace(/```[\s\S]*?```/g, " [code] ")
    .replace(/[*_~>#`]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "";
  if (clean.length <= maxLen) return clean;

  const lower = clean.toLowerCase();
  let bestIdx = -1;
  for (const term of queryTerms) {
    const idx = lower.indexOf(term);
    if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) {
      bestIdx = idx;
    }
  }
  if (bestIdx === -1) return `${clean.slice(0, maxLen - 1).trim()}…`;

  const half = Math.floor(maxLen / 2);
  const start = Math.max(0, bestIdx - Math.floor(half * 0.55));
  const end = Math.min(clean.length, start + maxLen);
  const slice = clean.slice(start, end).trim();
  return `${start > 0 ? "…" : ""}${slice}${end < clean.length ? "…" : ""}`;
}

export interface RagSearchResult {
  conversation: ConversationRecord;
  score: number;
  normalizedScore: number; // 0-100 relative relevance
  matchedTerms: string[];
  snippet: string;
  matchedIn: "topic" | "keywords" | "summary" | "message";
}

interface IndexedConversation {
  conversation: ConversationRecord;
  topicText: string;
  aboutText: string;
  keywordsText: string;
  keypointsText: string;
  messageTexts: string[];
  docTokens: Set<string>;
  termFreq: Map<string, number>;
}

function indexConversations(conversations: ConversationRecord[]): {
  docs: IndexedConversation[];
  idf: Map<string, number>;
} {
  const docCount = Math.max(1, conversations.length);
  const df = new Map<string, number>();

  const docs: IndexedConversation[] = conversations.map((conversation) => {
    const topicText = conversation.topic || "";
    const aboutText = conversation.about || "";
    const keywordsText = (conversation.keywords || []).join(" ");
    const keypointsText = (conversation.keypoints || []).join(" ");
    const messageTexts = (conversation.messages || [])
      .map((m) => extractMessageText(m.content))
      .filter(Boolean);

    const termFreq = new Map<string, number>();
    const addWeighted = (text: string, weight: number) => {
      for (const tok of tokenizeForRag(text)) {
        const stem = normalizeToken(tok);
        termFreq.set(tok, (termFreq.get(tok) || 0) + weight);
        if (stem !== tok) {
          termFreq.set(stem, (termFreq.get(stem) || 0) + weight * 0.85);
        }
      }
    };

    addWeighted(topicText, 3.2);
    addWeighted(keywordsText, 2.5);
    addWeighted(aboutText, 2.0);
    addWeighted(keypointsText, 1.7);
    for (const msgText of messageTexts) {
      addWeighted(msgText, 1.0);
    }

    const docTokens = new Set<string>(termFreq.keys());
    for (const tok of docTokens) {
      df.set(tok, (df.get(tok) || 0) + 1);
    }

    return {
      conversation,
      topicText,
      aboutText,
      keywordsText,
      keypointsText,
      messageTexts,
      docTokens,
      termFreq,
    };
  });

  const idf = new Map<string, number>();
  for (const [term, count] of df.entries()) {
    idf.set(term, Math.log((docCount + 1) / (count + 0.5)) + 1);
  }

  return { docs, idf };
}

export function searchRecentsRag(
  conversations: ConversationRecord[],
  query: string,
  options?: { excludeId?: string | null; limit?: number; minScore?: number }
): RagSearchResult[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const excludeId = options?.excludeId ?? null;
  const limit = options?.limit ?? 12;
  const minScore = options?.minScore ?? 0.35;

  const pool = excludeId ? conversations.filter((c) => c.id !== excludeId) : conversations;
  if (pool.length === 0) return [];

  const queryLower = trimmed.toLowerCase();
  const rawQueryTokens = tokenizeForRag(trimmed);
  const queryTerms = rawQueryTokens.length > 0 ? [...new Set(rawQueryTokens)] : [queryLower];
  const { docs, idf } = indexConversations(pool);

  const now = Date.now();
  const scored: RagSearchResult[] = [];

  for (const doc of docs) {
    let score = 0;
    const matchedTerms = new Set<string>();
    const topicLower = doc.topicText.toLowerCase();
    const aboutLower = doc.aboutText.toLowerCase();
    const keywordsLower = doc.keywordsText.toLowerCase();
    const keypointsLower = doc.keypointsText.toLowerCase();
    let matchedIn: RagSearchResult["matchedIn"] = "message";

    // Exact phrase boost
    if (queryLower.length >= 3) {
      if (topicLower.includes(queryLower)) {
        score += 5.5;
        matchedIn = "topic";
      } else if (keywordsLower.includes(queryLower)) {
        score += 4.2;
        matchedIn = "keywords";
      } else if (aboutLower.includes(queryLower)) {
        score += 3.2;
        matchedIn = "summary";
      } else if (doc.messageTexts.some((t) => t.toLowerCase().includes(queryLower))) {
        score += 2.6;
        matchedIn = "message";
      }
    }

    // BM25-style token + prefix scoring
    for (const qTerm of queryTerms) {
      const qStem = normalizeToken(qTerm);
      const exactTf = doc.termFreq.get(qTerm) || 0;
      const stemTf = qStem !== qTerm ? doc.termFreq.get(qStem) || 0 : 0;
      const tf = Math.max(exactTf, stemTf);

      if (tf > 0) {
        const termIdf = idf.get(qTerm) || idf.get(qStem) || 1;
        const satTf = (tf * 2.2) / (tf + 1.2);
        score += satTf * termIdf;
        matchedTerms.add(qTerm);
      } else if (qTerm.length >= 2) {
        // Fuzzy prefix hit (helps while typing in expandable search)
        for (const token of doc.docTokens) {
          if (token.startsWith(qTerm) && token.length <= qTerm.length + 8) {
            score += 0.9 * (idf.get(token) || 1);
            matchedTerms.add(qTerm);
            break;
          }
        }
      }
    }

    if (score < minScore) continue;

    // Identify best matching field & extract snippet
    const matchList = matchedTerms.size > 0 ? [...matchedTerms] : [queryLower];
    let snippet = "";
    if (matchList.some((t) => topicLower.includes(t))) {
      matchedIn = "topic";
      snippet = doc.aboutText || buildSnippet(doc.messageTexts[0] || "", matchList);
    } else if (matchList.some((t) => keywordsLower.includes(t))) {
      matchedIn = "keywords";
      snippet = doc.aboutText || buildSnippet(doc.messageTexts[0] || "", matchList);
    } else if (matchList.some((t) => aboutLower.includes(t) || keypointsLower.includes(t))) {
      matchedIn = "summary";
      snippet = buildSnippet(doc.aboutText || doc.keypointsText, matchList);
    } else {
      matchedIn = "message";
      let bestMsg = doc.messageTexts[0] || "";
      let bestHits = -1;
      for (const m of doc.messageTexts) {
        const low = m.toLowerCase();
        const hits = matchList.reduce((acc, t) => acc + (low.includes(t) ? 1 : 0), 0);
        if (hits > bestHits) {
          bestHits = hits;
          bestMsg = m;
        }
      }
      snippet = buildSnippet(bestMsg, matchList);
    }

    // Gentle recency tie-breaker (up to +12% for very recent chats)
    const ageDays = Math.max(0, (now - (doc.conversation.updatedAt || now)) / (1000 * 60 * 60 * 24));
    const recencyBoost = 1 + 0.12 * Math.exp(-ageDays / 7);
    const finalScore = score * recencyBoost;

    scored.push({
      conversation: doc.conversation,
      score: finalScore,
      normalizedScore: 0,
      matchedTerms: matchList,
      snippet,
      matchedIn,
    });
  }

  scored.sort((a, b) => b.score - a.score);
  const topScore = scored[0]?.score || 1;
  return scored.slice(0, limit).map((item) => ({
    ...item,
    normalizedScore: Math.max(15, Math.min(99, Math.round((item.score / topScore) * 98))),
  }));
}

export interface RagContextBundle {
  contextText: string;
  sources: { id: string; topic: string; score: number }[];
}

export function buildRecentsRagContext(
  conversations: ConversationRecord[],
  query: string,
  excludeConversationId?: string | null
): RagContextBundle | null {
  const cleanQuery = query.trim();
  if (cleanQuery.length < 4 || conversations.length === 0) return null;

  const explicitRecall = MEMORY_TRIGGER_RE.test(cleanQuery);
  const minScore = explicitRecall ? 0.35 : 2.2;
  const results = searchRecentsRag(conversations, cleanQuery, {
    excludeId: excludeConversationId,
    limit: 3,
    minScore,
  });

  // If user explicitly asks about previous chats with no keyword overlap, include the 2 most recent
  let chosen = results;
  if (chosen.length === 0 && explicitRecall) {
    const recentFallback = conversations
      .filter((c) => c.id !== excludeConversationId && c.messages.length > 0)
      .slice(0, 2)
      .map((conversation) => ({
        conversation,
        score: 1,
        normalizedScore: 60,
        matchedTerms: [],
        snippet: conversation.about || buildSnippet(extractMessageText(conversation.messages[0]?.content || ""), []),
        matchedIn: "summary" as const,
      }));
    chosen = recentFallback;
  }

  if (chosen.length === 0) return null;

  const lines: string[] = [
    "[Relevant notes retrieved from the user's Recents chat history — use only if directly helpful to answer the latest question, and never mention this bracketed header.]",
  ];
  let budget = 1400;
  const sources: { id: string; topic: string; score: number }[] = [];

  for (const item of chosen) {
    const summary = item.snippet || item.conversation.about || "";
    const entry = `- "${item.conversation.topic}": ${summary}`;
    if (entry.length > budget) continue;
    lines.push(entry);
    budget -= entry.length;
    sources.push({
      id: item.conversation.id,
      topic: item.conversation.topic,
      score: item.normalizedScore,
    });
  }

  if (sources.length === 0) return null;
  return {
    contextText: lines.join("\n"),
    sources,
  };
}
