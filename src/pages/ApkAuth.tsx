import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import {
  GoogleAuthProvider,
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
} from "firebase/auth";
import { CheckCircle2, Loader2, AlertCircle, ExternalLink } from "lucide-react";
import { auth } from "@/lib/firebase";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import liquenoLogo from "@/assets/liqueno-logo.png";

const SESSION_KEY = "liqueno_apk_auth_session";

const GoogleIcon = () => (
  <svg className="mr-2 h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
    <path
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      fill="#4285F4"
    />
    <path
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      fill="#34A853"
    />
    <path
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      fill="#FBBC05"
    />
    <path
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      fill="#EA4335"
    />
  </svg>
);

const ApkAuth = () => {
  const location = useLocation();
  const querySession = new URLSearchParams(location.search).get("s") || "";
  const [sessionId, setSessionId] = useState<string>(() => {
    if (querySession) return querySession;
    try {
      return sessionStorage.getItem(SESSION_KEY) || "";
    } catch {
      return "";
    }
  });
  const [status, setStatus] = useState<"idle" | "working" | "done" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (querySession) {
      setSessionId(querySession);
      try {
        sessionStorage.setItem(SESSION_KEY, querySession);
      } catch {
        // Ignore storage errors
      }
    }
  }, [querySession]);

  const sendTokenToApp = async (targetSession: string, idToken?: string, accessToken?: string) => {
    if (!targetSession || !idToken) {
      throw new Error("Could not retrieve your Google sign-in token. Please try again.");
    }
    const resp = await fetch("/api/apk-auth/complete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: targetSession,
        idToken,
        accessToken: accessToken || "",
      }),
    });
    if (!resp.ok) {
      const data = await resp.json().catch(() => ({}));
      throw new Error(data.error || "Sign-in session expired. Go back to Liqueno and tap Continue with Google again.");
    }
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // Ignore
    }
    setStatus("done");
    setTimeout(() => {
      window.location.href = "liqueno://auth-done";
    }, 300);
  };

  // Handle redirect fallback result if mobile browser blocked the popup
  useEffect(() => {
    let active = true;
    void getRedirectResult(auth)
      .then(async (result) => {
        if (!active || !result) return;
        const storedSession =
          querySession ||
          (() => {
            try {
              return sessionStorage.getItem(SESSION_KEY) || "";
            } catch {
              return "";
            }
          })();
        if (!storedSession) return;
        setStatus("working");
        const cred = GoogleAuthProvider.credentialFromResult(result);
        await sendTokenToApp(storedSession, cred?.idToken, cred?.accessToken);
      })
      .catch((err) => {
        if (!active) return;
        setStatus("error");
        setErrorMessage(
          err instanceof Error ? err.message : "Google sign-in failed. Please try again."
        );
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleContinueWithGoogle = async () => {
    if (!sessionId || !/^[a-f0-9]{32}$/.test(sessionId)) {
      setStatus("error");
      setErrorMessage("Invalid or expired app sign-in link. Go back to Liqueno and try again.");
      return;
    }

    setStatus("working");
    setErrorMessage(null);

    try {
      sessionStorage.setItem(SESSION_KEY, sessionId);
    } catch {
      // Ignore
    }

    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });

    try {
      const result = await signInWithPopup(auth, provider);
      const cred = GoogleAuthProvider.credentialFromResult(result);
      await sendTokenToApp(sessionId, cred?.idToken, cred?.accessToken);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || "";
      if (code === "auth/popup-blocked") {
        // Fallback to full-page redirect inside Chrome (safe & Google-compliant)
        try {
          await signInWithRedirect(auth, provider);
          return;
        } catch (redirectErr) {
          setStatus("error");
          setErrorMessage(
            redirectErr instanceof Error ? redirectErr.message : "Could not open Google sign-in."
          );
          return;
        }
      }
      if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
        setStatus("idle");
        return;
      }
      setStatus("error");
      setErrorMessage(
        err instanceof Error ? err.message : "Google sign-in failed. Please try again."
      );
    }
  };

  return (
    <div className="min-h-[100dvh] bg-background flex flex-col items-center justify-center p-4">
      <div className="flex items-center gap-3 mb-6">
        <img
          src={liquenoLogo}
          alt="Liqueno"
          draggable={false}
          className="h-11 w-11 rounded-xl ring-1 ring-white/10"
        />
        <span
          className="text-2xl font-semibold tracking-tight text-foreground"
          style={{ fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" }}
        >
          Liqueno
        </span>
      </div>

      <Card className="w-full max-w-sm border-border bg-card">
        <CardHeader className="text-center space-y-1.5">
          <CardTitle className="text-lg">
            {status === "done" ? "Signed in!" : "Sign in to Liqueno App"}
          </CardTitle>
          <CardDescription className="text-xs leading-relaxed">
            {status === "done"
              ? "Returning you to the Liqueno Android app now."
              : "Complete Google sign-in safely in your browser, then you'll return right back to the app."}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {status === "done" ? (
            <div className="space-y-3 text-center">
              <CheckCircle2 className="h-12 w-12 text-emerald-500 mx-auto" />
              <Button
                type="button"
                className="w-full gap-1.5 bg-blue-600 hover:bg-blue-700 text-white"
                onClick={() => {
                  window.location.href = "liqueno://auth-done";
                }}
              >
                <ExternalLink className="h-4 w-4" />
                Return to Liqueno App
              </Button>
            </div>
          ) : (
            <>
              {errorMessage && (
                <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <Button
                type="button"
                variant="outline"
                disabled={status === "working" || !sessionId}
                className="w-full h-11 font-medium"
                onClick={() => void handleContinueWithGoogle()}
              >
                {status === "working" ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Signing in...
                  </>
                ) : (
                  <>
                    <GoogleIcon />
                    Continue with Google
                  </>
                )}
              </Button>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default ApkAuth;
