import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, Cookie, Copyright, FileText, Lock, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import liquenoLogo from "@/assets/liqueno-logo.png";
import {
  BRAND_NAME,
  CONTACT_EMAIL,
  COPYRIGHT_OWNER,
  CURRENT_TERMS_VERSION,
} from "@/lib/legal";

export type LegalSection = "terms" | "privacy" | "cookies" | "copyright";

const TABS: Array<{ id: LegalSection; path: string; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "terms", path: "/terms", label: "Terms of Service", icon: FileText },
  { id: "privacy", path: "/privacy", label: "Privacy Policy", icon: Lock },
  { id: "cookies", path: "/cookies", label: "Cookies Policy", icon: Cookie },
  { id: "copyright", path: "/copyright", label: "Copyright & IP", icon: Copyright },
];

const Legal = () => {
  const navigate = useNavigate();
  const location = useLocation();

  const activeSection: LegalSection = location.pathname.includes("privacy")
    ? "privacy"
    : location.pathname.includes("cookies")
      ? "cookies"
      : location.pathname.includes("copyright")
        ? "copyright"
        : "terms";

  return (
    <div className="min-h-[100dvh] bg-background text-foreground">
      <header className="border-b border-border bg-card/80 backdrop-blur-sm sticky top-0 z-10">
        <div className="container mx-auto max-w-4xl px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/"))}
              aria-label="Go back"
            >
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <img
              src={liquenoLogo}
              alt="Liqueno logo"
              draggable={false}
              onContextMenu={(e) => e.preventDefault()}
              className="h-8 w-8 rounded-lg ring-1 ring-white/10 select-none"
            />
            <div>
              <h1 className="text-base md:text-lg font-semibold leading-tight">
                {BRAND_NAME} Legal &amp; Policies
              </h1>
              <p className="text-[11px] text-muted-foreground">
                Effective date: {CURRENT_TERMS_VERSION}
              </p>
            </div>
          </div>
          <Link to="/" className="text-xs text-primary hover:underline shrink-0">
            Back to {BRAND_NAME}
          </Link>
        </div>
      </header>

      <main className="container mx-auto max-w-4xl px-4 py-6 space-y-6">
        {/* Section tabs */}
        <nav aria-label="Legal policy sections" className="flex flex-wrap gap-2">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = tab.id === activeSection;
            return (
              <Link
                key={tab.id}
                to={tab.path}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs md:text-sm font-medium border transition-colors ${
                  isActive
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card text-foreground/85 border-border hover:bg-accent"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </Link>
            );
          })}
        </nav>

        <Card>
          <CardContent className="p-5 md:p-7 space-y-5 text-sm leading-relaxed text-foreground/90">
            {activeSection === "terms" && (
              <>
                <div>
                  <h2 className="text-xl font-bold text-foreground mb-1">Terms of Service</h2>
                  <p className="text-xs text-muted-foreground">
                    Last updated: {CURRENT_TERMS_VERSION}
                  </p>
                </div>

                <section className="space-y-1.5">
                  <h3 className="font-semibold text-foreground">1. Acceptance of Terms</h3>
                  <p>
                    By creating an account, signing in, or accessing {BRAND_NAME} (`https://liqueno.cloud.run`),
                    you agree to be bound by these Terms of Service, our{" "}
                    <Link to="/privacy" className="text-primary underline">Privacy Policy</Link>,{" "}
                    <Link to="/cookies" className="text-primary underline">Cookies Policy</Link>, and{" "}
                    <Link to="/copyright" className="text-primary underline">Copyright &amp; IP Notice</Link>.
                    If you do not agree, you may not access or use the {BRAND_NAME} chat tab.
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h3 className="font-semibold text-foreground">2. Eligibility (18+)</h3>
                  <p>
                    You must be <strong>18 years of age or older</strong> (or the legal age of majority
                    in your country or region, if higher) to create an account, sign in, or use{" "}
                    {BRAND_NAME}. By accessing {BRAND_NAME}, you represent and warrant that you meet
                    this minimum age requirement. Accounts found to belong to users under 18 may be
                    suspended or terminated.
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h3 className="font-semibold text-foreground">3. Accounts &amp; Security</h3>
                  <p>
                    You must verify your email address and keep your login credentials secure. You are
                    responsible for all activity under your account. {BRAND_NAME} reserves the right to
                    suspend or terminate accounts that violate these Terms or attempt to abuse, probe,
                    or disrupt the service.
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h3 className="font-semibold text-foreground">4. Acceptable Use</h3>
                  <ul className="list-disc pl-5 space-y-1 text-foreground/85">
                    <li>Do not use {BRAND_NAME} for unlawful, harmful, abusive, or deceptive activity.</li>
                    <li>Do not attempt to bypass rate limits, authentication, or security controls.</li>
                    <li>Do not scrape, clone, copy, or redistribute {BRAND_NAME}&apos;s logo, brand assets, UI, or source code.</li>
                  </ul>
                </section>

                <section className="space-y-1.5">
                  <h3 className="font-semibold text-foreground">5. AI-Generated Responses</h3>
                  <p>
                    {BRAND_NAME} provides AI-generated answers for informational and productivity use.
                    Responses may occasionally contain inaccuracies and should not replace qualified
                    legal, medical, or financial advice.
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h3 className="font-semibold text-foreground">6. Ownership &amp; Changes</h3>
                  <p>
                    {BRAND_NAME} is founded and developed by <strong>{COPYRIGHT_OWNER}</strong>. All rights
                    to the platform, branding, and design are reserved. We may update these Terms from
                    time to time; continued use after updates requires acceptance of the revised Terms.
                  </p>
                </section>
              </>
            )}

            {activeSection === "privacy" && (
              <>
                <div>
                  <h2 className="text-xl font-bold text-foreground mb-1">Privacy Policy</h2>
                  <p className="text-xs text-muted-foreground">
                    Last updated: {CURRENT_TERMS_VERSION}
                  </p>
                </div>

                <section className="space-y-1.5">
                  <h3 className="font-semibold text-foreground">1. Information We Collect</h3>
                  <ul className="list-disc pl-5 space-y-1 text-foreground/85">
                    <li><strong>Account information:</strong> Email address, display name, username, and optional profile photo via Firebase Authentication.</li>
                    <li><strong>Preferences:</strong> Theme, voice selection, language, notification settings, and legal terms acceptance timestamp.</li>
                    <li><strong>Conversations:</strong> Saved chat history stored privately per account in Google Cloud Firestore (`liqueno-db`) unless Incognito mode is turned ON.</li>
                  </ul>
                </section>

                <section className="space-y-1.5">
                  <h3 className="font-semibold text-foreground">2. Incognito Mode</h3>
                  <p>
                    When Incognito mode is enabled, your chat messages stay only in active browser memory
                    and are not saved to Recents, browser chat history, or Firestore.
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h3 className="font-semibold text-foreground">3. AI Processing &amp; Security</h3>
                  <p>
                    Chat prompts are verified with your Firebase ID token and processed through our
                    secured Cloudflare Worker proxy to generate AI replies. All traffic is encrypted
                    over HTTPS/TLS, and strict Firestore owner-only rules ensure no other user can read
                    your private data or conversations.
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h3 className="font-semibold text-foreground">4. Your Rights &amp; Data Deletion</h3>
                  <p>
                    You can delete individual conversations from the sidebar or permanently delete your
                    account and profile data anytime in <strong>Settings → Security → Delete Account</strong>.
                  </p>
                </section>
              </>
            )}

            {activeSection === "cookies" && (
              <>
                <div>
                  <h2 className="text-xl font-bold text-foreground mb-1">Cookies &amp; Local Storage Policy</h2>
                  <p className="text-xs text-muted-foreground">
                    Last updated: {CURRENT_TERMS_VERSION}
                  </p>
                </div>

                <section className="space-y-1.5">
                  <h3 className="font-semibold text-foreground">1. How We Use Cookies &amp; Browser Storage</h3>
                  <p>
                    {BRAND_NAME} uses strictly essential cookies and browser storage (`localStorage` /
                    `sessionStorage`) so the website works securely and remembers your preferences.
                    We do <strong>not</strong> use third-party advertising cookies or cross-site trackers.
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h3 className="font-semibold text-foreground">2. Categories Used</h3>
                  <ul className="list-disc pl-5 space-y-1 text-foreground/85">
                    <li><strong>Essential authentication storage:</strong> Keeps your Firebase Auth session active securely.</li>
                    <li><strong>Preference storage:</strong> Remembers your theme (`Dark` / `Light`), default voice, language, auto-detect toggle, and Incognito mode switch.</li>
                    <li><strong>Legal consent record:</strong> Caches your acceptance of the current Terms &amp; Policies version (`{CURRENT_TERMS_VERSION}`).</li>
                    <li><strong>Recent chat cache:</strong> Stores a local copy of your saved conversations for instant loading (disabled in Incognito mode).</li>
                  </ul>
                </section>

                <section className="space-y-1.5">
                  <h3 className="font-semibold text-foreground">3. Managing Cookies &amp; Storage</h3>
                  <p>
                    You can clear cookies and site storage anytime through your browser settings. Note
                    that clearing essential storage will sign you out and reset local preferences.
                  </p>
                </section>
              </>
            )}

            {activeSection === "copyright" && (
              <>
                <div>
                  <h2 className="text-xl font-bold text-foreground mb-1">
                    Copyright &amp; Intellectual Property Notice
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    © {new Date().getFullYear()} {BRAND_NAME} · Founded &amp; Developed by {COPYRIGHT_OWNER}. All Rights Reserved.
                  </p>
                </div>

                <section className="space-y-1.5">
                  <h3 className="font-semibold text-foreground">1. Protected Intellectual Property</h3>
                  <p>
                    The <strong>{BRAND_NAME}</strong> name, interlocking &ldquo;L&rdquo; logo mark, favicon,
                    branding, visual design, layout, custom graphics, website copy, source code, and
                    software assets are the exclusive intellectual property of <strong>{COPYRIGHT_OWNER}</strong>{" "}
                    and are protected by applicable copyright, trademark, and intellectual property laws
                    in India and internationally.
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h3 className="font-semibold text-foreground">2. Strict Prohibition on Unauthorized Copying</h3>
                  <p>No person, organization, or automated system may, without prior written permission from {COPYRIGHT_OWNER}:</p>
                  <ul className="list-disc pl-5 space-y-1 text-foreground/85">
                    <li>Copy, download, trace, alter, or reuse the {BRAND_NAME} logo, icon, or brand identity.</li>
                    <li>Clone, scrape, republish, mirror, or redistribute this website, its design, or source code.</li>
                    <li>Use {BRAND_NAME}&apos;s name, logo, or assets in any competing app, product, website, or commercial promotion.</li>
                    <li>Remove, obscure, or modify any copyright or ownership notice on {BRAND_NAME}.</li>
                  </ul>
                </section>

                <section className="space-y-1.5">
                  <h3 className="font-semibold text-foreground">3. Copyright Enforcement &amp; Takedown Notices</h3>
                  <p>
                    Unauthorized use or copying of any {BRAND_NAME} logo, code, design, or website content
                    constitutes infringement. {COPYRIGHT_OWNER} reserves the right to issue formal copyright
                    infringement claims, DMCA / IT Act takedown notices to hosting providers, registrars,
                    and platforms, and pursue all available civil or legal remedies.
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h3 className="font-semibold text-foreground">4. Permissions &amp; Infringement Reports</h3>
                  <p>
                    To request written permission to use any {BRAND_NAME} asset or to report suspected
                    unauthorized copying, contact:
                  </p>
                  <p className="inline-flex items-center gap-2 font-medium text-foreground bg-muted/60 rounded-lg px-3 py-2">
                    <Mail className="h-4 w-4 text-primary" />
                    <a href={`mailto:${CONTACT_EMAIL}`} className="hover:underline">
                      {CONTACT_EMAIL}
                    </a>
                  </p>
                </section>
              </>
            )}

            <div className="pt-4 border-t border-border text-xs text-muted-foreground flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <span>© {new Date().getFullYear()} {BRAND_NAME} · Founded by {COPYRIGHT_OWNER}. All rights reserved.</span>
              <a href={`mailto:${CONTACT_EMAIL}`} className="text-primary hover:underline">
                {CONTACT_EMAIL}
              </a>
            </div>
          </CardContent>
        </Card>
      </main>
    </div>
  );
};

export default Legal;
