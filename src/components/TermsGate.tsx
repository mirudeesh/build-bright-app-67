import { useState } from "react";
import { Link } from "react-router-dom";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Cookie, Copyright, FileText, Loader2, Lock, ShieldCheck } from "lucide-react";
import liquenoLogo from "@/assets/liqueno-logo.png";
import { BRAND_NAME, COPYRIGHT_OWNER, CURRENT_TERMS_VERSION } from "@/lib/legal";

interface TermsGateProps {
  userEmail?: string | null;
  onAccept: () => Promise<void>;
  onDecline: () => Promise<void>;
}

const TermsGate = ({ userEmail, onAccept, onDecline }: TermsGateProps) => {
  const [checked, setChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [declining, setDeclining] = useState(false);

  const handleAccept = async () => {
    if (!checked || submitting) return;
    setSubmitting(true);
    try {
      await onAccept();
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecline = async () => {
    setDeclining(true);
    try {
      await onDecline();
    } finally {
      setDeclining(false);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full flex items-center justify-center bg-background p-4">
      <Card className="w-full max-w-lg border-border shadow-xl">
        <CardHeader className="text-center space-y-2 pb-4">
          <img
            src={liquenoLogo}
            alt="Liqueno logo"
            draggable={false}
            onContextMenu={(e) => e.preventDefault()}
            className="h-12 w-12 mx-auto rounded-xl ring-1 ring-white/10 select-none"
          />
          <CardTitle className="text-xl flex items-center justify-center gap-2">
            <ShieldCheck className="h-5 w-5 text-teal-400" />
            Accept Terms &amp; Policies
          </CardTitle>
          <CardDescription>
            {userEmail ? (
              <>Before entering {BRAND_NAME} chat as <span className="text-foreground font-medium">{userEmail}</span>, please review and accept our policies.</>
            ) : (
              <>Before entering {BRAND_NAME} chat, please review and accept our policies.</>
            )}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <Link
              to="/terms"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2.5 rounded-xl border border-border bg-muted/40 px-3 py-2.5 hover:bg-accent transition-colors"
            >
              <FileText className="h-4 w-4 text-teal-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-foreground">Terms of Service</div>
                <div className="text-[11px] text-muted-foreground truncate">18+ eligibility &amp; rules</div>
              </div>
            </Link>

            <Link
              to="/privacy"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2.5 rounded-xl border border-border bg-muted/40 px-3 py-2.5 hover:bg-accent transition-colors"
            >
              <Lock className="h-4 w-4 text-teal-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-foreground">Privacy Policy</div>
                <div className="text-[11px] text-muted-foreground truncate">How data is protected</div>
              </div>
            </Link>

            <Link
              to="/cookies"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2.5 rounded-xl border border-border bg-muted/40 px-3 py-2.5 hover:bg-accent transition-colors"
            >
              <Cookie className="h-4 w-4 text-teal-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-foreground">Cookies Policy</div>
                <div className="text-[11px] text-muted-foreground truncate">Essential site storage</div>
              </div>
            </Link>

            <Link
              to="/copyright"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2.5 rounded-xl border border-border bg-muted/40 px-3 py-2.5 hover:bg-accent transition-colors"
            >
              <Copyright className="h-4 w-4 text-teal-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-foreground">Copyright &amp; IP</div>
                <div className="text-[11px] text-muted-foreground truncate">Logo &amp; site rights</div>
              </div>
            </Link>
          </div>

          <p className="text-[11.5px] text-muted-foreground bg-muted/30 border border-border/60 rounded-lg px-3 py-2 leading-relaxed">
            © {new Date().getFullYear()} {BRAND_NAME} · Founded by {COPYRIGHT_OWNER}. All rights reserved.
            Copying, cloning, or redistributing the {BRAND_NAME} logo, design, or content without written
            permission is strictly prohibited.
          </p>

          <div className="flex items-start gap-2.5 pt-1">
            <Checkbox
              id="accept-terms-gate"
              checked={checked}
              onCheckedChange={(val) => setChecked(val === true)}
              className="mt-0.5"
            />
            <Label htmlFor="accept-terms-gate" className="text-xs leading-relaxed font-normal cursor-pointer">
              I confirm that I am <strong>18 or older</strong> (or legal adult age in my region) and
              have read and agree to the{" "}
              <Link to="/terms" target="_blank" rel="noopener noreferrer" className="text-primary underline">
                Terms of Service
              </Link>
              ,{" "}
              <Link to="/privacy" target="_blank" rel="noopener noreferrer" className="text-primary underline">
                Privacy Policy
              </Link>
              ,{" "}
              <Link to="/cookies" target="_blank" rel="noopener noreferrer" className="text-primary underline">
                Cookies Policy
              </Link>
              , and{" "}
              <Link to="/copyright" target="_blank" rel="noopener noreferrer" className="text-primary underline">
                Copyright Notice
              </Link>{" "}
              (v{CURRENT_TERMS_VERSION}).
            </Label>
          </div>

          <div className="flex flex-col sm:flex-row gap-2 pt-1">
            <Button
              type="button"
              className="flex-1"
              disabled={!checked || submitting || declining}
              onClick={() => void handleAccept()}
            >
              {submitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Saving...
                </>
              ) : (
                "Accept & Enter Liqueno Chat"
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={submitting || declining}
              onClick={() => void handleDecline()}
            >
              {declining ? "Signing out..." : "Decline & Sign Out"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export default TermsGate;
