import { useNavigate } from "react-router-dom";
import { doc, getDoc, updateDoc, deleteDoc, serverTimestamp } from "firebase/firestore";
import { deleteUser } from "firebase/auth";
import { useAuth } from "@/hooks/useAuth";
import { db, handleFirestoreError, OperationType } from "@/lib/firebase";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { ArrowLeft, Moon, Sun, Monitor, Bell, Shield, Globe, Trash2, Volume2, Play, Square, KeyRound, Cpu, Sparkles, Activity, Loader2, Smartphone, Download, CheckCircle2, Mic } from "lucide-react";
import { usePwaInstall } from "@/hooks/usePwaInstall";
import {
  DEFAULT_VOICE_LANGUAGE,
  DEVICE_VOICE_KEY,
  getStoredVoiceAutoDetect,
  getStoredVoiceLanguage,
  getStoredVoicePresetId,
  setStoredVoiceAutoDetect,
  setStoredVoiceLanguage,
  setStoredVoicePresetId,
  VOICE_LANGUAGES,
  VOICE_PRESETS,
} from "@/lib/voiceConfig";
import {
  AI_MODELS,
  describeFallbackReason,
  fetchProviderStatus,
  getStoredModelId,
  setStoredModelId,
  testAllModels,
  type LiquenoModelId,
  type ModelProbeResult,
  type ProviderStatus,
} from "@/lib/modelConfig";
import {
  speakWithNeuralVoice,
  stopAllSpeech,
  unlockAudioPlayback,
  type TtsPlaybackProvider,
} from "@/lib/ttsClient";
import {
  getMicrophonePermissionState,
  MIC_BLOCKED_HINT,
  MIC_DEVICE_HINT,
  requestMicrophonePermission,
  subscribeToMicrophonePermission,
  type MicPermissionState,
} from "@/lib/microphone";
import { getStoredRecentsRagEnabled, setStoredRecentsRagEnabled } from "@/lib/recentsRag";
import { HoldToDeleteButton } from "@/components/HoldToDeleteButton";
import PasswordStrengthIndicator from "@/components/PasswordStrengthIndicator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";

