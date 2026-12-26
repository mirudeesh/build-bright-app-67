import { useEffect } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ChevronRight, Ghost, Mic, Search, ShieldCheck, Sparkles, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import liquenoLogo from "@/assets/liqueno-logo.png";
import { BRAND_NAME, COPYRIGHT_OWNER } from "@/lib/legal";

const FEATURES = [
  {
    icon: Sparkles,
    title: "Fast AI Answers & Writing",
    description: "Ask questions, draft polished messages, analyze images, and get clear step-by-step answers in seconds.",
  },
  {
    icon: Mic,
    title: "Voice Assistant",
    description: "Speak naturally in English or switch languages anytime. Auto-detects the language you use and replies in the same language.",
  },
  {
    icon: Search,
    title: "Recents Memory (RAG)",
    description: "Search past conversations by topic, keywords, or message text — and automatically pull relevant context into new chats.",
  },
  {
    icon: Ghost,
    title: "Incognito Chat",
    description: "Keep sensitive conversations off your history and Recents list with a persistent one-tap privacy toggle.",
  },
  {
    icon: Zap,
    title: "Free to Get Started",
    description: "Sign up in seconds with Google or Email/Password and start chatting right away with zero clutter.",
  },
  {
    icon: ShieldCheck,
    title: "Built by Mirudeesh",
    description: "Designed and developed with care by founder Mirudeesh with strong security headers, privacy controls, and safe file checks.",
  },
];

const QUICK_LINKS = [
  { label: "Log in or sign up", to: "/auth", description: "Access your Liqueno account" },
  { label: "Privacy Policy", to: "/privacy", description: "How your data is handled" },
  { label: "Terms of Service", to: "/terms", description: "Rules for using Liqueno" },
  { label: "Cookies Policy", to: "/cookies", description: "Essential cookies & storage" },
  { label: "Copyright Notice", to: "/copyright", description: "Brand & asset ownership" },
];

const Overview = () => {
  useEffect(() => {
    document.title = "Liqueno — Overview";
    return () => {
      document.title = "Liqueno";
    };
  }, []);

  return (
    <div className="min-h-[100dvh] bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="container mx-auto max-w-5xl px-4 py-3.5 flex items-center justify-between gap-3">
          <Link to="/overview" className="flex items-center gap-2.5">
            <img
              src={liquenoLogo}
              alt="Liqueno logo"
              draggable={false}
              onContextMenu={(e) => e.preventDefault()}
              className="h-8 w-8 rounded-lg ring-1 ring-white/10 select-none"
            />
            <span
              className="text-[19px] font-semibold tracking-[-0.02em] leading-none"
              style={{ fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" }}
            >
              {BRAND_NAME}
            </span>
          </Link>
          <Button asChild size="sm">
            <Link to="/auth">
              Log in or sign up
              <ArrowRight className="ml-1.5 h-4 w-4" />
            </Link>
          </Button>
        </div>
      </header>

      <main className="container mx-auto max-w-5xl px-4 py-12 space-y-14">
        <section className="text-center max-w-2xl mx-auto space-y-5">
          <img
            src={liquenoLogo}
            alt="Liqueno"
            draggable={false}
            onContextMenu={(e) => e.preventDefault()}
            className="h-16 w-16 rounded-2xl mx-auto ring-1 ring-white/10 select-none"
          />
          <h1 className="text-3xl sm:text-5xl font-bold tracking-tight">
            {BRAND_NAME}
          </h1>
          <p className="text-base sm:text-lg text-muted-foreground leading-relaxed">
            Use Liqueno to answer questions, write, chat by voice, and organize your conversations — all in one place.
            Get started for free.
          </p>
          <div className="flex items-center justify-center gap-3 pt-1">
            <Button asChild size="lg">
              <Link to="/auth">
                Get Started Free
                <ArrowRight className="ml-2 h-4 w-4" />
              </Link>
            </Button>
          </div>
        </section>

        <section aria-labelledby="features-heading" className="space-y-5">
          <h2 id="features-heading" className="text-xl font-semibold text-center">
            What you can do with {BRAND_NAME}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {FEATURES.map((feat) => {
              const Icon = feat.icon;
              return (
                <Card key={feat.title}>
                  <CardHeader className="pb-2">
                    <div className="h-9 w-9 rounded-lg bg-primary/10 flex items-center justify-center mb-2">
                      <Icon className="h-4.5 w-4.5 text-primary" />
                    </div>
                    <CardTitle className="text-base">{feat.title}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <CardDescription className="leading-relaxed">
                      {feat.description}
                    </CardDescription>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>

        <nav aria-label="Quick links" className="max-w-2xl mx-auto">
          <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-3">
            Explore {BRAND_NAME}
          </h2>
          <div className="divide-y divide-border rounded-xl border border-border bg-card overflow-hidden">
            {QUICK_LINKS.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className="flex items-center justify-between gap-4 px-4 py-3.5 hover:bg-accent/50 transition-colors"
              >
                <div>
                  <div className="text-sm font-medium text-foreground">{item.label}</div>
                  <div className="text-xs text-muted-foreground mt-0.5">{item.description}</div>
                </div>
                <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
              </Link>
            ))}
          </div>
        </nav>
      </main>

      <footer className="border-t border-border py-6 text-center text-xs text-muted-foreground space-y-2 px-4">
        <div className="flex items-center justify-center flex-wrap gap-x-4 gap-y-1">
          <Link to="/overview" className="hover:text-foreground hover:underline">Overview</Link>
          <Link to="/auth" className="hover:text-foreground hover:underline">Log in or sign up</Link>
          <Link to="/terms" className="hover:text-foreground hover:underline">Terms</Link>
          <Link to="/privacy" className="hover:text-foreground hover:underline">Privacy</Link>
          <Link to="/cookies" className="hover:text-foreground hover:underline">Cookies</Link>
          <Link to="/copyright" className="hover:text-foreground hover:underline">Copyright</Link>
        </div>
        <p>© {new Date().getFullYear()} {BRAND_NAME} · Founded by {COPYRIGHT_OWNER}. All rights reserved.</p>
      </footer>
    </div>
  );
};

export default Overview;
