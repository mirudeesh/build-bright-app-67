import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import { ArrowLeft, Check, Copy, Loader2, Square, Volume2 } from "lucide-react";
import liquenoLogo from "@/assets/liqueno-logo.png";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import {
  fetchSharedMessage,
  isValidShareId,
  savePendingNextPath,
  type SharedMessageDoc,
} from "@/lib/shareMessage";
import { speakWithNeuralVoice, stopAllSpeech, unlockAudioPlayback } from "@/lib/ttsClient";
import {
  detectLanguageCode,
  getStoredVoiceAutoDetect,
  getStoredVoiceLanguage,
} from "@/lib/voiceConfig";

const SharedMessage = () => {
  const { shareId } = useParams<{ shareId: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, loading, needsPasswordSetup } = useAuth();
  const { toast } = useToast();

  const [message, setMessage] = useState<SharedMessageDoc | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "not_found" | "error">("loading");
  const [copied, setCopied] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  // Require login / sign-up before viewing the shared message
  useEffect(() => {
    if (loading) return;
    if (!user || needsPasswordSetup || !user.emailVerified) {
      savePendingNextPath(location.pathname);
      navigate(`/auth?next=${encodeURIComponent(location.pathname)}`, { replace: true });
    }
  }, [loading, user, needsPasswordSetup, location.pathname, navigate]);

  useEffect(() => {
    if (loading || !user || needsPasswordSetup || !user.emailVerified) return;
    if (!isValidShareId(shareId)) {
      setStatus("not_found");
      return;
    }

    let cancelled = false;
    setStatus("loading");
    fetchSharedMessage(shareId)
      .then((doc) => {
        if (cancelled) return;
        if (doc) {
          setMessage(doc);
          setStatus("ready");
        } else {
          setStatus("not_found");
        }
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });

    return () => {
      cancelled = true;
      stopAllSpeech();
    };
  }, [loading, user, needsPasswordSetup, shareId]);

  const handleCopy = async () => {
    if (!message) return;
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      toast({ description: "Message copied to clipboard" });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({ description: "Failed to copy message", variant: "destructive" });
    }
  };

  const handleToggleSpeak = async () => {
    if (!message) return;
    if (speaking) {
      stopAllSpeech();
      setSpeaking(false);
      return;
    }
    unlockAudioPlayback();
    const defaultLang = getStoredVoiceLanguage();
    const lang = getStoredVoiceAutoDetect()
      ? detectLanguageCode(message.content, defaultLang)
      : defaultLang;
    setSpeaking(true);
    await speakWithNeuralVoice({
      text: message.content,
      language: lang,
      onStart: () => setSpeaking(true),
      onEnd: () => setSpeaking(false),
      onError: (msg) => {
        setSpeaking(false);
        toast({ description: msg, variant: "destructive" });
      },
    });
  };

  if (loading || !user || needsPasswordSetup || !user.emailVerified) {
    return <div className="min-h-[100dvh] bg-background" />;
  }

  return (
    <div className="min-h-[100dvh] bg-background flex flex-col">
      <header className="border-b border-border bg-card shrink-0">
        <div className="container mx-auto max-w-3xl px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={liquenoLogo}
              alt="Liqueno"
              draggable={false}
              onContextMenu={(e) => e.preventDefault()}
              className="h-7 w-7 rounded-lg select-none"
            />
            <span className="text-sm font-medium text-foreground truncate">
              Shared message
            </span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 gap-1.5"
            onClick={() => navigate("/")}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Open Liqueno
          </Button>
        </div>
      </header>

      <main className="flex-1 container mx-auto max-w-3xl px-4 py-8 flex flex-col items-center">
        {status === "loading" && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground py-16">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading shared message...
          </div>
        )}

        {(status === "not_found" || status === "error") && (
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 text-center space-y-3 mt-10">
            <h1 className="text-lg font-semibold text-foreground">
              {status === "not_found" ? "Message not found" : "Couldn't load message"}
            </h1>
            <p className="text-sm text-muted-foreground">
              {status === "not_found"
                ? "This shared message link may have been removed or is invalid."
                : "Please check your connection and try again."}
            </p>
            <Button type="button" onClick={() => navigate("/")}>
              Go to Liqueno Chat
            </Button>
          </div>
        )}

        {status === "ready" && message && (
          <div className="w-full max-w-2xl space-y-4">
            <p className="text-xs text-muted-foreground px-1">
              {message.prompt
                ? "Only this prompt and reply are visible here."
                : "Only this single shared reply is visible here."}
            </p>
            {message.prompt && (
              <div className="flex gap-3 justify-end">
                <div className="max-w-[85%] md:max-w-[80%] rounded-2xl px-4 py-2.5 bg-chat-user-bg text-chat-user-text">
                  <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                    {message.prompt}
                  </p>
                </div>
              </div>
            )}
            <div className="flex gap-3 items-start">
              <Avatar
                className="h-8 w-8 border-2 border-primary/20 shrink-0 select-none"
                onContextMenu={(e) => e.preventDefault()}
              >
                <AvatarImage src={liquenoLogo} alt="Liqueno" draggable={false} />
                <AvatarFallback className="bg-primary text-primary-foreground text-xs">
                  L
                </AvatarFallback>
              </Avatar>
              <div className="flex-1 min-w-0">
                <div className="rounded-2xl px-4 py-3 bg-chat-ai-bg text-chat-ai-text border border-border">
                  <div className="text-sm leading-relaxed prose prose-sm dark:prose-invert max-w-none break-words">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        code({ className, children, ...props }) {
                          const match = /language-(\w+)/.exec(className || "");
                          const raw = String(children).replace(/\n$/, "");
                          if (match) {
                            return (
                              <SyntaxHighlighter
                                style={oneDark}
                                language={match[1]}
                                PreTag="div"
                                className="rounded-lg text-xs my-2"
                              >
                                {raw}
                              </SyntaxHighlighter>
                            );
                          }
                          return (
                            <code
                              className="bg-muted px-1.5 py-0.5 rounded text-xs font-mono"
                              {...props}
                            >
                              {children}
                            </code>
                          );
                        },
                      }}
                    >
                      {message.content}
                    </ReactMarkdown>
                  </div>
                </div>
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
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default SharedMessage;
