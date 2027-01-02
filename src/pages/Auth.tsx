import { useState, useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import liquenoLogo from "@/assets/liqueno-logo.png";
import { Checkbox } from "@/components/ui/checkbox";
import { z } from "zod";
import { ArrowLeft, Loader2, Lock, Mail, ExternalLink } from "lucide-react";
import PasswordStrengthIndicator from "@/components/PasswordStrengthIndicator";
import { BRAND_NAME, COPYRIGHT_OWNER, setLocalTermsAccepted, CURRENT_TERMS_VERSION } from "@/lib/legal";
import {
  consumePendingNextPath,
  getSafeNextPath,
  POST_AUTH_NEXT_KEY,
  savePendingNextPath,
} from "@/lib/shareMessage";
import { doc, serverTimestamp, updateDoc } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";

const loginSchema = z.object({
  email: z.string().trim().email({ message: "Invalid email address" }),
  password: z.string().min(6, { message: "Password must be at least 6 characters" }),
});

const signupSchema = z
  .object({
    email: z.string().trim().email({ message: "Invalid email address" }),
    username: z
      .string()
      .trim()
      .min(3, { message: "Username must be at least 3 characters" })
      .max(30, { message: "Username must be less than 30 characters" })
      .regex(/^[a-zA-Z0-9_]+$/, { message: "Letters, numbers, and underscores only" })
      .optional()
      .or(z.literal("")),
    password: z.string().min(6, { message: "Password must be at least 6 characters" }),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords don't match",
    path: ["confirmPassword"],
  });

const setPasswordSchema = z
  .object({
    password: z.string().min(6, { message: "Password must be at least 6 characters" }),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords don't match",
    path: ["confirmPassword"],
  });

const GoogleIcon = () => (
  <svg className="mr-2 h-4 w-4" viewBox="0 0 24 24">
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

const AppleIcon = () => (
  <svg className="mr-2 h-4 w-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09l.01-.01zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
  </svg>
);

const Auth = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    user,
    loading,
    needsPasswordSetup,
    popupFallbackUrl,
    signIn,
    signUp,
    signInWithGoogle,
    signInWithApple,
    createPassword,
    skipPasswordSetup,
    sendResetEmail,
    resendVerificationEmail,
    refreshUser,
    signOut,
  } = useAuth();
  const { toast } = useToast();

  const [isLoading, setIsLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [appleLoading, setAppleLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<"login" | "signup">("login");
  const [loginNotice, setLoginNotice] = useState<{ message: string; action?: "signup" } | null>(null);
  const [signupNotice, setSignupNotice] = useState<{ message: string; action?: "login" } | null>(null);
  const [forgotPassword, setForgotPassword] = useState(false);
  const [forgotEmail, setForgotEmail] = useState("");
  const [rememberMe, setRememberMe] = useState(true);

  const pendingSharedPath = (() => {
    const q = new URLSearchParams(location.search).get("next");
    const safeQ = getSafeNextPath(q);
    if (safeQ) return safeQ;
    try {
      return getSafeNextPath(sessionStorage.getItem(POST_AUTH_NEXT_KEY));
    } catch {
      return null;
    }
  })();

  useEffect(() => {
    const q = new URLSearchParams(location.search).get("next");
    const safeQ = getSafeNextPath(q);
    if (safeQ) savePendingNextPath(safeQ);
  }, [location.search]);

  // Create password state (shown after Google Sign-In if no password is set yet)
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [setPasswordErrors, setSetPasswordErrors] = useState<Record<string, string>>({});

  // Login form state
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginErrors, setLoginErrors] = useState<Record<string, string>>({});

  // Signup form state
  const [signupEmail, setSignupEmail] = useState("");
  const [signupUsername, setSignupUsername] = useState("");
  const [signupPassword, setSignupPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [signupErrors, setSignupErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!loading && user && !needsPasswordSetup && user.emailVerified) {
      const target = consumePendingNextPath(location.search) || "/";
      navigate(target, { replace: true });
    }
  }, [loading, user, needsPasswordSetup, location.search, navigate]);

  const recordTermsAcceptance = async (uid: string) => {
    setLocalTermsAccepted(uid, true);
    try {
      await updateDoc(doc(db, "users_private", uid), {
        termsAccepted: true,
        termsAcceptedAt: serverTimestamp(),
        termsVersion: CURRENT_TERMS_VERSION,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // TermsGate in Index.tsx will retry/enforce server-side if doc isn't created yet
    }
  };

  const switchToSignup = (prefillEmail?: string) => {
    if (prefillEmail) setSignupEmail(prefillEmail);
    setLoginNotice(null);
    setSignupErrors({});
    setActiveTab("signup");
  };

  const switchToLogin = (prefillEmail?: string) => {
    if (prefillEmail) setLoginEmail(prefillEmail);
    setSignupNotice(null);
    setLoginErrors({});
    setActiveTab("login");
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginErrors({});
    setLoginNotice(null);
    try {
      const validated = loginSchema.parse({ email: loginEmail, password: loginPassword });
      setIsLoading(true);
      const { error } = await signIn(validated.email, validated.password, rememberMe);
      if (error) {
        if (error.code === "auth/invalid-credential" || error.code === "auth/wrong-password" || error.code === "auth/user-not-found") {
          const msg = "Account not found or wrong password. If you haven't created an account yet, please sign up first.";
          setLoginNotice({ message: msg, action: "signup" });
          toast({ title: "Please sign up or check password", description: msg, variant: "destructive" });
        } else if (error.code === "auth/operation-not-allowed") {
          const msg = "Email/Password login is disabled in Firebase Console. Use Continue with Google below, or enable Email/Password in Firebase Authentication.";
          setLoginNotice({ message: msg });
          toast({ title: "Email/Password disabled", description: msg, variant: "destructive" });
        } else {
          setLoginNotice({ message: error.message });
          toast({ title: "Login failed", description: error.message, variant: "destructive" });
        }
      }
    } catch (error) {
      if (error instanceof z.ZodError) {
        const errors: Record<string, string> = {};
        error.errors.forEach((err) => {
          if (err.path[0]) errors[err.path[0].toString()] = err.message;
        });
        setLoginErrors(errors);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setSignupErrors({});
    setSignupNotice(null);
    if (!acceptedTerms) {
      setSignupErrors({
        terms: "You must confirm you are 18+ and accept the Terms of Service, Privacy Policy, Cookies Policy, and Copyright Notice.",
      });
      return;
    }
    try {
      const validated = signupSchema.parse({
        email: signupEmail,
        username: signupUsername || undefined,
        password: signupPassword,
        confirmPassword,
      });
      setIsLoading(true);
      const { error } = await signUp(validated.email, validated.password, validated.username || undefined);
      if (error) {
        if (error.code === "auth/email-already-in-use") {
          const msg = "An account with this email already exists. Please log in instead.";
          setSignupNotice({ message: msg, action: "login" });
          toast({ title: "Account already exists", description: msg, variant: "destructive" });
        } else if (error.code === "auth/operation-not-allowed") {
          const msg = "Email/Password sign-up is disabled in Firebase Console. Use Continue with Google below, or enable Email/Password in Firebase Authentication.";
          setSignupNotice({ message: msg });
          toast({ title: "Email/Password disabled", description: msg, variant: "destructive" });
        } else {
          setSignupNotice({ message: error.message });
          toast({ title: "Signup failed", description: error.message, variant: "destructive" });
        }
      } else {
        if (auth.currentUser) {
          await recordTermsAcceptance(auth.currentUser.uid);
        }
        toast({
          title: "Account created!",
          description: "Check your Gmail inbox for a verification link.",
        });
      }
    } catch (error) {
      if (error instanceof z.ZodError) {
        const errors: Record<string, string> = {};
        error.errors.forEach((err) => {
          if (err.path[0]) errors[err.path[0].toString()] = err.message;
        });
        setSignupErrors(errors);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleSignIn = async (requireTerms = false) => {
    if (requireTerms && !acceptedTerms) {
      setSignupErrors({
        terms: "Please accept the Terms & Policies above before signing up with Google.",
      });
      toast({
        title: "Accept policies first",
        description: "Check the Terms & Policies box to continue.",
        variant: "destructive",
      });
      return;
    }
    setGoogleLoading(true);
    try {
      const { error } = await signInWithGoogle();
      if (error) {
        toast({
          title: "Google sign-in failed",
          description: error.message,
          variant: "destructive",
        });
      } else if (requireTerms && acceptedTerms && auth.currentUser) {
        await recordTermsAcceptance(auth.currentUser.uid);
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleAppleSignIn = async (requireTerms = false) => {
    if (requireTerms && !acceptedTerms) {
      setSignupErrors({
        terms: "Please accept the Terms & Policies above before signing up with Apple.",
      });
      toast({
        title: "Accept policies first",
        description: "Check the Terms & Policies box to continue.",
        variant: "destructive",
      });
      return;
    }
    setAppleLoading(true);
    try {
      const { error } = await signInWithApple();
      if (error) {
        const desc =
          error.code === "auth/operation-not-allowed"
            ? "Sign in with Apple is not enabled yet in Firebase Console (requires Apple Developer credentials)."
            : error.message;
        toast({
          title: "Apple sign-in failed",
          description: desc,
          variant: "destructive",
        });
      } else if (requireTerms && acceptedTerms && auth.currentUser) {
        await recordTermsAcceptance(auth.currentUser.uid);
      }
    } finally {
      setAppleLoading(false);
    }
  };

  const handleCreatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSetPasswordErrors({});
    try {
      const validated = setPasswordSchema.parse({
        password: newPassword,
        confirmPassword: confirmNewPassword,
      });
      setIsLoading(true);
      const { error } = await createPassword(validated.password);
      setIsLoading(false);
      if (error) {
        toast({
          title: "Could not save password",
          description:
            error.code === "auth/operation-not-allowed"
              ? "Enable Email/Password in Firebase Console to link a password, or click Skip for now."
              : error.message,
          variant: "destructive",
        });
        return;
      }
      setNewPassword("");
      setConfirmNewPassword("");
      toast({
        title: "Password created!",
        description: "You can now sign in with Google or your Gmail + password.",
      });
      navigate(consumePendingNextPath(location.search) || "/", { replace: true });
    } catch (error) {
      if (error instanceof z.ZodError) {
        const errors: Record<string, string> = {};
        error.errors.forEach((err) => {
          if (err.path[0]) errors[err.path[0].toString()] = err.message;
        });
        setSetPasswordErrors(errors);
      }
    }
  };

  const handleForgotFromSetup = async () => {
    if (!user?.email) return;
    setIsLoading(true);
    const { error } = await sendResetEmail(user.email);
    setIsLoading(false);
    if (error) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } else {
      toast({
        title: "Verification email sent",
        description: `Check ${user.email} for a link to set a new password.`,
      });
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgotEmail.trim()) {
      toast({ title: "Error", description: "Please enter your email.", variant: "destructive" });
      return;
    }
    setIsLoading(true);
    const { error } = await sendResetEmail(forgotEmail.trim());
    setIsLoading(false);
    if (error) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } else {
      toast({
        title: "Verification email sent",
        description: `Check ${forgotEmail.trim()} inbox for your password reset link.`,
      });
      setForgotPassword(false);
      setForgotEmail("");
    }
  };

  // Create Password Screen (shown for first-time Google Sign-In users with no password set yet)
  if (!loading && user && needsPasswordSetup) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <div className="w-full max-w-md">
          <div className="flex items-center justify-center gap-3 mb-8">
            <img src={liquenoLogo} alt="Liqueno logo" draggable={false} onContextMenu={(e) => e.preventDefault()} className="h-12 w-12 rounded-xl ring-1 ring-white/10 select-none" />
            <h1 className="text-3xl font-bold text-foreground">Liqueno</h1>
          </div>

          <Card>
            <CardHeader className="text-center">
              <div className="mx-auto mb-4 h-16 w-16 rounded-full bg-primary/10 flex items-center justify-center">
                <Lock className="h-8 w-8 text-primary" />
              </div>
              <CardTitle>Create a Password</CardTitle>
              <CardDescription>
                Signed in with Google as <span className="font-medium text-foreground">{user.email}</span>.
                Create a password so you can also sign in with email and password, or skip to continue.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreatePassword} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="setup-password">New Password</Label>
                  <Input
                    id="setup-password"
                    type="password"
                    placeholder="••••••••"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    disabled={isLoading}
                  />
                  <PasswordStrengthIndicator password={newPassword} />
                  {setPasswordErrors.password && (
                    <p className="text-sm text-destructive">{setPasswordErrors.password}</p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="setup-confirm-password">Confirm Password</Label>
                  <Input
                    id="setup-confirm-password"
                    type="password"
                    placeholder="••••••••"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    disabled={isLoading}
                  />
                  {setPasswordErrors.confirmPassword && (
                    <p className="text-sm text-destructive">{setPasswordErrors.confirmPassword}</p>
                  )}
                </div>

                <Button
                  type="submit"
                  className="w-full"
                  progress={isLoading}
                  progressLabel="Saving password..."
                >
                  Create Password & Continue
                </Button>

                <div className="flex flex-col gap-1 text-center pt-1">
                  <Button
                    type="button"
                    variant="ghost"
                    className="w-full text-sm"
                    onClick={() => {
                      skipPasswordSetup();
                      navigate(consumePendingNextPath(location.search) || "/", { replace: true });
                    }}
                    disabled={isLoading}
                  >
                    Skip for now
                  </Button>

                  <Button
                    type="button"
                    variant="link"
                    className="text-sm"
                    onClick={handleForgotFromSetup}
                    disabled={isLoading}
                  >
                    Forgot password? Send verification email
                  </Button>

                  <Button
                    type="button"
                    variant="ghost"
                    className="w-full text-muted-foreground text-sm"
                    onClick={() => void signOut()}
                    disabled={isLoading}
                  >
                    <ArrowLeft className="h-4 w-4 mr-2" />
                    Back to Login
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  // Email Verification Screen (for email/password sign-ups whose email isn't verified yet)
  if (!loading && user && !user.emailVerified) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <div className="w-full max-w-md">
          <div className="flex items-center justify-center gap-3 mb-8">
            <img src={liquenoLogo} alt="Liqueno logo" draggable={false} onContextMenu={(e) => e.preventDefault()} className="h-12 w-12 rounded-xl ring-1 ring-white/10 select-none" />
            <h1 className="text-3xl font-bold text-foreground">Liqueno</h1>
          </div>
          <Card>
            <CardHeader className="text-center">
              <div className="mx-auto mb-4 h-16 w-16 rounded-full bg-primary/10 flex items-center justify-center">
                <Mail className="h-8 w-8 text-primary" />
              </div>
              <CardTitle>Verify Your Email</CardTitle>
              <CardDescription>
                We sent a verification link to <span className="font-medium text-foreground">{user.email}</span>.
                Click the link in your Gmail inbox, then tap below.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <Button
                className="w-full"
                onClick={async () => {
                  setIsLoading(true);
                  await refreshUser();
                  setIsLoading(false);
                }}
                progress={isLoading}
                progressLabel="Checking..."
              >
                I've Verified My Email
              </Button>
              <Button
                variant="outline"
                className="w-full"
                onClick={async () => {
                  setIsLoading(true);
                  const { error } = await resendVerificationEmail();
                  setIsLoading(false);
                  if (error) {
                    toast({ title: "Error", description: error.message, variant: "destructive" });
                  } else {
                    toast({ title: "Sent!", description: "Check your Gmail inbox." });
                  }
                }}
                disabled={isLoading}
              >
                Resend Verification Email
              </Button>
              <Button variant="ghost" className="w-full" onClick={() => void signOut()}>
                <ArrowLeft className="h-4 w-4 mr-2" />
                Back to Login
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  // Forgot Password Screen
  if (forgotPassword) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <div className="w-full max-w-md">
          <div className="flex items-center justify-center gap-3 mb-8">
            <img src={liquenoLogo} alt="Liqueno logo" draggable={false} onContextMenu={(e) => e.preventDefault()} className="h-12 w-12 rounded-xl ring-1 ring-white/10 select-none" />
            <h1 className="text-3xl font-bold text-foreground">Liqueno</h1>
          </div>
          <Card>
            <CardHeader className="text-center">
              <CardTitle>Reset Password</CardTitle>
              <CardDescription>
                Enter your Gmail address and we'll send a verification link to set a new password
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleForgotPassword} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="forgot-email">Email</Label>
                  <Input
                    id="forgot-email"
                    type="email"
                    placeholder="you@gmail.com"
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    disabled={isLoading}
                  />
                </div>
                <Button
                  type="submit"
                  className="w-full"
                  progress={isLoading}
                  progressLabel="Sending..."
                >
                  Send Verification Link
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full"
                  onClick={() => setForgotPassword(false)}
                >
                  <ArrowLeft className="h-4 w-4 mr-2" />
                  Back to Login
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] flex items-center justify-center bg-background px-4 py-6">
      <div className="w-full max-w-md">
        <div className="flex items-center justify-center gap-3 mb-5">
          <img src={liquenoLogo} alt="Liqueno logo" draggable={false} onContextMenu={(e) => e.preventDefault()} className="h-10 w-10 rounded-xl ring-1 ring-white/10 select-none" />
          <h1 className="text-2xl font-bold text-foreground">Liqueno</h1>
        </div>
        {pendingSharedPath && (
          <div className="mb-3 rounded-xl border border-primary/30 bg-primary/10 px-3.5 py-2.5 text-center text-xs text-foreground">
            Sign in or create an account to view this shared message.
          </div>
        )}

        <Tabs
          value={activeTab}
          onValueChange={(val) => {
            setActiveTab(val === "signup" ? "signup" : "login");
            setLoginNotice(null);
            setSignupNotice(null);
          }}
          className="w-full"
        >
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="login">Login</TabsTrigger>
            <TabsTrigger value="signup">Sign Up</TabsTrigger>
          </TabsList>

          <TabsContent value="login">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle>Login</CardTitle>
                <CardDescription>Sign in to your Liqueno account</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3.5">
                {loginNotice && (
                  <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs text-foreground space-y-2">
                    <p>{loginNotice.message}</p>
                    {loginNotice.action === "signup" && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => switchToSignup(loginEmail.trim())}
                      >
                        Go to Sign Up
                      </Button>
                    )}
                  </div>
                )}

                <form onSubmit={handleLogin} className="space-y-3.5">
                  <div className="space-y-1.5">
                    <Label htmlFor="login-email">Email</Label>
                    <Input
                      id="login-email"
                      type="email"
                      placeholder="you@gmail.com"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      disabled={isLoading}
                    />
                    {loginErrors.email && <p className="text-xs text-destructive">{loginErrors.email}</p>}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="login-password">Password</Label>
                      <button
                        type="button"
                        className="text-xs text-primary hover:underline"
                        onClick={() => setForgotPassword(true)}
                      >
                        Forgot password?
                      </button>
                    </div>
                    <Input
                      id="login-password"
                      type="password"
                      placeholder="••••••••"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      disabled={isLoading}
                    />
                    {loginErrors.password && <p className="text-xs text-destructive">{loginErrors.password}</p>}
                  </div>

                  <div className="flex items-center space-x-2">
                    <Checkbox
                      id="remember-me"
                      checked={rememberMe}
                      onCheckedChange={(checked) => setRememberMe(checked === true)}
                    />
                    <Label htmlFor="remember-me" className="text-sm font-normal cursor-pointer">
                      Remember me
                    </Label>
                  </div>

                  <Button
                    type="submit"
                    className="w-full"
                    progress={isLoading}
                    progressLabel="Logging in..."
                  >
                    Login
                  </Button>
                </form>

                <div className="space-y-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    onClick={() => void handleGoogleSignIn(false)}
                    disabled={isLoading || appleLoading}
                    progress={googleLoading}
                    progressLabel="Connecting..."
                  >
                    <GoogleIcon />
                    Continue with Google
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    onClick={() => void handleAppleSignIn(false)}
                    disabled={isLoading || googleLoading}
                    progress={appleLoading}
                    progressLabel="Connecting..."
                  >
                    <AppleIcon />
                    Continue with Apple
                  </Button>

                  {popupFallbackUrl && (
                    <a
                      href={popupFallbackUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-center gap-2 text-sm text-primary hover:underline"
                    >
                      <ExternalLink className="h-4 w-4" />
                      Open in Browser to Sign In
                    </a>
                  )}
                </div>

                <p className="text-center text-xs text-muted-foreground pt-1">
                  Don&apos;t have an account?{" "}
                  <button
                    type="button"
                    className="text-primary font-medium hover:underline"
                    onClick={() => switchToSignup(loginEmail.trim())}
                  >
                    Sign Up
                  </button>
                </p>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="signup">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle>Sign Up</CardTitle>
                <CardDescription>Create a new account to continue to Liqueno</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {signupNotice && (
                  <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs text-foreground space-y-2">
                    <p>{signupNotice.message}</p>
                    {signupNotice.action === "login" && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => switchToLogin(signupEmail.trim())}
                      >
                        Go to Login
                      </Button>
                    )}
                  </div>
                )}

                <form onSubmit={handleSignup} className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="signup-email">Email</Label>
                    <Input
                      id="signup-email"
                      type="email"
                      placeholder="you@gmail.com"
                      value={signupEmail}
                      onChange={(e) => setSignupEmail(e.target.value)}
                      disabled={isLoading}
                    />
                    {signupErrors.email && <p className="text-xs text-destructive">{signupErrors.email}</p>}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="signup-username">Username (optional)</Label>
                    <Input
                      id="signup-username"
                      type="text"
                      placeholder="cooluser123"
                      value={signupUsername}
                      onChange={(e) => setSignupUsername(e.target.value)}
                      disabled={isLoading}
                    />
                    {signupErrors.username && <p className="text-xs text-destructive">{signupErrors.username}</p>}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="signup-password">Password</Label>
                      <Input
                        id="signup-password"
                        type="password"
                        placeholder="••••••••"
                        value={signupPassword}
                        onChange={(e) => setSignupPassword(e.target.value)}
                        disabled={isLoading}
                      />
                      {signupErrors.password && <p className="text-xs text-destructive">{signupErrors.password}</p>}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="confirm-password">Confirm Password</Label>
                      <Input
                        id="confirm-password"
                        type="password"
                        placeholder="••••••••"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        disabled={isLoading}
                      />
                      {signupErrors.confirmPassword && (
                        <p className="text-xs text-destructive">{signupErrors.confirmPassword}</p>
                      )}
                    </div>
                  </div>
                  <PasswordStrengthIndicator password={signupPassword} />

                  <div className="space-y-1">
                    <div className="flex items-start space-x-2">
                      <Checkbox
                        id="signup-accept-terms"
                        checked={acceptedTerms}
                        onCheckedChange={(checked) => {
                          setAcceptedTerms(checked === true);
                          if (checked === true) {
                            setSignupErrors((prev) => ({ ...prev, terms: "" }));
                          }
                        }}
                        className="mt-0.5"
                      />
                      <Label
                        htmlFor="signup-accept-terms"
                        className="text-xs leading-relaxed font-normal cursor-pointer text-muted-foreground"
                      >
                        I confirm that I am <strong>18 or older</strong> and agree to the{" "}
                        <Link to="/terms" className="text-primary hover:underline">
                          Terms of Service
                        </Link>
                        ,{" "}
                        <Link to="/privacy" className="text-primary hover:underline">
                          Privacy Policy
                        </Link>
                        ,{" "}
                        <Link to="/cookies" className="text-primary hover:underline">
                          Cookies Policy
                        </Link>
                        , and{" "}
                        <Link to="/copyright" className="text-primary hover:underline">
                          Copyright Notice
                        </Link>
                        .
                      </Label>
                    </div>
                    {signupErrors.terms && (
                      <p className="text-xs text-destructive">{signupErrors.terms}</p>
                    )}
                  </div>

                  <Button
                    type="submit"
                    className="w-full"
                    disabled={!acceptedTerms}
                    progress={isLoading}
                    progressLabel="Creating account..."
                  >
                    Sign Up
                  </Button>
                </form>

                <div className="space-y-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    onClick={() => void handleGoogleSignIn(true)}
                    disabled={isLoading || appleLoading}
                    progress={googleLoading}
                    progressLabel="Connecting..."
                  >
                    <GoogleIcon />
                    Continue with Google
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    onClick={() => void handleAppleSignIn(true)}
                    disabled={isLoading || googleLoading}
                    progress={appleLoading}
                    progressLabel="Connecting..."
                  >
                    <AppleIcon />
                    Continue with Apple
                  </Button>

                  {popupFallbackUrl && (
                    <a
                      href={popupFallbackUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-center gap-2 text-sm text-primary hover:underline"
                    >
                      <ExternalLink className="h-4 w-4" />
                      Open in Browser to Sign In
                    </a>
                  )}
                </div>

                <p className="text-center text-xs text-muted-foreground pt-1">
                  Already have an account?{" "}
                  <button
                    type="button"
                    className="text-primary font-medium hover:underline"
                    onClick={() => switchToLogin(signupEmail.trim())}
                  >
                    Login
                  </button>
                </p>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        <footer className="mt-6 text-center space-y-1.5 text-[11.5px] text-muted-foreground">
          <nav aria-label="Footer links" className="flex items-center justify-center flex-wrap gap-x-3 gap-y-1">
            <Link to="/overview" className="hover:text-foreground hover:underline">Overview</Link>
            <Link to="/terms" className="hover:text-foreground hover:underline">Terms</Link>
            <Link to="/privacy" className="hover:text-foreground hover:underline">Privacy</Link>
            <Link to="/cookies" className="hover:text-foreground hover:underline">Cookies</Link>
            <Link to="/copyright" className="hover:text-foreground hover:underline">Copyright</Link>
          </nav>
          <p>© {new Date().getFullYear()} {BRAND_NAME} · Founded by {COPYRIGHT_OWNER}. All rights reserved.</p>
        </footer>
      </div>
    </div>
  );
};

export default Auth;
