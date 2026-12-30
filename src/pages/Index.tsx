import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { doc, getDoc, serverTimestamp, updateDoc } from "firebase/firestore";
import ChatMessage from "@/components/ChatMessage";
import ChatInput, { ComposerMode } from "@/components/ChatInput";
import WelcomeScreen from "@/components/WelcomeScreen";
import VoiceAssistantModal from "@/components/VoiceAssistantModal";
import LiquenoSidebar from "@/components/LiquenoSidebar";
import TermsGate from "@/components/TermsGate";
import ChatModelPicker from "@/components/ChatModelPicker";
import { useChat } from "@/hooks/useChat";
import { useAuth } from "@/hooks/useAuth";
import { db, handleFirestoreError, OperationType } from "@/lib/firebase";
import {
  detectLanguageCode,
  getStoredVoiceAutoDetect,
  getStoredVoiceLanguage,
  setStoredVoiceLanguage,
} from "@/lib/voiceConfig";
import { speakWithNeuralVoice, stopAllSpeech, unlockAudioPlayback } from "@/lib/ttsClient";
import { requestMicrophonePermission, type MicPermissionState } from "@/lib/microphone";
import {
  CURRENT_TERMS_VERSION,
  getLocalTermsAccepted,
  setLocalTermsAccepted,
} from "@/lib/legal";
import { Trash2, PanelLeft, Ghost, Volume2, Square, Play, Sparkles } from "lucide-react";
import liquenoLogo from "@/assets/liqueno-logo.png";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

const INCOGNITO_STORAGE_PREFIX = "liqueno_incognito_mode_";

