import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { doc, getDoc, updateDoc, serverTimestamp } from "firebase/firestore";
import { z } from "zod";
import { useAuth } from "@/hooks/useAuth";
import { db, handleFirestoreError, OperationType } from "@/lib/firebase";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Check, Loader2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { Progress } from "@/components/ui/progress";
import liquenoLogo from "@/assets/liqueno-logo.png";

const usernameSchema = z
  .string()
  .trim()
  .min(3, "Username must be at least 3 characters")
  .max(30, "Username must be less than 30 characters")
  .regex(/^[a-zA-Z0-9_]+$/, "Only letters, numbers, and underscores allowed");

const Onboarding = () => {
  const navigate = useNavigate();
  const { user, loading } = useAuth();
  const { toast } = useToast();
  const [username, setUsername] = useState("");
  const [checking, setChecking] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [redirectProgress, setRedirectProgress] = useState(0);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      navigate("/auth");
      return;
    }

    const path = `users/${user.uid}`;
    getDoc(doc(db, "users", user.uid))
      .then((snap) => {
        const data = snap.exists() ? snap.data() : null;
        if (data?.onboarded) {
          navigate("/");
          return;
        }
        const suggested =
          data?.username ||
          user.displayName?.replace(/\s+/g, "_") ||
          user.email?.split("@")[0] ||
          "";
        setUsername(suggested.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 30));
        setChecking(false);
      })
      .catch((err) => {
        handleFirestoreError(err, OperationType.GET, path);
        setChecking(false);
      });
  }, [user, loading, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setErrorMsg(null);

    const parsed = usernameSchema.safeParse(username);
    if (!parsed.success) {
      setErrorMsg(parsed.error.errors[0].message);
      return;
    }

    setSaving(true);
    const path = `users/${user.uid}`;
    try {
      await updateDoc(doc(db, "users", user.uid), {
        username: parsed.data,
        onboarded: true,
        updatedAt: serverTimestamp(),
      });
      toast({ description: "Welcome to Liqueno!" });
      setSuccess(true);
    } catch (err) {
      console.error("Failed to save username:", err);
      toast({ description: "Failed to save profile", variant: "destructive" });
      try {
        handleFirestoreError(err, OperationType.UPDATE, path);
      } catch {
        // Error surfaced via toast
      }
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (!success) return;
    const duration = 1500;
    const interval = 50;
    let progress = 0;
    const progressTimer = setInterval(() => {
      progress += (interval / duration) * 100;
      setRedirectProgress(Math.min(progress, 100));
    }, interval);
    const redirectTimer = setTimeout(() => {
      navigate("/");
    }, duration);
    return () => {
      clearInterval(progressTimer);
      clearTimeout(redirectTimer);
    };
  }, [success, navigate]);

  if (loading || checking) {
    return (
      <div className="flex items-center justify-center h-screen bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (success) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-background p-4">
        <Card className="w-full max-w-md text-center">
          <CardHeader>
            <div className="mx-auto mb-2 flex h-14 w-14 items-center justify-center rounded-full bg-green-100 dark:bg-green-900/30">
              <Check className="h-7 w-7 text-green-600 dark:text-green-500" />
            </div>
            <CardTitle>Profile complete!</CardTitle>
            <CardDescription>
              Your username is set. You&apos;re all ready to start using Liqueno.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Progress value={redirectProgress} className="h-2" />
            <Button className="w-full" onClick={() => navigate("/")}>
              Go to app now
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-center min-h-screen bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <img src={liquenoLogo} alt="Liqueno" className="h-14 w-14 rounded-full mx-auto mb-2" />
          <CardTitle>Choose your username</CardTitle>
          <CardDescription>
            Pick a username for your Liqueno profile. You can change it later in Profile.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="username">Username</Label>
              <Input
                id="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="your_username"
                autoFocus
                maxLength={30}
                autoComplete="off"
              />
              {errorMsg && <p className="text-xs text-destructive">{errorMsg}</p>}
              <p className="text-xs text-muted-foreground">
                3–30 characters. Letters, numbers, and underscores only.
              </p>
            </div>
            <Button type="submit" className="w-full" disabled={saving}>
              {saving ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Saving...
                </>
              ) : (
                "Continue"
              )}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
};

export default Onboarding;
