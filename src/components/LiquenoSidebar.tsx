import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { BRAND_NAME, COPYRIGHT_OWNER } from "@/lib/legal";
import {
  ChevronDown,
  ChevronRight,
  Compass,
  Globe,
  Image as ImageIcon,
  Library,
  LogOut,
  MoreHorizontal,
  PanelLeft,
  Pencil,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  SquarePen,
  User,
  Mic,
  Check,
  X,
} from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ConversationRecord } from "@/lib/conversationInsights";
import { searchRecentsRag } from "@/lib/recentsRag";
import { HoldToDeleteButton } from "@/components/HoldToDeleteButton";
import type { ComposerMode } from "@/components/ChatInput";

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function renderHighlightedText(text: string, terms: string[]) {
  const cleanTerms = [...new Set(terms.map((t) => t.trim()).filter((t) => t.length >= 2))];
  if (!text || cleanTerms.length === 0) return text;
  const pattern = new RegExp(`(${cleanTerms.map(escapeRegExp).join("|")})`, "ig");
  const parts = text.split(pattern);
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark
        key={idx}
        className="rounded-[3px] bg-teal-500/25 px-0.5 text-foreground font-medium"
      >
        {part}
      </mark>
    ) : (
      <span key={idx}>{part}</span>
    )
  );
}

interface LiquenoSidebarProps {
  open: boolean;
  onToggle: () => void;
  isIncognito?: boolean;
  conversations: ConversationRecord[];
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  onNewChat: () => void;
  onCreateWithMode: (mode: ComposerMode) => void;
  onOpenVoiceAssistant: () => void;
  onSendStarterPrompt: (prompt: string) => void;
  onRenameConversation: (id: string, newTopic: string) => void;
  onDeleteConversation: (id: string) => void;
  displayName: string;
  userEmail?: string | null;
  avatarSrc?: string;
  isAdmin: boolean;
  onNavigateProfile: () => void;
  onNavigateSettings: () => void;
  onNavigateAdmin: () => void;
  onSignOut: () => void;
}

const EXPLORE_STARTERS = [
  {
    title: "Who founded Liqueno?",
    subtitle: "Ask about Liqueno and its creator",
    prompt: "Who is the founder of Liqueno?",
  },
  {
    title: "Summarize a topic",
    subtitle: "Get crisp key points and keywords",
    prompt: "Explain how Wi-Fi 6 improves speed and battery life with key points.",
  },
  {
    title: "Write & polish a message",
    subtitle: "Draft a clear, natural email or note",
    prompt: "Write a short, polite follow-up email after a project meeting.",
  },
  {
    title: "Create an image concept",
    subtitle: "Turn an idea into a detailed prompt",
    prompt: "Give me a creative prompt for a cinematic minimalist logo wallpaper.",
  },
  {
    title: "Debug code fast",
    subtitle: "Find bugs and clean up logic",
    prompt: "Give me a quick checklist to diagnose slow React rendering performance.",
  },
  {
    title: "Plan a study roadmap",
    subtitle: "Break down a big skill into steps",
    prompt: "Create a 4-week beginner roadmap to learn TypeScript from scratch.",
  },
];

const INITIAL_RECENTS_COUNT = 8;