const Settings = () => {
  const navigate = useNavigate();
  const { user, loading, hasPassword, resetPassword, signOut } = useAuth();
  const { theme, setTheme } = useTheme();
  const { toast } = useToast();
  const { canInstallPrompt, isInstalled, isIos, promptInstall } = usePwaInstall();

  const [emailNotifications, setEmailNotifications] = useState(true);
  const [chatSounds, setChatSounds] = useState(true);
  const [ragEnabled, setRagEnabled] = useState<boolean>(getStoredRecentsRagEnabled);
  const [aiModel, setAiModel] = useState<LiquenoModelId>(getStoredModelId);
  const [providers, setProviders] = useState<ProviderStatus | null>(null);
  const [testingModels, setTestingModels] = useState(false);
  const [modelResults, setModelResults] = useState<ModelProbeResult[] | null>(null);
  const [language, setLanguage] = useState<string>(() => getStoredVoiceLanguage() || DEFAULT_VOICE_LANGUAGE);
  const [voicePreset, setVoicePreset] = useState<string>(getStoredVoicePresetId);
  const [deviceVoiceUri, setDeviceVoiceUri] = useState<string>(() => {
    try {
      return localStorage.getItem(DEVICE_VOICE_KEY) || "auto";
    } catch {
      return "auto";
    }
  });
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [isTestingVoice, setIsTestingVoice] = useState(false);
  const [lastTtsProvider, setLastTtsProvider] = useState<TtsPlaybackProvider | null>(null);
  const [micPermission, setMicPermission] = useState<MicPermissionState>("prompt");
  const [autoDetectVoice, setAutoDetectVoice] = useState<boolean>(getStoredVoiceAutoDetect);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchProviderStatus().then((status) => {
      if (active && status) setProviders(status);
    });
    void getMicrophonePermissionState().then((state) => {
      if (active) setMicPermission(state);
    });
    const unsubscribeMic = subscribeToMicrophonePermission((state) => {
      if (active) setMicPermission(state);
    });
    return () => {
      active = false;
      unsubscribeMic();
      stopAllSpeech();
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const loadVoices = () => {
      const list = window.speechSynthesis.getVoices();
      if (list.length > 0) setVoices(list);
    };
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, []);

  const previewVoice = (presetId = voicePreset, langCode = language, overrideUri = deviceVoiceUri) => {
    const preset = VOICE_PRESETS.find((p) => p.id === presetId) || VOICE_PRESETS[0];
    unlockAudioPlayback();
    setIsTestingVoice(true);
    void speakWithNeuralVoice({
      text: `Hi! I'm ${preset.name}. I'll use this voice whenever I reply to you in Liqueno.`,
      voiceId: preset.id,
      language: langCode,
      deviceVoiceUri: overrideUri,
      onStart: (provider) => {
        setLastTtsProvider(provider);
        setIsTestingVoice(true);
      },
      onEnd: () => setIsTestingVoice(false),
      onError: (msg) => {
        setIsTestingVoice(false);
        toast({ description: msg, variant: "destructive" });
      },
    });
  };

  useEffect(() => {
    if (!loading && !user) navigate("/auth");
  }, [user, loading, navigate]);

  useEffect(() => {
    if (!user) return;
    const path = `users_private/${user.uid}`;
    getDoc(doc(db, "users_private", user.uid))
      .then((snap) => {
        if (snap.exists()) {
          const data = snap.data();
          if (typeof data.emailNotifications === "boolean") setEmailNotifications(data.emailNotifications);
          if (typeof data.chatSounds === "boolean") setChatSounds(data.chatSounds);
          if (typeof data.language === "string" && data.language.trim()) {
            setLanguage(data.language);
            setStoredVoiceLanguage(data.language);
          }
          if (typeof data.theme === "string") setTheme(data.theme);
        }
      })
      .catch((err) => {
        console.error("Failed to load settings:", err);
        try {
          handleFirestoreError(err, OperationType.GET, path);
        } catch {
          // Non-fatal fallback
        }
      });
  }, [user, setTheme]);

  const handleSave = async () => {
    if (!user) return;
    setSaving(true);
    const path = `users_private/${user.uid}`;
    const validTheme = theme === "light" || theme === "dark" || theme === "system" ? theme : "system";
    setStoredVoiceLanguage(language);
    setStoredVoicePresetId(voicePreset);
    setStoredVoiceAutoDetect(autoDetectVoice);
    setStoredModelId(aiModel);
    try {
      await updateDoc(doc(db, "users_private", user.uid), {
        theme: validTheme,
        emailNotifications,
        chatSounds,
        language: language.slice(0, 16),
        updatedAt: serverTimestamp(),
      });
      toast({ title: "Settings saved", description: "Your preferences and voice settings have been updated." });
    } catch (err) {
      toast({ title: "Error", description: "Failed to save settings.", variant: "destructive" });
      try {
        handleFirestoreError(err, OperationType.UPDATE, path);
      } catch {
        // Surfaced via toast
      }
    } finally {
      setSaving(false);
    }
  };

  const openResetDialog = () => {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setResetError(null);
    setResetOpen(true);
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError(null);

    if (hasPassword && !currentPassword) {
      setResetError("Please enter your current password.");
      return;
    }
    if (newPassword.length < 6) {
      setResetError("New password must be at least 6 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setResetError("New passwords don't match.");
      return;
    }

    setResetting(true);
    const { error } = await resetPassword(newPassword, hasPassword ? currentPassword : undefined);
    setResetting(false);

    if (error) {
      if (error.code === "auth/invalid-credential" || error.code === "auth/wrong-password") {
        setResetError("Current password is incorrect.");
      } else if (error.code === "auth/requires-recent-login") {
        setResetError("For security, please sign out and sign back in, then try resetting your password again.");
      } else if (error.code === "auth/operation-not-allowed") {
        setResetError("Email/Password is currently disabled in Firebase Console. Enable Email/Password in Firebase Authentication first.");
      } else {
        setResetError(error.message || "Failed to reset password.");
      }
      return;
    }

    setResetOpen(false);
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    toast({
      title: hasPassword ? "Password updated" : "Password created",
      description: "Your new password is ready to use.",
    });
  };

  const handleDeleteAccount = async () => {
    if (!user) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, "users_private", user.uid)).catch(() => {});
      await deleteDoc(doc(db, "users", user.uid)).catch(() => {});
      await deleteUser(user);
      toast({ title: "Account deleted", description: "Your account has been permanently removed." });
      navigate("/auth");
    } catch (err: unknown) {
      const e = err as { code?: string; message?: string };
      if (e.code === "auth/requires-recent-login") {
        toast({
          title: "Please sign in again",
          description: "For security, sign out and sign back in before deleting your account.",
          variant: "destructive",
        });
        await signOut();
        navigate("/auth");
      } else {
        toast({ title: "Error", description: e.message || "Failed to delete account.", variant: "destructive" });
      }
    } finally {
      setDeleting(false);
    }
  };

  if (loading || !user) return null;

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-card">
        <div className="container mx-auto px-4 py-4 flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => navigate("/")}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <h1 className="text-xl font-semibold text-foreground">Settings</h1>
        </div>
      </header>

      <div className="container mx-auto px-4 py-6 max-w-2xl space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sun className="h-5 w-5" />
              Appearance
            </CardTitle>
            <CardDescription>Customize how Liqueno looks</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label>Theme</Label>
              <div className="flex gap-2">
                {[
                  { value: "light", icon: Sun, label: "Light" },
                  { value: "dark", icon: Moon, label: "Dark" },
                  { value: "system", icon: Monitor, label: "System" },
                ].map(({ value, icon: Icon, label }) => (
                  <Button
                    key={value}
                    variant={theme === value ? "default" : "outline"}
                    size="sm"
                    onClick={() => setTheme(value)}
                    className="flex-1 gap-2"
                  >
                    <Icon className="h-4 w-4" />
                    {label}
                  </Button>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between gap-2 flex-wrap">
              <span className="flex items-center gap-2">
                <Smartphone className="h-5 w-5" />
                Mobile App (Android &amp; iOS)
              </span>
              {isInstalled && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  Installed
                </span>
              )}
            </CardTitle>
            <CardDescription>
              Install Liqueno on your phone&apos;s home screen for a full-screen app experience with no app store required.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {isInstalled ? (
              <p className="text-sm text-muted-foreground">
                You&apos;re using the installed Liqueno app.
              </p>
            ) : canInstallPrompt ? (
              <Button
                type="button"
                className="w-full gap-2"
                onClick={async () => {
                  const outcome = await promptInstall();
                  if (outcome === "accepted") {
                    toast({ description: "Liqueno app installed on your device!" });
                  }
                }}
              >
                <Download className="h-4 w-4" />
                Install Liqueno App
              </Button>
            ) : isIos ? (
              <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground space-y-1">
                <p className="font-medium text-foreground">Install on iPhone / iPad (Safari)</p>
                <p>1. Tap the <strong>Share</strong> button at the bottom of Safari.</p>
                <p>2. Scroll down and tap <strong>Add to Home Screen</strong> → <strong>Add</strong>.</p>
              </div>
            ) : (
              <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground space-y-1">
                <p className="font-medium text-foreground">Install on Android or iOS</p>
                <p><strong>Android (Chrome):</strong> Tap the <strong>⋮</strong> menu → <strong>Install app</strong> / <strong>Add to Home screen</strong>.</p>
                <p><strong>iPhone (Safari):</strong> Tap <strong>Share</strong> → <strong>Add to Home Screen</strong>.</p>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Bell className="h-5 w-5" />
              Notifications
            </CardTitle>
            <CardDescription>Manage your notification preferences</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label>Email notifications</Label>
                <p className="text-sm text-muted-foreground">Receive updates via email</p>
              </div>
              <Switch checked={emailNotifications} onCheckedChange={setEmailNotifications} />
            </div>
            <Separator />
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label>Chat sounds</Label>
                <p className="text-sm text-muted-foreground">Play sounds for new messages</p>
              </div>
              <Switch checked={chatSounds} onCheckedChange={setChatSounds} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between gap-2 flex-wrap">
              <span className="flex items-center gap-2">
                <Cpu className="h-5 w-5" />
                AI Model
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2.5 text-xs gap-1.5"
                disabled={testingModels}
                onClick={async () => {
                  if (!user) return;
                  setTestingModels(true);
                  try {
                    const token = await user.getIdToken();
                    const res = await testAllModels(token);
                    if (res) {
                      setModelResults(res);
                      const okCount = res.filter((r) => r.ok).length;
                      toast({
                        description: `${okCount}/${res.length} models responded successfully.`,
                      });
                    } else {
                      toast({
                        description: "Could not test models right now. Please wait a moment and try again.",
                        variant: "destructive",
                      });
                    }
                  } finally {
                    setTestingModels(false);
                  }
                }}
              >
                {testingModels ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Testing...
                  </>
                ) : (
                  <>
                    <Activity className="h-3 w-3" />
                    Test Models
                  </>
                )}
              </Button>
            </CardTitle>
            <CardDescription>
              Choose your active model in chat or Settings, and remove any model you don&apos;t want to see in the chat picker.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label>Preferred chat model</Label>
              <Select
                value={aiModel}
                onValueChange={(val) => {
                  const id = val as LiquenoModelId;
                  setAiModel(id);
                  setStoredModelId(id);
                  const chosen = AI_MODELS.find((m) => m.id === id);
                  if (chosen) {
                    toast({
                      description:
                        chosen.provider === "nvidia" && providers && !providers.nvidia
                          ? `${chosen.shortName} selected (falls back to Gemini until NVIDIA_API_KEY is added).`
                          : chosen.provider === "deepseek" && providers && !providers.deepseek
                            ? `${chosen.shortName} selected (falls back to Gemini until DEEPSEEK_API_KEY or OPENROUTER_API_KEY is added).`
                            : `Switched chat model to ${chosen.name}.`,
                    });
                  }
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectLabel>Smart Routing</SelectLabel>
                    {AI_MODELS.filter((m) => m.provider === "auto").map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name} — {m.description}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                  <SelectGroup>
                    <SelectLabel>Google Gemini</SelectLabel>
                    {AI_MODELS.filter((m) => m.provider === "gemini").map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name} — {m.description}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                  <SelectGroup>
                    <SelectLabel>DeepSeek API / OpenRouter</SelectLabel>
                    {AI_MODELS.filter((m) => m.provider === "deepseek").map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name} — {m.description}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                  <SelectGroup>
                    <SelectLabel>NVIDIA NIM (Qwen &amp; Nemotron)</SelectLabel>
                    {AI_MODELS.filter((m) => m.provider === "nvidia").map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        <span className="inline-flex items-center gap-1.5">
                          <span>
                            {m.name} — {m.description}
                          </span>
                          {m.limited && (
                            <span className="shrink-0 rounded-full border border-amber-500/40 bg-amber-500/15 px-1.5 py-0 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                              Limited
                            </span>
                          )}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              {aiModel === "nemotron-ultra" && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                  <span>
                    <strong>Limited:</strong> NVIDIA restricts Nemotron 3 Ultra on many free accounts (404). Liqueno automatically falls back to <strong>Super VL</strong>.
                  </span>
                  <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-6 px-2 text-[11px] border-amber-500/40 hover:bg-amber-500/20"
                      onClick={() => {
                        setAiModel("nemotron-super");
                        setStoredModelId("nemotron-super");
                        toast({ description: "Switched chat model to NVIDIA Nemotron 3.5 Super VL." });
                      }}
                    >
                      Use Super VL
                    </Button>
                </div>
              )}
              {providers && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span
                    className={`text-[11px] px-2 py-0.5 rounded-full border ${
                      providers.gemini
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : "border-border bg-muted text-muted-foreground"
                    }`}
                  >
                    Gemini: {providers.gemini ? "Active" : "Not set"}
                  </span>
                  <span
                    className={`text-[11px] px-2 py-0.5 rounded-full border ${
                      providers.nvidia
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                    }`}
                  >
                    NVIDIA Nemotron: {providers.nvidia ? "Key set" : "Add NVIDIA_API_KEY (fallback active)"}
                  </span>
                  <span
                    className={`text-[11px] px-2 py-0.5 rounded-full border ${
                      providers.deepseek
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                    }`}
                  >
                    DeepSeek: {providers.deepseek ? "Key set" : "Add DEEPSEEK_API_KEY or OPENROUTER_API_KEY"}
                  </span>
                </div>
              )}
              {modelResults && (
                <div className="mt-2 rounded-lg border border-border bg-muted/30 p-2.5 space-y-1.5">
                  {modelResults.map((r) => {
                    const meta = AI_MODELS.find((m) => m.id === r.id);
                    return (
                      <div key={r.id} className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-foreground truncate">
                          {meta?.name || r.id}
                        </span>
                        <span
                          className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-medium ${
                            r.ok
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                              : "bg-destructive/15 text-destructive"
                          }`}
                          title={r.ok ? "Working" : describeFallbackReason(r.code)}
                        >
                          {r.ok
                            ? `Working · ${r.latencyMs}ms`
                            : r.code === "deepseek_missing_key"
                              ? "No key"
                              : r.code === "deepseek_402" || r.code === "openrouter_402"
                                ? "402 · Add credit"
                                : r.code === "nvidia_404" || r.code === "deepseek_404" || r.code === "openrouter_404"
                                  ? "404 · Not enabled"
                                  : r.code === "nvidia_401" || r.code === "deepseek_401" || r.code === "openrouter_401"
                                    ? "401 · Auth blocked"
                                    : r.code === "nvidia_timeout" || r.code === "deepseek_timeout" || r.code === "openrouter_timeout"
                                      ? "Timeout"
                                      : r.code === "nvidia_429" || r.code === "deepseek_429" || r.code === "openrouter_429"
                                        ? "429 · Busy"
                                        : `Error (${r.status})`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <Separator />

            <div className="space-y-2">
              <Label className="text-xs font-medium text-muted-foreground">
                Chat models ({AI_MODELS.length})
              </Label>

              <div className="space-y-1.5">
                {AI_MODELS.map((m) => {
                  const isActive = m.id === aiModel;
                  return (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/25 px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-medium truncate">{m.name}</span>
                          {m.limited && (
                            <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-1.5 py-0 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                              Limited
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-muted-foreground truncate">{m.description}</p>
                      </div>
                      <Button
                        type="button"
                        variant={isActive ? "secondary" : "outline"}
                        size="sm"
                        className="h-7 px-2.5 text-xs shrink-0"
                        disabled={isActive}
                        onClick={() => {
                          setAiModel(m.id);
                          setStoredModelId(m.id);
                          toast({ description: `Switched chat model to ${m.name}.` });
                        }}
                      >
                        {isActive ? "Active" : "Use"}
                      </Button>
                    </div>
                  );
                })}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between gap-2 flex-wrap">
              <span className="flex items-center gap-2">
                <Volume2 className="h-5 w-5" />
                Voice &amp; Language
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full border border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300">
                <Sparkles className="h-3 w-3" />
                {providers?.elevenlabs
                  ? "ElevenLabs HD Active"
                  : lastTtsProvider === "browser"
                    ? "Browser Voice Fallback"
                    : "Neural Voices Active"}
              </span>
            </CardTitle>
            <CardDescription>
              Lifelike ElevenLabs-style neural voices work right out of the box (using Gemini 3.8 Neural TTS, or real ElevenLabs HD if ELEVENLABS_API_KEY is added).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">
                <Globe className="h-4 w-4 text-muted-foreground" />
                Default voice language
              </Label>
              <Select
                value={language}
                onValueChange={(val) => {
                  setLanguage(val);
                  setStoredVoiceLanguage(val);
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-60">
                  {VOICE_LANGUAGES.map((lang) => (
                    <SelectItem key={lang.code} value={lang.code}>
                      {lang.label} {lang.code !== "en" ? `(${lang.nativeLabel})` : "(Default)"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Selected voice (used in chat)</Label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs gap-1"
                  onClick={() => {
                    if (isTestingVoice) {
                      stopAllSpeech();
                      setIsTestingVoice(false);
                    } else {
                      previewVoice(voicePreset, language, deviceVoiceUri);
                    }
                  }}
                >
                  {isTestingVoice ? (
                    <>
                      <Square className="h-3 w-3 fill-current" />
                      Stop
                    </>
                  ) : (
                    <>
                      <Play className="h-3 w-3" />
                      Test voice
                    </>
                  )}
                </Button>
              </div>
              <Select
                value={voicePreset}
                onValueChange={(val) => {
                  setVoicePreset(val);
                  setStoredVoicePresetId(val);
                  setDeviceVoiceUri("auto");
                  try {
                    localStorage.setItem(DEVICE_VOICE_KEY, "auto");
                  } catch {
                    // Ignore storage errors
                  }
                  previewVoice(val, language, "auto");
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  <SelectGroup>
                    <SelectLabel>Studio Neural (ElevenLabs-style)</SelectLabel>
                    {VOICE_PRESETS.filter((p) => p.category === "elevenlabs-style").map((preset) => (
                      <SelectItem key={preset.id} value={preset.id}>
                        {preset.name} — {preset.description}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                  <SelectGroup>
                    <SelectLabel>Classic Neural Voices</SelectLabel>
                    {VOICE_PRESETS.filter((p) => p.category === "classic").map((preset) => (
                      <SelectItem key={preset.id} value={preset.id}>
                        {preset.name} — {preset.description}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Only this selected voice will be used in chat. You can change it here anytime.
              </p>
            </div>

            {voices.length > 0 && (
              <div className="space-y-2">
                <Label className="text-xs text-muted-foreground">
                  Device voice override (optional)
                </Label>
                <Select
                  value={deviceVoiceUri}
                  onValueChange={(val) => {
                    setDeviceVoiceUri(val);
                    try {
                      localStorage.setItem(DEVICE_VOICE_KEY, val);
                    } catch {
                      // Ignore storage errors
                    }
                    previewVoice(voicePreset, language, val);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Auto-match selected voice" />
                  </SelectTrigger>
                  <SelectContent className="max-h-60">
                    <SelectItem value="auto">Auto-match selected preset</SelectItem>
                    {voices.map((v) => (
                      <SelectItem key={v.voiceURI} value={v.voiceURI}>
                        {v.name} ({v.lang})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <Separator />

            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="space-y-0.5 min-w-0 flex-1">
                <Label className="flex items-center gap-1.5">
                  <Mic className="h-4 w-4 text-muted-foreground" />
                  Microphone access
                </Label>
                <p className="text-xs text-muted-foreground">
                  {micPermission === "granted"
                    ? "Allowed — ready for Voice Assistant and voice input."
                    : micPermission === "denied"
                      ? `${MIC_BLOCKED_HINT} ${MIC_DEVICE_HINT}`
                      : micPermission === "busy"
                        ? "Microphone is currently being used by another app."
                        : "Allow microphone access so you can talk to Liqueno on web and mobile app."}
                </p>
              </div>
              <Button
                type="button"
                variant={micPermission === "granted" ? "secondary" : "outline"}
                size="sm"
                className="h-8 text-xs shrink-0 gap-1.5"
                onClick={() => {
                  void requestMicrophonePermission().then((state) => {
                    setMicPermission(state);
                    if (state === "granted") {
                      toast({ description: "Microphone enabled! You can talk to Liqueno now." });
                    } else if (state === "denied") {
                      toast({
                        description: `${MIC_BLOCKED_HINT} ${MIC_DEVICE_HINT}`,
                        variant: "destructive",
                      });
                    } else if (state === "busy") {
                      toast({
                        description: "Microphone is being used by another app. Close it and retry.",
                        variant: "destructive",
                      });
                    } else {
                      toast({
                        description: "No microphone detected on this device.",
                        variant: "destructive",
                      });
                    }
                  });
                }}
              >
                {micPermission === "granted" ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                    Allowed
                  </>
                ) : (
                  <>
                    <Mic className="h-3.5 w-3.5" />
                    {micPermission === "denied" ? "Retry" : "Allow Mic"}
                  </>
                )}
              </Button>
            </div>

            <Separator />

            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <Label>Auto-detect spoken language</Label>
                <p className="text-sm text-muted-foreground">
                  Automatically detect the language you speak and reply/speak back in the same language.
                </p>
              </div>
              <Switch
                checked={autoDetectVoice}
                onCheckedChange={(checked) => {
                  setAutoDetectVoice(checked);
                  setStoredVoiceAutoDetect(checked);
                }}
              />
            </div>

            <Separator />

            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <Label>Recents Memory (RAG)</Label>
                <p className="text-sm text-muted-foreground">
                  Automatically pull relevant snippets from your saved Recents chats into new replies (skipped in Incognito).
                </p>
              </div>
              <Switch
                checked={ragEnabled}
                onCheckedChange={(checked) => {
                  setRagEnabled(checked);
                  setStoredRecentsRagEnabled(checked);
                }}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Shield className="h-5 w-5" />
              Security
            </CardTitle>
            <CardDescription>Account security settings</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium">Email</p>
                <p className="text-sm text-muted-foreground">{user.email}</p>
              </div>
            </div>
            <Separator />
            <Button variant="outline" onClick={openResetDialog} className="w-full gap-2">
              <KeyRound className="h-4 w-4" />
              Reset Password
            </Button>

            <Dialog open={resetOpen} onOpenChange={(open) => !resetting && setResetOpen(open)}>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2">
                    <KeyRound className="h-4 w-4" />
                    Reset Password
                  </DialogTitle>
                  <DialogDescription>
                    {hasPassword
                      ? "Enter your current password and choose a new password for your Liqueno account."
                      : "Set a password so you can sign in to Liqueno with your email and password too."}
                  </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleResetPassword} className="space-y-3.5">
                  {resetError && (
                    <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-foreground">
                      {resetError}
                    </div>
                  )}
                  {hasPassword && (
                    <div className="space-y-1.5">
                      <Label htmlFor="settings-current-password">Current Password</Label>
                      <Input
                        id="settings-current-password"
                        type="password"
                        placeholder="••••••••"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        disabled={resetting}
                      />
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <Label htmlFor="settings-new-password">New Password</Label>
                    <Input
                      id="settings-new-password"
                      type="password"
                      placeholder="At least 6 characters"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      disabled={resetting}
                    />
                    <PasswordStrengthIndicator password={newPassword} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="settings-confirm-password">Confirm New Password</Label>
                    <Input
                      id="settings-confirm-password"
                      type="password"
                      placeholder="Repeat new password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      disabled={resetting}
                    />
                  </div>
                  <DialogFooter className="pt-2">
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setResetOpen(false)}
                      disabled={resetting}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      progress={resetting}
                      progressLabel="Updating..."
                    >
                      Reset Password
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="destructive" className="w-full gap-2">
                  <Trash2 className="h-4 w-4" />
                  Delete Account
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This action cannot be undone. Hold the button below to permanently delete your account
                    and remove your profile data from Firestore.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter className="sm:items-center">
                  <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
                  <div className="w-full sm:w-52">
                    <HoldToDeleteButton
                      variant="full"
                      durationMs={1200}
                      disabled={deleting}
                      label={deleting ? "Deleting..." : "Hold to delete account"}
                      holdingLabel="Keep holding..."
                      onConfirm={handleDeleteAccount}
                    />
                  </div>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </CardContent>
        </Card>

        <Button
          onClick={handleSave}
          className="w-full"
          progress={saving}
          progressLabel="Saving..."
        >
          Save Preferences
        </Button>
      </div>
    </div>
  );
};

export default Settings;