const Index = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { user, signOut, loading, isAdmin, needsPasswordSetup } = useAuth();
  const [isIncognito, setIsIncognito] = useState<boolean>(() => {
    try {
      return localStorage.getItem(`${INCOGNITO_STORAGE_PREFIX}default`) === "true";
    } catch {
      return false;
    }
  });
  const {
    conversations,
    activeConversationId,
    activeInsights,
    messages,
    sendMessage,
    isLoading,
    isGeneratingImage,
    startNewChat,
    selectConversation,
    renameConversation,
    deleteConversation,
    clearMessages,
  } = useChat(user?.uid, isIncognito);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const [profile, setProfile] = useState<{
    username?: string;
    displayName?: string;
    photoURL?: string;
    onboarded?: boolean;
  } | null>(null);
  const [termsStatus, setTermsStatus] = useState<"checking" | "accepted" | "required">("checking");
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [micPermPromise, setMicPermPromise] = useState<Promise<MicPermissionState> | null>(null);
  const [composerMode, setComposerMode] = useState<ComposerMode>("default");
  const [inlineSpeaking, setInlineSpeaking] = useState(false);
  const [blockedInlineReply, setBlockedInlineReply] = useState<string | null>(null);
  const pendingVoiceReplyRef = useRef(false);
  const voiceReplyBaselineRef = useRef(0);
  const wasLoadingVoiceRef = useRef(false);

  // Trigger audio unlock AND native mic permission request directly inside the user click gesture
  const handleOpenVoiceAssistant = () => {
    unlockAudioPlayback();
    setMicPermPromise(requestMicrophonePermission());
    setVoiceOpen(true);
  };

  const assistantMessageCount = messages.filter((m) => m.role === "assistant").length;
  const latestAssistantMessage = (() => {
    const last = [...messages].reverse().find((m) => m.role === "assistant");
    if (!last) return undefined;
    return typeof last.content === "string"
      ? last.content
      : last.content.map((p) => p.text || "").join(" ");
  })();

  const speakInlineReply = (text: string, fromGesture = false) => {
    if (!text.trim()) return;
    if (fromGesture) {
      unlockAudioPlayback();
      setBlockedInlineReply(null);
    }
    const defaultLang = getStoredVoiceLanguage();
    const lang = getStoredVoiceAutoDetect() ? detectLanguageCode(text, defaultLang) : defaultLang;
    void speakWithNeuralVoice({
      text,
      language: lang,
      onStart: () => {
        setBlockedInlineReply(null);
        setInlineSpeaking(true);
      },
      onEnd: () => {
        setInlineSpeaking(false);
      },
      onAutoplayBlocked: () => {
        setInlineSpeaking(false);
        setBlockedInlineReply(text);
      },
      onError: () => {
        setInlineSpeaking(false);
      },
    });
  };

  useEffect(() => {
    return () => {
      stopAllSpeech();
    };
  }, []);

  useEffect(() => {
    if (voiceOpen) {
      pendingVoiceReplyRef.current = false;
      wasLoadingVoiceRef.current = false;
      setBlockedInlineReply(null);
      return;
    }
    if (!pendingVoiceReplyRef.current) return;
    if (isLoading) {
      wasLoadingVoiceRef.current = true;
      return;
    }
    const cleanReply = latestAssistantMessage?.trim() || "";
    if (assistantMessageCount > voiceReplyBaselineRef.current && cleanReply) {
      pendingVoiceReplyRef.current = false;
      wasLoadingVoiceRef.current = false;
      speakInlineReply(cleanReply);
    } else if (wasLoadingVoiceRef.current) {
      pendingVoiceReplyRef.current = false;
      wasLoadingVoiceRef.current = false;
    }
  }, [voiceOpen, isLoading, assistantMessageCount, latestAssistantMessage]);

  const handleChatSend = (
    message: string | { text: string; image: string },
    options?: {
      think?: boolean;
      mode?: ComposerMode;
      fromVoice?: boolean;
      forceImage?: boolean;
      referenceImage?: string;
    }
  ) => {
    if (options?.fromVoice && !voiceOpen) {
      unlockAudioPlayback();
      pendingVoiceReplyRef.current = true;
      voiceReplyBaselineRef.current = assistantMessageCount;
      wasLoadingVoiceRef.current = false;
      setBlockedInlineReply(null);
    } else {
      pendingVoiceReplyRef.current = false;
      wasLoadingVoiceRef.current = false;
      setBlockedInlineReply(null);
    }
    void sendMessage(message, options);
  };

  const handleMakeIt = (prompt: string, referenceImage?: string) => {
    if (isLoading) return;
    handleChatSend(prompt, {
      mode: "image",
      forceImage: true,
      referenceImage,
    });
  };

  // Desktop opens sidebar by default; mobile starts collapsed as a slide-over drawer
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 768 : true
  );

  // Sync per-user persisted incognito toggle when user signs in / refreshes
  useEffect(() => {
    if (!user) return;
    try {
      const saved = localStorage.getItem(`${INCOGNITO_STORAGE_PREFIX}${user.uid}`);
      if (saved === "true" || saved === "false") {
        setIsIncognito(saved === "true");
      }
    } catch {
      // Ignore storage errors
    }
  }, [user]);

  const setIncognitoMode = (next: boolean) => {
    setIsIncognito(next);
    try {
      localStorage.setItem(`${INCOGNITO_STORAGE_PREFIX}default`, next ? "true" : "false");
      if (user) {
        localStorage.setItem(`${INCOGNITO_STORAGE_PREFIX}${user.uid}`, next ? "true" : "false");
      }
    } catch {
      // Ignore storage errors
    }
  };

  const handleToggleIncognito = () => {
    const next = !isIncognito;
    setIncognitoMode(next);
    startNewChat();
    setComposerMode("default");
    toast({
      description: next
        ? "Incognito chat is ON — chats won't be saved to history."
        : "Incognito chat turned OFF — chats will be saved normally.",
    });
  };

  useEffect(() => {
    if (!user) {
      setProfile(null);
      setTermsStatus("checking");
      return;
    }

    // Check fast local cache first; remote Firestore check below is authoritative
    if (getLocalTermsAccepted(user.uid)) {
      setTermsStatus("accepted");
    } else {
      setTermsStatus("checking");
    }

    const path = `users/${user.uid}`;
    getDoc(doc(db, "users", user.uid))
      .then((snap) => {
        if (snap.exists()) {
          const data = snap.data() as {
            username?: string;
            displayName?: string;
            photoURL?: string;
            onboarded?: boolean;
          };
          setProfile(data);
          if (data.onboarded === false) {
            navigate("/onboarding");
          }
        }
      })
      .catch((err) => {
        console.error("Failed to load profile:", err);
        try {
          handleFirestoreError(err, OperationType.GET, path);
        } catch {
          // Non-fatal on header avatar load
        }
      });

    getDoc(doc(db, "users_private", user.uid))
      .then((snap) => {
        if (snap.exists()) {
          const data = snap.data() as {
            language?: string;
            termsAccepted?: boolean;
            termsVersion?: string;
          };
          if (typeof data.language === "string" && data.language.trim()) {
            setStoredVoiceLanguage(data.language);
          }
          const acceptedRemote =
            data.termsAccepted === true && data.termsVersion === CURRENT_TERMS_VERSION;
          if (acceptedRemote) {
            setLocalTermsAccepted(user.uid, true);
            setTermsStatus("accepted");
          } else {
            setLocalTermsAccepted(user.uid, false);
            setTermsStatus("required");
          }
        } else {
          setTermsStatus(getLocalTermsAccepted(user.uid) ? "accepted" : "required");
        }
      })
      .catch(() => {
        setTermsStatus(getLocalTermsAccepted(user.uid) ? "accepted" : "required");
      });
  }, [user, navigate]);

  const handleAcceptTerms = async () => {
    if (!user) return;
    try {
      await updateDoc(doc(db, "users_private", user.uid), {
        termsAccepted: true,
        termsAcceptedAt: serverTimestamp(),
        termsVersion: CURRENT_TERMS_VERSION,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      console.warn("Could not save terms acceptance remotely:", err);
    }
    setLocalTermsAccepted(user.uid, true);
    setTermsStatus("accepted");
    toast({
      description: "Thanks for accepting Liqueno's Terms & Policies.",
    });
  };

  useEffect(() => {
    if (loading) return;
    if (!user || needsPasswordSetup || !user.emailVerified) {
      navigate("/auth");
    }
  }, [user, loading, navigate, needsPasswordSetup]);

  const handleSignOut = async () => {
    await signOut();
    navigate("/auth");
  };

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  if (loading || !user || needsPasswordSetup || !user.emailVerified) {
    return <div className="h-[100dvh] bg-background" />;
  }

  if (termsStatus === "checking") {
    return <div className="h-[100dvh] bg-background" />;
  }

  if (termsStatus !== "accepted") {
    return (
      <TermsGate
        userEmail={user.email}
        onAccept={handleAcceptTerms}
        onDecline={handleSignOut}
      />
    );
  }

  const displayName =
    profile?.username ||
    profile?.displayName ||
    user.displayName ||
    user.email?.split("@")[0] ||
    "User";
  const avatarSrc = profile?.photoURL || user.photoURL || undefined;

  const handleCreateWithMode = (mode: ComposerMode) => {
    startNewChat();
    setComposerMode(mode);
  };

  const handleSendStarter = (prompt: string) => {
    startNewChat();
    setComposerMode("default");
    // Allow state reset briefly before sending starter
    setTimeout(() => {
      void sendMessage(prompt);
    }, 0);
  };

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-background">
      <LiquenoSidebar
        open={sidebarOpen}
        onToggle={() => setSidebarOpen((prev) => !prev)}
        isIncognito={isIncognito}
        conversations={conversations}
        activeConversationId={activeConversationId}
        onSelectConversation={(id) => {
          if (isIncognito) setIncognitoMode(false);
          selectConversation(id);
          setComposerMode("default");
        }}
        onNewChat={() => {
          startNewChat();
          setComposerMode("default");
        }}
        onCreateWithMode={handleCreateWithMode}
        onOpenVoiceAssistant={handleOpenVoiceAssistant}
        onSendStarterPrompt={handleSendStarter}
        onRenameConversation={(id, topic) => void renameConversation(id, topic)}
        onDeleteConversation={(id) => void deleteConversation(id)}
        displayName={displayName}
        userEmail={user.email}
        avatarSrc={avatarSrc}
        isAdmin={isAdmin}
        onNavigateProfile={() => navigate("/profile")}
        onNavigateSettings={() => navigate("/settings")}
        onNavigateAdmin={() => navigate("/admin")}
        onSignOut={() => void handleSignOut()}
      />

      {/* Main Chat Column */}
      <div className="flex flex-col flex-1 min-w-0 h-full bg-background">
        {/* Header */}
        <header className="border-b border-border bg-card shrink-0">
          <div className="px-3 md:px-4 py-2.5 md:py-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setSidebarOpen((prev) => !prev)}
                aria-label="Toggle sidebar"
                className={`h-9 w-9 shrink-0 ${sidebarOpen ? "md:hidden" : ""}`}
              >
                <PanelLeft className="h-5 w-5" />
              </Button>
              {(isIncognito || activeInsights) && (
                <div className="min-w-0">
                  <h1 className="text-base md:text-lg font-semibold text-foreground leading-tight truncate">
                    {isIncognito ? "Incognito Chat" : activeInsights?.topic}
                  </h1>
                  {(isIncognito || activeInsights?.about) && (
                    <p className="text-xs text-muted-foreground truncate">
                      {isIncognito
                        ? "Private mode — not saved to history"
                        : activeInsights?.about}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <ChatModelPicker onManageModels={() => navigate("/settings")} />
              {messages.length > 0 && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={clearMessages}
                  title={isIncognito ? "Clear incognito chat" : "Delete current chat"}
                >
                  <Trash2 className="h-4.5 w-4.5" />
                </Button>
              )}
              <Button
                type="button"
                variant={isIncognito ? "secondary" : "ghost"}
                size="sm"
                aria-pressed={isIncognito}
                onClick={handleToggleIncognito}
                title={
                  isIncognito
                    ? "Incognito chat is ON (stays on across visits) — click to turn off"
                    : "Turn on Incognito chat (won't save to history)"
                }
                className={`h-9 rounded-full gap-1.5 px-3 transition-colors ${
                  isIncognito
                    ? "bg-violet-600/20 text-violet-700 dark:text-violet-300 border border-violet-500/40 hover:bg-violet-600/30"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Ghost className="h-4 w-4 shrink-0" />
                <span className="text-xs font-medium">
                  {isIncognito ? "Incognito ON" : "Incognito"}
                </span>
              </Button>
            </div>
          </div>
        </header>

        {/* Messages Area */}
        <div className="flex-1 overflow-y-auto min-h-0">
          <div
            className={`container mx-auto px-3 md:px-4 max-w-4xl ${
              messages.length === 0 ? "py-0 md:py-6" : "py-4 md:py-6"
            }`}
          >
            {messages.length === 0 ? (
              <WelcomeScreen
                onSend={handleChatSend}
                disabled={isLoading}
                onOpenVoiceAssistant={handleOpenVoiceAssistant}
                activeMode={composerMode}
                onModeChange={setComposerMode}
              />
            ) : (
              <div className="space-y-4">
                {messages.map((message, index) => {
                  let promptText: string | undefined;
                  let referenceImage: string | undefined;
                  if (message.role === "assistant" && index > 0) {
                    const prev = messages[index - 1];
                    if (prev?.role === "user") {
                      promptText =
                        typeof prev.content === "string"
                          ? prev.content
                          : prev.content
                              .filter((p) => p.type === "text" && p.text)
                              .map((p) => p.text || "")
                              .join(" ");
                      if (Array.isArray(prev.content)) {
                        const imgPart = prev.content.find(
                          (p) => p.type === "image_url" && p.image_url?.url
                        );
                        referenceImage = imgPart?.image_url?.url;
                      }
                    }
                  }
                  return (
                    <ChatMessage
                      key={index}
                      role={message.role}
                      content={message.content}
                      promptText={promptText}
                      referenceImage={referenceImage}
                      onMakeIt={handleMakeIt}
                      userAvatarUrl={avatarSrc}
                      userName={displayName}
                      highlightsEnabled={false}
                    />
                  );
                })}
                  {isLoading && (
                    <div className="flex gap-3 justify-start">
                      <img
                        src={liquenoLogo}
                        alt="Liqueno"
                        className="h-8 w-8 rounded-full animate-pulse"
                      />
                      <div className="bg-muted rounded-2xl px-4 py-3">
                        {isGeneratingImage ? (
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <Sparkles className="h-3.5 w-3.5 text-blue-500 animate-pulse" />
                            <span>Creating your image...</span>
                          </div>
                        ) : (
                          <div className="flex gap-1">
                            <div
                              className="h-2 w-2 bg-muted-foreground/40 rounded-full animate-bounce"
                              style={{ animationDelay: "0ms" }}
                            />
                            <div
                              className="h-2 w-2 bg-muted-foreground/40 rounded-full animate-bounce"
                              style={{ animationDelay: "150ms" }}
                            />
                            <div
                              className="h-2 w-2 bg-muted-foreground/40 rounded-full animate-bounce"
                              style={{ animationDelay: "300ms" }}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                  <div ref={messagesEndRef} />
                </div>
            )}
          </div>
        </div>

        {/* Input Area (docked once conversation starts) */}
        {messages.length > 0 && (
          <div className="border-t border-border bg-card/80 backdrop-blur-sm shrink-0">
            <div className="container mx-auto px-3 md:px-4 py-3 md:py-4 max-w-4xl">
              {(inlineSpeaking || blockedInlineReply) && (
                <div className="mb-2 flex justify-center">
                  {inlineSpeaking ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="h-7 rounded-full gap-1.5 px-3 text-xs"
                      onClick={() => {
                        stopAllSpeech();
                        setInlineSpeaking(false);
                      }}
                    >
                      <Volume2 className="h-3.5 w-3.5 text-blue-500 animate-pulse" />
                      <span>Speaking reply</span>
                      <Square className="h-3 w-3 fill-current ml-0.5" />
                    </Button>
                  ) : blockedInlineReply ? (
                    <Button
                      type="button"
                      size="sm"
                      className="h-7 rounded-full gap-1.5 px-3 text-xs bg-blue-600 hover:bg-blue-700 text-white"
                      onClick={() => speakInlineReply(blockedInlineReply, true)}
                    >
                      <Play className="h-3 w-3 fill-current" />
                      Tap to hear reply
                    </Button>
                  ) : null}
                </div>
              )}
              <ChatInput
                onSend={handleChatSend}
                disabled={isLoading}
                activeMode={composerMode}
                onModeChange={setComposerMode}
                onOpenVoiceAssistant={handleOpenVoiceAssistant}
              />
            </div>
          </div>
        )}
      </div>

      <VoiceAssistantModal
        open={voiceOpen}
        onOpenChange={(next) => {
          setVoiceOpen(next);
          if (!next) setMicPermPromise(null);
        }}
        onSendTranscript={(text) => void sendMessage(text)}
        latestAssistantMessage={latestAssistantMessage}
        assistantMessageCount={assistantMessageCount}
        isThinking={isLoading}
        micPermissionRequest={micPermPromise}
      />
    </div>
  );
};

export default Index;