const LiquenoSidebar = ({
  open,
  onToggle,
  isIncognito = false,
  conversations,
  activeConversationId,
  onSelectConversation,
  onNewChat,
  onCreateWithMode,
  onOpenVoiceAssistant,
  onSendStarterPrompt,
  onRenameConversation,
  onDeleteConversation,
  displayName,
  userEmail,
  avatarSrc,
  isAdmin,
  onNavigateProfile,
  onNavigateSettings,
  onNavigateAdmin,
  onSignOut,
}: LiquenoSidebarProps) => {
  const [showAll, setShowAll] = useState(false);
  const [searchExpanded, setSearchExpanded] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [exploreOpen, setExploreOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const visibleConversations = showAll
    ? conversations
    : conversations.slice(0, INITIAL_RECENTS_COUNT);

  const ragResults = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return [];
    return searchRecentsRag(conversations, q, { limit: 25 });
  }, [conversations, searchQuery]);

  const expandAndFocusSearch = () => {
    setSearchExpanded(true);
    requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
  };

  const collapseSearch = () => {
    setSearchQuery("");
    setSearchExpanded(false);
    searchInputRef.current?.blur();
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (!open) onToggle();
        expandAndFocusSearch();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onToggle]);

  const startRename = (conv: ConversationRecord) => {
    setOpenMenuId(null);
    setEditingId(conv.id);
    setEditingTitle(conv.topic);
  };

  const commitRename = () => {
    if (editingId && editingTitle.trim()) {
      onRenameConversation(editingId, editingTitle.trim());
    }
    setEditingId(null);
    setEditingTitle("");
  };

  const closeMobileIfNeeded = () => {
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      onToggle();
    }
  };

  const sidebarContent = (
    <aside
      aria-label="Liqueno chat history sidebar"
      className="flex flex-col h-full w-[272px] shrink-0 bg-[#f6f6f5] dark:bg-[#1d2021] text-foreground border-r border-border/70 select-none"
    >
      {/* Top Header: clean sans-serif wordmark + collapse icon */}
      <div className="flex items-center justify-between px-4 pt-3.5 pb-2.5">
        <span
          className="text-[19px] font-semibold tracking-[-0.02em] text-foreground/95 leading-none"
          style={{ fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" }}
        >
          Liqueno
        </span>
        <button
          type="button"
          onClick={onToggle}
          aria-label="Toggle sidebar"
          className="h-8 w-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
        >
          <PanelLeft className="h-[18px] w-[18px] stroke-[1.8]" />
        </button>
      </div>

      {/* Primary actions */}
      <div className="px-2.5 space-y-0.5 pb-3">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            closeMobileIfNeeded();
          }}
          className="w-full flex items-center gap-3 px-2.5 py-2 rounded-lg text-[14px] font-medium text-foreground/95 bg-black/[0.04] dark:bg-white/[0.05] hover:bg-black/[0.08] dark:hover:bg-white/[0.1] transition-colors"
        >
          <SquarePen className="h-[17px] w-[17px] shrink-0 text-foreground/80" />
          <span>New chat</span>
        </button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[14px] font-normal text-foreground/90 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors"
            >
              <span className="flex items-center gap-3">
                <Plus className="h-[18px] w-[18px] shrink-0 text-foreground/75" />
                <span>Create</span>
              </span>
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="start" className="w-56">
            <DropdownMenuItem
              onClick={() => {
                onCreateWithMode("image");
                closeMobileIfNeeded();
              }}
            >
              <ImageIcon className="mr-2 h-4 w-4" />
              Create an image or sticker
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                onCreateWithMode("write");
                closeMobileIfNeeded();
              }}
            >
              <Pencil className="mr-2 h-4 w-4" />
              Write or edit
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                onCreateWithMode("search");
                closeMobileIfNeeded();
              }}
            >
              <Globe className="mr-2 h-4 w-4" />
              Search the web
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => {
                onOpenVoiceAssistant();
                closeMobileIfNeeded();
              }}
            >
              <Mic className="mr-2 h-4 w-4" />
              Voice assistant
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Scrollable Recents List */}
      <div className="flex-1 overflow-y-auto px-2.5 pb-2 min-h-0">
        <div className="relative flex items-center justify-between gap-2 px-1.5 pt-1 pb-2 h-9">
          <span
            className={`px-1 text-[12px] font-medium text-muted-foreground whitespace-nowrap transition-[opacity,transform,width] duration-200 ease-glide ${
              searchExpanded
                ? "opacity-0 -translate-x-2 w-0 overflow-hidden pointer-events-none px-0"
                : "opacity-100 translate-x-0"
            }`}
          >
            Recents
          </span>

          <div
            className={`relative flex items-center overflow-hidden rounded-full border transition-[width,background-color,border-color,box-shadow] duration-300 ease-glide ${
              searchExpanded
                ? "w-full h-8 bg-black/[0.05] dark:bg-white/[0.07] border-border/80 ring-1 ring-teal-500/20 px-2.5"
                : "w-7 h-7 bg-transparent border-transparent hover:bg-black/[0.06] dark:hover:bg-white/[0.08]"
            }`}
          >
            <button
              type="button"
              onClick={() => {
                if (!searchExpanded) expandAndFocusSearch();
                else searchInputRef.current?.focus();
              }}
              aria-label="Search recents"
              title="Search recents (Ctrl+K)"
              className={`flex items-center justify-center shrink-0 text-muted-foreground hover:text-foreground transition-colors ${
                searchExpanded ? "h-5 w-5 mr-1.5" : "h-7 w-7"
              }`}
            >
              <Search className="h-3.5 w-3.5" />
            </button>

            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") collapseSearch();
              }}
              onBlur={() => {
                if (!searchQuery.trim()) setSearchExpanded(false);
              }}
              placeholder="Search recents (RAG)..."
              aria-label="Search recent conversations"
              tabIndex={searchExpanded ? 0 : -1}
              className={`min-w-0 flex-1 bg-transparent text-[12.5px] text-foreground placeholder:text-muted-foreground/75 focus:outline-none transition-opacity duration-200 ${
                searchExpanded ? "opacity-100" : "opacity-0 pointer-events-none w-0"
              }`}
            />

            {searchExpanded && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={collapseSearch}
                aria-label="Close search"
                className="h-5 w-5 flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-black/10 dark:hover:bg-white/10 shrink-0 ml-1 transition-colors"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        {isIncognito && (
          <div className="mx-1 mb-2 rounded-lg border border-violet-500/30 bg-violet-600/10 px-2.5 py-2 text-[11.5px] text-violet-700 dark:text-violet-300 leading-snug">
            Incognito is ON — turn it off in the header to save new chats here.
          </div>
        )}

        {searchQuery.trim() ? (
          ragResults.length === 0 ? (
            <div className="px-2.5 py-6 text-[12.5px] text-muted-foreground/80 leading-relaxed text-center">
              No matching chats for &ldquo;{searchQuery.trim()}&rdquo;.
            </div>
          ) : (
            <div className="space-y-1">
              <div className="px-2 pb-1 text-[10.5px] text-muted-foreground/80 flex items-center justify-between">
                <span>{ragResults.length} ranked match{ragResults.length === 1 ? "" : "es"}</span>
                <span className="text-teal-600 dark:text-teal-400 font-medium">RAG</span>
              </div>
              {ragResults.map((hit) => {
                const conv = hit.conversation;
                const isActive = conv.id === activeConversationId;
                return (
                  <div
                    key={conv.id}
                    className={`group relative rounded-lg px-2.5 py-2 border transition-colors ${
                      isActive
                        ? "bg-black/[0.08] dark:bg-white/[0.11] border-border/80 text-foreground"
                        : "border-transparent hover:border-border/60 text-foreground/85 hover:bg-black/[0.05] dark:hover:bg-white/[0.07]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectConversation(conv.id);
                        closeMobileIfNeeded();
                      }}
                      className="w-full text-left pr-6"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[13px] font-medium leading-snug truncate flex-1">
                          {renderHighlightedText(conv.topic, hit.matchedTerms)}
                        </span>
                        <span className="shrink-0 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-teal-500/15 text-teal-700 dark:text-teal-300">
                          {hit.normalizedScore}%
                        </span>
                      </div>
                      {hit.snippet && (
                        <p className="text-[11px] text-muted-foreground leading-snug line-clamp-2 mt-0.5">
                          {renderHighlightedText(hit.snippet, hit.matchedTerms)}
                        </p>
                      )}
                      <div className="mt-1 flex items-center gap-1.5 text-[10px] text-muted-foreground/75">
                        <span className="capitalize">Match: {hit.matchedIn}</span>
                      </div>
                    </button>
                    <div className="absolute right-1.5 top-2 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                      <HoldToDeleteButton
                        variant="icon"
                        ariaLabel={`Hold to delete ${conv.topic}`}
                        label="Hold to delete"
                        onConfirm={() => onDeleteConversation(conv.id)}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : conversations.length === 0 ? (
          <div className="px-2.5 py-6 text-[12.5px] text-muted-foreground/80 leading-relaxed">
            Your recent chats will appear here.
          </div>
        ) : (
          <div className="space-y-0.5">
            {visibleConversations.map((conv) => {
              const isActive = conv.id === activeConversationId;
              const isEditing = conv.id === editingId;

              return (
                <div
                  key={conv.id}
                  className={`group relative flex items-center rounded-lg px-3 py-2 transition-colors ${
                    isActive
                      ? "bg-black/[0.08] dark:bg-white/[0.11] text-foreground"
                      : "text-foreground/85 hover:bg-black/[0.05] dark:hover:bg-white/[0.07] hover:text-foreground"
                  }`}
                >
                  {isEditing ? (
                    <div className="flex-1 min-w-0 flex items-center gap-1">
                      <Input
                        autoFocus
                        value={editingTitle}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitRename();
                          if (e.key === "Escape") setEditingId(null);
                        }}
                        className="h-7 text-xs px-2 py-1"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 shrink-0"
                        onClick={commitRename}
                        aria-label="Save topic"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 shrink-0"
                        onClick={() => setEditingId(null)}
                        aria-label="Cancel rename"
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onSelectConversation(conv.id);
                        closeMobileIfNeeded();
                      }}
                      className="flex-1 min-w-0 text-left pr-12"
                      title={conv.about ? `${conv.topic} — ${conv.about}` : conv.topic}
                    >
                      <div className="text-[13.5px] font-normal leading-snug truncate">
                        {conv.topic}
                      </div>
                    </button>
                  )}

                  {!isEditing && (
                    <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                      <HoldToDeleteButton
                        variant="icon"
                        ariaLabel={`Hold to delete ${conv.topic}`}
                        label="Hold to delete"
                        onConfirm={() => onDeleteConversation(conv.id)}
                      />
                      <DropdownMenu
                        open={openMenuId === conv.id}
                        onOpenChange={(next) => setOpenMenuId(next ? conv.id : null)}
                      >
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            aria-label={`Options for ${conv.topic}`}
                            onClick={(e) => e.stopPropagation()}
                            className="h-6 w-6 flex items-center justify-center rounded-md text-muted-foreground hover:bg-black/10 dark:hover:bg-white/10 hover:text-foreground transition-colors"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-44 p-1">
                          <DropdownMenuItem onClick={() => startRename(conv)}>
                            <Pencil className="mr-2 h-3.5 w-3.5" />
                            Rename topic
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <HoldToDeleteButton
                            variant="menu"
                            label="Hold to delete"
                            holdingLabel="Deleting..."
                            onConfirm={() => {
                              setOpenMenuId(null);
                              onDeleteConversation(conv.id);
                            }}
                          />
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  )}
                </div>
              );
            })}

            {conversations.length > INITIAL_RECENTS_COUNT && (
              <button
                type="button"
                onClick={() => setShowAll((prev) => !prev)}
                className="w-full text-left px-2.5 py-2 text-[13px] font-medium text-muted-foreground hover:text-foreground transition-colors"
              >
                {showAll ? "Show less" : `Show all (${conversations.length})`}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Bottom Utility Links & Profile Footer */}
      <div className="px-2.5 pt-2 pb-2.5 space-y-0.5 border-t border-border/50">
        <button
          type="button"
          onClick={() => setLibraryOpen(true)}
          className="w-full flex items-center gap-3 px-2.5 py-2 rounded-lg text-[13.5px] text-foreground/90 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors"
        >
          <Library className="h-[17px] w-[17px] shrink-0 text-foreground/75" />
          <span>Your library</span>
        </button>

        <button
          type="button"
          onClick={() => setExploreOpen(true)}
          className="w-full flex items-center gap-3 px-2.5 py-2 rounded-lg text-[13.5px] text-foreground/90 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors"
        >
          <Compass className="h-[17px] w-[17px] shrink-0 text-foreground/75" />
          <span>Explore</span>
        </button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="w-full flex items-center gap-2.5 px-2 py-2 mt-1 rounded-lg hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors text-left"
            >
              <Avatar className="h-7 w-7 shrink-0">
                <AvatarImage src={avatarSrc} alt={displayName} />
                <AvatarFallback className="text-xs font-semibold bg-teal-600 text-white">
                  {displayName.charAt(0).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="flex-1 min-w-0 flex items-center gap-1 text-[13.5px]">
                <span className="font-medium truncate">{displayName}</span>
                <span className="text-muted-foreground shrink-0">· Free</span>
                <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0 ml-0.5" />
              </div>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-56">
            <DropdownMenuLabel className="font-normal">
              <p className="text-sm font-medium truncate">{displayName}</p>
              {userEmail && (
                <p className="text-xs text-muted-foreground truncate">{userEmail}</p>
              )}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onNavigateProfile}>
              <User className="mr-2 h-4 w-4" />
              Profile
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onNavigateSettings}>
              <Settings className="mr-2 h-4 w-4" />
              Settings
            </DropdownMenuItem>
            {isAdmin && (
              <DropdownMenuItem onClick={onNavigateAdmin}>
                <ShieldCheck className="mr-2 h-4 w-4" />
                Admin
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={onSignOut}
              className="text-destructive focus:text-destructive"
            >
              <LogOut className="mr-2 h-4 w-4" />
              Logout
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <div className="px-2 pt-1.5 text-[10.5px] text-muted-foreground/80 space-y-1">
          <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5">
            <Link to="/terms" className="hover:text-foreground hover:underline">Terms</Link>
            <Link to="/privacy" className="hover:text-foreground hover:underline">Privacy</Link>
            <Link to="/cookies" className="hover:text-foreground hover:underline">Cookies</Link>
            <Link to="/copyright" className="hover:text-foreground hover:underline">Copyright</Link>
          </div>
          <div>© {new Date().getFullYear()} {BRAND_NAME} · {COPYRIGHT_OWNER}</div>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop persistent collapsible rail */}
      {open && <div className="hidden md:flex h-full shrink-0">{sidebarContent}</div>}

      {/* Mobile slide-over drawer */}
      {open && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
            onClick={onToggle}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full shadow-2xl">{sidebarContent}</div>
        </div>
      )}

      {/* Library Dialog (topics, summaries, keypoints, keywords) */}
      <Dialog open={libraryOpen} onOpenChange={setLibraryOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[82vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Library className="h-4 w-4" />
              Your library
            </DialogTitle>
            <DialogDescription>
              Saved conversations with highlighted topics, summaries, key points, and keywords.
            </DialogDescription>
          </DialogHeader>
          <div className="overflow-y-auto space-y-3 pr-1">
            {conversations.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">
                Start chatting with Liqueno to build your library.
              </p>
            ) : (
              conversations.map((conv) => (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => {
                    onSelectConversation(conv.id);
                    setLibraryOpen(false);
                    closeMobileIfNeeded();
                  }}
                  className="w-full text-left rounded-xl border border-border bg-card p-3.5 hover:bg-accent/50 transition-colors space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-foreground truncate">
                      {conv.topic}
                    </span>
                    <span className="text-[11px] text-muted-foreground shrink-0">
                      {conv.messages.length} msgs
                    </span>
                  </div>
                  {conv.about && (
                    <p className="text-xs text-muted-foreground line-clamp-2">{conv.about}</p>
                  )}
                  {conv.keypoints.length > 0 && (
                    <ul className="space-y-1 border-l-2 border-primary/50 pl-2.5">
                      {conv.keypoints.slice(0, 2).map((pt, i) => (
                        <li key={i} className="text-xs text-foreground/85 line-clamp-1">
                          {pt}
                        </li>
                      ))}
                    </ul>
                  )}
                  {conv.keywords.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {conv.keywords.slice(0, 6).map((kw) => (
                        <span
                          key={kw}
                          className="text-[11px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-200 font-medium"
                        >
                          {kw}
                        </span>
                      ))}
                    </div>
                  )}
                </button>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Explore Dialog */}
      <Dialog open={exploreOpen} onOpenChange={setExploreOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="h-4 w-4" />
              Explore Liqueno
            </DialogTitle>
            <DialogDescription>
              Pick a starter prompt to jump right into a new conversation.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-1">
            {EXPLORE_STARTERS.map((starter) => (
              <button
                key={starter.title}
                type="button"
                onClick={() => {
                  setExploreOpen(false);
                  onSendStarterPrompt(starter.prompt);
                  closeMobileIfNeeded();
                }}
                className="text-left rounded-xl border border-border p-3 hover:bg-accent/70 transition-colors"
              >
                <div className="text-sm font-medium text-foreground">{starter.title}</div>
                <div className="text-xs text-muted-foreground mt-0.5">{starter.subtitle}</div>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default LiquenoSidebar;
