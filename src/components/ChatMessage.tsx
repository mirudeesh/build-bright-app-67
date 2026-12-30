import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { Bot, User, Copy, Check, Volume2, Square, ThumbsUp, ThumbsDown, Share2, Loader2, Sparkles, Download } from "lucide-react";
import React, { useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import liquenoLogo from "@/assets/liqueno-logo.png";
import { buildHighlightRegex } from "@/lib/conversationInsights";
import { speakWithNeuralVoice, stopAllSpeech, unlockAudioPlayback } from "@/lib/ttsClient";
import { detectLanguageCode, getStoredVoiceAutoDetect, getStoredVoiceLanguage } from "@/lib/voiceConfig";
import { createSharedMessageUrl } from "@/lib/shareMessage";

interface ChatMessageProps {
  role: "user" | "assistant";
  content: string | Array<{ type: string; text?: string; image_url?: { url: string } }>;
  promptText?: string;
  referenceImage?: string;
  onMakeIt?: (prompt: string, referenceImage?: string) => void;
  userAvatarUrl?: string | null;
  userName?: string | null;
  highlightKeywords?: string[];
  focusedKeyword?: string | null;
  highlightsEnabled?: boolean;
}

function highlightInlineText(
  node: React.ReactNode,
  regex: RegExp | null,
  focusedLower: string | null,
  keyPrefix: string
): React.ReactNode {
  if (!regex || node === null || node === undefined || typeof node === "boolean") {
    return node;
  }

  if (typeof node === "string") {
    const parts = node.split(regex);
    if (parts.length <= 1) return node;
    return parts.map((part, idx) => {
      if (idx % 2 === 1) {
        const isFocused = focusedLower !== null && part.toLowerCase() === focusedLower;
        return (
          <mark
            key={`${keyPrefix}-${idx}`}
            className={`rounded px-1 py-0.25 transition-colors ${
              isFocused
                ? "bg-amber-400 text-black font-semibold ring-1 ring-amber-600/50"
                : "bg-amber-500/20 text-amber-950 dark:bg-amber-400/20 dark:text-amber-200 font-semibold"
            }`}
          >
            {part}
          </mark>
        );
      }
      return part;
    });
  }

  if (Array.isArray(node)) {
    return node.map((child, idx) => (
      <React.Fragment key={`${keyPrefix}-a-${idx}`}>
        {highlightInlineText(child, regex, focusedLower, `${keyPrefix}-${idx}`)}
      </React.Fragment>
    ));
  }

  return node;
}

const ChatMessage = ({
  role,
  content,
  promptText,
  referenceImage,
  onMakeIt,
  userAvatarUrl,
  userName,
  highlightKeywords = [],
  focusedKeyword = null,
  highlightsEnabled = true,
}: ChatMessageProps) => {
  const isUser = role === "user";
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [feedback, setFeedback] = useState<"up" | "down" | null>(null);
  const [sharing, setSharing] = useState(false);
  const [sharedEntry, setSharedEntry] = useState<{ key: string; url: string } | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const highlightRegex = useMemo(() => {
    if (!highlightsEnabled) return null;
    if (focusedKeyword) return buildHighlightRegex([focusedKeyword]);
    return buildHighlightRegex(highlightKeywords);
  }, [highlightsEnabled, focusedKeyword, highlightKeywords]);

  const focusedLower = focusedKeyword ? focusedKeyword.toLowerCase() : null;

  const getPlainText = () =>
    typeof content === "string"
      ? content
      : content.map((c) => (c.type === "text" ? c.text || "" : "")).join(" ");

  const handleToggleSpeak = async () => {
    if (speaking) {
      stopAllSpeech();
      setSpeaking(false);
      return;
    }
    const textContent = getPlainText();
    if (!textContent.trim()) return;
    unlockAudioPlayback();
    const defaultLang = getStoredVoiceLanguage();
    const lang = getStoredVoiceAutoDetect() ? detectLanguageCode(textContent, defaultLang) : defaultLang;
    setSpeaking(true);
    await speakWithNeuralVoice({
      text: textContent,
      language: lang,
      onStart: () => setSpeaking(true),
      onEnd: () => setSpeaking(false),
      onError: (msg) => {
        setSpeaking(false);
        toast({ description: msg, variant: "destructive" });
      },
    });
  };

  const handleCopy = async () => {
    try {
      const textContent = getPlainText();
      await navigator.clipboard.writeText(textContent);
      setCopied(true);
      toast({
        description: "Message copied to clipboard",
      });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({
        description: "Failed to copy message",
        variant: "destructive",
      });
    }
  };

  const handleFeedback = (next: "up" | "down") => {
    setFeedback((prev) => {
      const updated = prev === next ? null : next;
      if (updated === "up") {
        toast({ description: "Thanks for the positive feedback!" });
      } else if (updated === "down") {
        toast({ description: "Thanks — we'll use this to improve replies." });
      }
      return updated;
    });
  };

  const handleShare = async () => {
    const textContent = getPlainText().trim();
    if (!textContent || sharing) return;

    const cleanPrompt = (promptText || "").trim();
    const cacheKey = `${cleanPrompt}\u0000${textContent}`;
    const cachedUrl = sharedEntry?.key === cacheKey ? sharedEntry.url : null;

    setSharing(true);
    try {
      const url = cachedUrl || (await createSharedMessageUrl(textContent, cleanPrompt));
      setSharedEntry({ key: cacheKey, url });

      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share({
          title: "Liqueno",
          url,
        });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast({
        description: cleanPrompt
          ? "Share link copied — recipients sign in to view this prompt and reply."
          : "Share link copied — recipients sign in to view only this message.",
      });
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") return;
      if (cachedUrl) {
        try {
          await navigator.clipboard.writeText(cachedUrl);
          toast({
            description: cleanPrompt
              ? "Share link copied — recipients sign in to view this prompt and reply."
              : "Share link copied — recipients sign in to view only this message.",
          });
          return;
        } catch {
          // Fall through
        }
      }
      toast({
        description: err instanceof Error ? err.message : "Unable to create share link",
        variant: "destructive",
      });
    } finally {
      setSharing(false);
    }
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      toast({ description: "Code copied to clipboard" });
      setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      toast({ description: "Failed to copy code", variant: "destructive" });
    }
  };

  const renderMarkdown = (text: string) => {
    return (
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          code(props) {
            const { children, className, ...rest } = props;
            const match = /language-(\w+)/.exec(className || "");
            const codeString = String(children).replace(/\n$/, "");
            const isInline = !match && !codeString.includes("\n");

            if (isInline) {
              return (
                <code className="bg-muted px-1.5 py-0.5 rounded text-sm font-mono" {...rest}>
                  {children}
                </code>
              );
            }

            const lang = match ? match[1].toLowerCase() : "";
            const isPromptBlock = lang === "prompt" || lang === "image-prompt";

            return (
              <div className="relative group/code my-2 rounded-lg overflow-hidden border border-border/60">
                <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-zinc-900/95 border-b border-white/10">
                  <span className="text-[11px] font-mono text-zinc-400">
                    {isPromptBlock ? "Detailed Image Prompt" : lang || "code"}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {isPromptBlock && onMakeIt && !isUser && (
                      <Button
                        type="button"
                        size="sm"
                        className="h-6 px-2.5 text-[11px] rounded-full gap-1 bg-blue-600 hover:bg-blue-700 text-white"
                        onClick={() => onMakeIt(codeString, referenceImage)}
                      >
                        <Sparkles className="h-3 w-3" />
                        Make it
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label="Copy code"
                      className="h-6 px-2 text-[11px] gap-1 text-zinc-300 hover:text-white hover:bg-white/10"
                      onClick={() => handleCopyCode(codeString)}
                    >
                      {copiedCode === codeString ? (
                        <>
                          <Check className="h-3 w-3 text-green-400" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </Button>
                  </div>
                </div>
                <SyntaxHighlighter
                  style={oneDark as { [key: string]: React.CSSProperties }}
                  language={isPromptBlock ? "text" : lang || "text"}
                  PreTag="div"
                  wrapLongLines={isPromptBlock}
                  customStyle={{
                    margin: 0,
                    borderRadius: 0,
                    padding: "0.85rem 1rem",
                    fontSize: "0.8125rem",
                  }}
                >
                  {codeString}
                </SyntaxHighlighter>
              </div>
            );
          },
          h1({ children }) {
            return (
              <h1 className={`text-base font-bold mt-3 mb-1.5 text-foreground ${highlightsEnabled ? "pl-2.5 border-l-2 border-amber-500" : ""}`}>
                {highlightInlineText(children, highlightRegex, focusedLower, "h1")}
              </h1>
            );
          },
          h2({ children }) {
            return (
              <h2 className={`text-[15px] font-bold mt-2.5 mb-1 text-foreground ${highlightsEnabled ? "pl-2.5 border-l-2 border-amber-500/80" : ""}`}>
                {highlightInlineText(children, highlightRegex, focusedLower, "h2")}
              </h2>
            );
          },
          h3({ children }) {
            return (
              <h3 className={`text-sm font-bold mt-2 mb-1 ${highlightsEnabled ? "text-amber-900 dark:text-amber-200" : "text-foreground"}`}>
                {highlightInlineText(children, highlightRegex, focusedLower, "h3")}
              </h3>
            );
          },
          p({ children }) {
            return (
              <p className="my-1.5 font-normal">
                {highlightInlineText(children, highlightRegex, focusedLower, "p")}
              </p>
            );
          },
          ul({ children }) {
            return (
              <ul
                className={`space-y-1 my-2 ${
                  highlightsEnabled
                    ? "pl-3 border-l-2 border-amber-500/45 bg-amber-500/[0.04] dark:bg-amber-400/[0.04] rounded-r-lg py-1.5 pr-2"
                    : "list-disc list-inside"
                }`}
              >
                {children}
              </ul>
            );
          },
          ol({ children }) {
            return (
              <ol
                className={`space-y-1 my-2 list-decimal list-inside ${
                  highlightsEnabled
                    ? "pl-3 border-l-2 border-amber-500/45 bg-amber-500/[0.04] dark:bg-amber-400/[0.04] rounded-r-lg py-1.5 pr-2"
                    : ""
                }`}
              >
                {children}
              </ol>
            );
          },
          li({ children }) {
            return (
              <li className="my-0.5">
                {highlightInlineText(children, highlightRegex, focusedLower, "li")}
              </li>
            );
          },
          a({ href, children }) {
            return (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary hover:underline"
              >
                {children}
              </a>
            );
          },
          strong({ children }) {
            return (
              <strong
                className={`font-bold ${
                  highlightsEnabled
                    ? "bg-amber-500/15 text-amber-950 dark:bg-amber-400/15 dark:text-amber-200 px-1 rounded"
                    : ""
                }`}
              >
                {children}
              </strong>
            );
          },
          blockquote({ children }) {
            return (
              <blockquote className="border-l-2 border-primary pl-3 my-2 italic">
                {highlightInlineText(children, highlightRegex, focusedLower, "bq")}
              </blockquote>
            );
          },
        }}
      >
        {text}
      </ReactMarkdown>
    );
  };

  const renderContent = () => {
    if (typeof content === "string") {
      if (isUser) {
        return (
          <p className="text-sm leading-relaxed whitespace-pre-wrap">
            {highlightInlineText(content, highlightRegex, focusedLower, "u")}
          </p>
        );
      }
      return <div className="text-sm leading-relaxed">{renderMarkdown(content)}</div>;
    }

    return (
      <div className="space-y-2">
        {content.map((item, idx) => {
          if (item.type === "text" && item.text) {
            if (isUser) {
              return (
                <p key={idx} className="text-sm leading-relaxed whitespace-pre-wrap">
                  {highlightInlineText(item.text, highlightRegex, focusedLower, `ut-${idx}`)}
                </p>
              );
            }
            return (
              <div key={idx} className="text-sm leading-relaxed">
                {renderMarkdown(item.text)}
              </div>
            );
          }
          if (item.type === "image_url" && item.image_url?.url) {
            const imgUrl = item.image_url.url;
            return (
              <div key={idx} className="space-y-1.5">
                <img
                  src={imgUrl}
                  alt={isUser ? "Uploaded" : "Generated by Liqueno"}
                  className={`${
                    isUser ? "max-w-xs" : "max-w-sm w-full"
                  } rounded-xl border border-border object-cover`}
                />
                {!isUser && (
                  <a
                    href={imgUrl}
                    download="liqueno-image.png"
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background/80 px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-accent transition-colors"
                  >
                    <Download className="h-3 w-3" />
                    Download image
                  </a>
                )}
              </div>
            );
          }
          return null;
        })}
      </div>
    );
  };

  return (
    <div
      className={`flex gap-3 ${isUser ? "justify-end" : "justify-start"} animate-in fade-in slide-in-from-bottom-2 duration-300`}
    >
      {!isUser && (
        <Avatar
          className="h-8 w-8 border-2 border-primary/20 shrink-0 select-none"
          onContextMenu={(e) => e.preventDefault()}
        >
          <AvatarImage src={liquenoLogo} alt="Liqueno" draggable={false} />
          <AvatarFallback className="bg-primary text-primary-foreground">
            <Bot className="h-4 w-4" />
          </AvatarFallback>
        </Avatar>
      )}

      <div className="relative group max-w-[85%] md:max-w-[80%]">
        <div
          className={`rounded-2xl px-4 py-2.5 ${
            isUser
              ? "bg-chat-user-bg text-chat-user-text"
              : "bg-chat-ai-bg text-chat-ai-text border border-border"
          }`}
        >
          {renderContent()}
        </div>

        {!isUser && (
          <div className="mt-1.5 flex items-center gap-0.5 pl-0.5">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Copy message"
              title="Copy"
              className="h-8 w-8 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/60"
              onClick={handleCopy}
            >
              {copied ? (
                <Check className="h-4 w-4 text-green-500" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Good response"
              aria-pressed={feedback === "up"}
              title="Like"
              className={`h-8 w-8 rounded-full hover:bg-muted/60 ${
                feedback === "up"
                  ? "text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
              onClick={() => handleFeedback("up")}
            >
              <ThumbsUp className={`h-4 w-4 ${feedback === "up" ? "fill-current" : ""}`} />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Bad response"
              aria-pressed={feedback === "down"}
              title="Dislike"
              className={`h-8 w-8 rounded-full hover:bg-muted/60 ${
                feedback === "down"
                  ? "text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
              onClick={() => handleFeedback("down")}
            >
              <ThumbsDown className={`h-4 w-4 ${feedback === "down" ? "fill-current" : ""}`} />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={speaking ? "Stop reading message" : "Read message aloud"}
              title={speaking ? "Stop reading" : "Listen with your selected voice"}
              className={`h-8 w-8 rounded-full hover:bg-muted/60 ${
                speaking ? "text-blue-500" : "text-muted-foreground hover:text-foreground"
              }`}
              onClick={() => void handleToggleSpeak()}
            >
              {speaking ? (
                <Square className="h-3.5 w-3.5 fill-current" />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={sharing}
              aria-label="Share message link"
              title="Share link to this message"
              className="h-8 w-8 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/60"
              onClick={() => void handleShare()}
            >
              {sharing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Share2 className="h-4 w-4" />
              )}
            </Button>
          </div>
        )}
      </div>

      {isUser && (
        <Avatar className="h-8 w-8 border-2 border-primary/20 shrink-0">
          {userAvatarUrl && <AvatarImage src={userAvatarUrl} alt="You" />}
          <AvatarFallback className="bg-teal-600 text-white">
            {userName ? userName.charAt(0).toUpperCase() : <User className="h-4 w-4" />}
          </AvatarFallback>
        </Avatar>
      )}
    </div>
  );
};

export default ChatMessage;