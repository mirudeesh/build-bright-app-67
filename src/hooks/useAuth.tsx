import { useState, useEffect, createContext, useContext, ReactNode } from 'react';
import {
  User,
  GoogleAuthProvider,
  OAuthProvider,
  EmailAuthProvider,
  signInWithPopup,
  signInWithCredential,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  sendPasswordResetEmail,
  sendEmailVerification,
  linkWithCredential,
  reauthenticateWithCredential,
  updatePassword,
  updateProfile,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
} from 'firebase/auth';
import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '@/lib/firebase';

export interface AuthErrorResult {
  message: string;
  code?: string;
}

interface AuthContextType {
  user: User | null;
  loading: boolean;
  isAdmin: boolean;
  hasPassword: boolean;
  needsPasswordSetup: boolean;
  popupFallbackUrl: string | null;
  signUp: (email: string, password: string, username?: string) => Promise<{ error: AuthErrorResult | null }>;
  signIn: (email: string, password: string, rememberMe?: boolean) => Promise<{ error: AuthErrorResult | null }>;
  signInWithGoogle: () => Promise<{ error: AuthErrorResult | null }>;
  signInWithApple: () => Promise<{ error: AuthErrorResult | null }>;
  createPassword: (password: string) => Promise<{ error: AuthErrorResult | null }>;
  resetPassword: (newPassword: string, currentPassword?: string) => Promise<{ error: AuthErrorResult | null }>;
  skipPasswordSetup: () => void;
  sendResetEmail: (email: string) => Promise<{ error: AuthErrorResult | null }>;
  resendVerificationEmail: () => Promise<{ error: AuthErrorResult | null }>;
  refreshUser: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const ADMIN_EMAIL = 'notmirudeesh@gmail.com';
const SKIP_PASSWORD_PREFIX = 'liqueno_skip_pw_';

function hasSkippedPasswordSetup(uid: string): boolean {
  try {
    return sessionStorage.getItem(`${SKIP_PASSWORD_PREFIX}${uid}`) === 'true';
  } catch {
    return false;
  }
}

function markSkippedPasswordSetup(uid: string, skipped: boolean) {
  try {
    if (skipped) {
      sessionStorage.setItem(`${SKIP_PASSWORD_PREFIX}${uid}`, 'true');
    } else {
      sessionStorage.removeItem(`${SKIP_PASSWORD_PREFIX}${uid}`);
    }
  } catch {
    // Ignore storage errors
  }
}

function sanitizeUsername(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 30);
}

function detectPasswordProvider(u: User): boolean {
  return u.providerData.some((p) => p.providerId === 'password');
}

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasPassword, setHasPassword] = useState(false);
  const [needsPasswordSetup, setNeedsPasswordSetup] = useState(false);
  const [popupFallbackUrl, setPopupFallbackUrl] = useState<string | null>(null);

  const isAdmin = Boolean(user && user.email === ADMIN_EMAIL && user.emailVerified);

  const syncUserDocs = async (firebaseUser: User): Promise<boolean> => {
    const uid = firebaseUser.uid;
    const providerHasPw = detectPasswordProvider(firebaseUser);
    let docHasPw = providerHasPw;

    // 1. Sync public-safe profile doc (/users/{uid})
    const profilePath = `users/${uid}`;
    const profileRef = doc(db, 'users', uid);
    try {
      const profileSnap = await getDoc(profileRef);
      if (!profileSnap.exists()) {
        const defaultUsername = sanitizeUsername(
          firebaseUser.displayName?.replace(/\s+/g, '_') ||
            firebaseUser.email?.split('@')[0] ||
            'user'
        );
        await setDoc(profileRef, {
          uid,
          displayName: (firebaseUser.displayName || '').slice(0, 100),
          username: defaultUsername,
          photoURL: (firebaseUser.photoURL || '').slice(0, 2048),
          onboarded: Boolean(defaultUsername),
          role: 'user',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, profilePath);
    }

    // 2. Sync owner-only private doc (/users_private/{uid})
    const privatePath = `users_private/${uid}`;
    const privateRef = doc(db, 'users_private', uid);
    try {
      const privateSnap = await getDoc(privateRef);
      if (!privateSnap.exists()) {
        if (firebaseUser.email) {
          await setDoc(privateRef, {
            uid,
            email: firebaseUser.email,
            hasPassword: providerHasPw,
            updatedAt: serverTimestamp(),
          });
        }
      } else {
        const data = privateSnap.data();
        docHasPw = Boolean(data?.hasPassword || providerHasPw);
        if (providerHasPw && !data?.hasPassword) {
          await updateDoc(privateRef, {
            hasPassword: true,
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, privatePath);
    }

    return docHasPw;
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setHasPassword(false);
        setNeedsPasswordSetup(false);
        setLoading(false);
        return;
      }

      const providerHasPw = detectPasswordProvider(nextUser);
      const skipped = hasSkippedPasswordSetup(nextUser.uid);
      if (providerHasPw || skipped) {
        setHasPassword(providerHasPw);
        setNeedsPasswordSetup(false);
        setLoading(false);
      }

      try {
        const hasPw = await syncUserDocs(nextUser);
        setHasPassword(hasPw);
        setNeedsPasswordSetup(!hasPw && !hasSkippedPasswordSetup(nextUser.uid));
      } catch (err) {
        console.error('Failed to sync user docs:', err);
        setHasPassword(providerHasPw);
        setNeedsPasswordSetup(!providerHasPw && !skipped);
      } finally {
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  const signUp = async (email: string, password: string, username?: string) => {
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      const cleanName = sanitizeUsername(username || email.split('@')[0]);
      if (cleanName) {
        await updateProfile(cred.user, { displayName: cleanName });
        const profileRef = doc(db, 'users', cred.user.uid);
        const existingSnap = await getDoc(profileRef);
        if (existingSnap.exists()) {
          await updateDoc(profileRef, {
            displayName: cleanName.slice(0, 100),
            username: cleanName,
            onboarded: true,
            updatedAt: serverTimestamp(),
          }).catch((err) => handleFirestoreError(err, OperationType.UPDATE, `users/${cred.user.uid}`));
        } else {
          await setDoc(profileRef, {
            uid: cred.user.uid,
            displayName: cleanName.slice(0, 100),
            username: cleanName,
            photoURL: '',
            onboarded: true,
            role: 'user',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch((err) => handleFirestoreError(err, OperationType.CREATE, `users/${cred.user.uid}`));
        }
      }
      await sendEmailVerification(cred.user, {
        url: `${window.location.origin}/auth`,
      }).catch((err) => console.warn('Email verification send error:', err));

      setHasPassword(true);
      setNeedsPasswordSetup(false);
      return { error: null };
    } catch (err: unknown) {
      const e = err as { message?: string; code?: string };
      return { error: { message: e.message || 'Sign up failed', code: e.code } };
    }
  };

  const signIn = async (email: string, password: string, rememberMe = true) => {
    try {
      await setPersistence(
        auth,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      );
      await signInWithEmailAndPassword(auth, email, password);
      setHasPassword(true);
      setNeedsPasswordSetup(false);
      return { error: null };
    } catch (err: unknown) {
      const e = err as { message?: string; code?: string };
      return { error: { message: e.message || 'Login failed', code: e.code } };
    }
  };

  const toBase64Url = (bytes: Uint8Array): string => {
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };

  const signInWithGoogleNative = async (): Promise<{ error: AuthErrorResult | null }> => {
    try {
      const verifierBytes = new Uint8Array(32);
      crypto.getRandomValues(verifierBytes);
      const verifier = toBase64Url(verifierBytes);
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
      const challenge = toBase64Url(new Uint8Array(digest));

      const startResp = await fetch('/api/apk-auth/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challenge }),
      });
      if (!startResp.ok) {
        return { error: { message: 'Could not start Google sign-in. Please try again.' } };
      }
      const { sessionId } = (await startResp.json()) as { sessionId?: string };
      if (!sessionId) {
        return { error: { message: 'Could not initialize Google sign-in session.' } };
      }

      const authUrl = `${window.location.origin}/apk-auth?s=${encodeURIComponent(sessionId)}`;
      let browserClosed = false;
      const listener = await Browser.addListener('browserFinished', () => {
        browserClosed = true;
      });

      const cleanup = async () => {
        try {
          await listener.remove();
        } catch {
          // Ignore
        }
      };

      const claimOnce = async () => {
        const resp = await fetch(`/api/apk-auth/claim?s=${encodeURIComponent(sessionId)}`, {
          method: 'GET',
          headers: { 'X-Liqueno-Verifier': verifier },
        });
        if (resp.status === 410) {
          return { status: 'expired' as const };
        }
        if (!resp.ok) {
          return { status: 'error' as const };
        }
        return (await resp.json()) as {
          status: 'pending' | 'ready' | 'expired';
          idToken?: string;
          accessToken?: string;
        };
      };

      await Browser.open({ url: authUrl, presentationStyle: 'popover' });

      const deadline = Date.now() + 90_000;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        const res = await claimOnce().catch(() => ({ status: 'pending' as const }));
        if (res.status === 'ready' && res.idToken) {
          try {
            await Browser.close();
          } catch {
            // Browser may already be closed
          }
          await cleanup();
          const credential = GoogleAuthProvider.credential(res.idToken, res.accessToken || undefined);
          await signInWithCredential(auth, credential);
          return { error: null };
        }
        if (res.status === 'expired') {
          await cleanup();
          return { error: { message: 'Google sign-in timed out. Please try again.' } };
        }
        if (browserClosed) {
          // One final check in case the user finished right as the tab closed
          const finalCheck = await claimOnce().catch(() => ({ status: 'expired' as const }));
          await cleanup();
          if (finalCheck.status === 'ready' && finalCheck.idToken) {
            const credential = GoogleAuthProvider.credential(
              finalCheck.idToken,
              finalCheck.accessToken || undefined
            );
            await signInWithCredential(auth, credential);
            return { error: null };
          }
          return { error: { message: 'Google sign-in cancelled.', code: 'auth/popup-closed-by-user' } };
        }
      }

      await cleanup();
      return { error: { message: 'Google sign-in timed out. Please try again.' } };
    } catch (err: unknown) {
      const e = err as { message?: string; code?: string };
      return { error: { message: e.message || 'Google sign-in failed', code: e.code } };
    }
  };

  const signInWithGoogle = async () => {
    // Normalize 127.0.0.1 to localhost (Firebase authorizes localhost, not numeric IPv4)
    const standaloneUrl = new URL(window.location.href);
    if (standaloneUrl.hostname === '127.0.0.1') {
      standaloneUrl.hostname = 'localhost';
      window.location.replace(standaloneUrl.toString());
      return { error: null };
    }

    // Native Android/iOS Capacitor WebView cannot run Google OAuth popups (disallowed_useragent)
    if (Capacitor.isNativePlatform()) {
      return signInWithGoogleNative();
    }

    // Embedded iframe previews cannot reliably run popups
    let isEmbedded = false;
    try {
      isEmbedded = window.self !== window.top;
    } catch {
      isEmbedded = true;
    }
    if (isEmbedded) {
      setPopupFallbackUrl(standaloneUrl.toString());
    }

    try {
      setPopupFallbackUrl(null);
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(Object.assign(new Error('Google sign-in timed out.'), { code: 'auth/popup-blocked' })),
          45_000
        )
      );
      await Promise.race([signInWithPopup(auth, provider), timeoutPromise]);
      return { error: null };
    } catch (err: unknown) {
      const e = err as { message?: string; code?: string };
      const code = e.code || '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/unauthorized-domain'
      ) {
        setPopupFallbackUrl(standaloneUrl.toString());
      }
      return { error: { message: e.message || 'Google sign-in failed', code } };
    }
  };

  const signInWithApple = async () => {
    const standaloneUrl = new URL(window.location.href);
    if (standaloneUrl.hostname === '127.0.0.1') {
      standaloneUrl.hostname = 'localhost';
      window.location.replace(standaloneUrl.toString());
      return { error: null };
    }

    if (Capacitor.isNativePlatform()) {
      return {
        error: {
          message: 'Please use Continue with Google or Email/Password inside the Android app.',
          code: 'auth/operation-not-supported-in-this-environment',
        },
      };
    }

    try {
      setPopupFallbackUrl(null);
      const provider = new OAuthProvider('apple.com');
      provider.addScope('email');
      provider.addScope('name');
      await signInWithPopup(auth, provider);
      return { error: null };
    } catch (err: unknown) {
      const e = err as { message?: string; code?: string };
      const code = e.code || '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/unauthorized-domain'
      ) {
        setPopupFallbackUrl(standaloneUrl.toString());
      }
      return { error: { message: e.message || 'Apple sign-in failed', code } };
    }
  };

  const createPassword = async (password: string) => {
    const current = auth.currentUser;
    if (!current || !current.email) {
      return { error: { message: 'No signed-in user with email found.' } };
    }

    try {
      const credential = EmailAuthProvider.credential(current.email, password);
      await linkWithCredential(current, credential);

      try {
        await updateDoc(doc(db, 'users_private', current.uid), {
          hasPassword: true,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users_private/${current.uid}`);
      }

      markSkippedPasswordSetup(current.uid, false);
      setHasPassword(true);
      setNeedsPasswordSetup(false);
      return { error: null };
    } catch (err: unknown) {
      const e = err as { message?: string; code?: string };
      if (e.code === 'auth/provider-already-linked') {
        try {
          await updateDoc(doc(db, 'users_private', current.uid), {
            hasPassword: true,
            updatedAt: serverTimestamp(),
          });
        } catch (fsErr) {
          console.warn('Could not update hasPassword flag:', fsErr);
        }
        setHasPassword(true);
        setNeedsPasswordSetup(false);
        return { error: null };
      }
      return { error: { message: e.message || 'Failed to create password', code: e.code } };
    }
  };

  const resetPassword = async (newPassword: string, currentPassword?: string) => {
    const current = auth.currentUser;
    if (!current || !current.email) {
      return { error: { message: 'No signed-in user with email found.' } };
    }

    try {
      const providerHasPw = detectPasswordProvider(current);
      if (providerHasPw) {
        if (currentPassword) {
          const cred = EmailAuthProvider.credential(current.email, currentPassword);
          await reauthenticateWithCredential(current, cred);
        }
        await updatePassword(current, newPassword);
      } else {
        const cred = EmailAuthProvider.credential(current.email, newPassword);
        await linkWithCredential(current, cred);
      }

      try {
        await updateDoc(doc(db, 'users_private', current.uid), {
          hasPassword: true,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        console.warn('Could not update hasPassword flag:', err);
      }

      markSkippedPasswordSetup(current.uid, false);
      setHasPassword(true);
      setNeedsPasswordSetup(false);
      return { error: null };
    } catch (err: unknown) {
      const e = err as { message?: string; code?: string };
      return { error: { message: e.message || 'Failed to reset password', code: e.code } };
    }
  };

  const skipPasswordSetup = () => {
    if (user) {
      markSkippedPasswordSetup(user.uid, true);
    }
    setNeedsPasswordSetup(false);
  };

  const sendResetEmail = async (email: string) => {
    try {
      await sendPasswordResetEmail(auth, email, {
        url: `${window.location.origin}/auth`,
      });
      return { error: null };
    } catch (err: unknown) {
      const e = err as { message?: string; code?: string };
      return { error: { message: e.message || 'Failed to send reset email', code: e.code } };
    }
  };

  const resendVerificationEmail = async () => {
    const current = auth.currentUser;
    if (!current) return { error: { message: 'Not signed in.' } };
    try {
      await sendEmailVerification(current, {
        url: `${window.location.origin}/auth`,
      });
      return { error: null };
    } catch (err: unknown) {
      const e = err as { message?: string; code?: string };
      return { error: { message: e.message || 'Failed to send verification email', code: e.code } };
    }
  };

  const refreshUser = async () => {
    if (auth.currentUser) {
      await auth.currentUser.reload();
      setUser(auth.currentUser);
    }
  };

  const signOut = async () => {
    if (user) {
      markSkippedPasswordSetup(user.uid, false);
    }
    setHasPassword(false);
    setNeedsPasswordSetup(false);
    await firebaseSignOut(auth);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isAdmin,
        hasPassword,
        needsPasswordSetup,
        popupFallbackUrl,
        signUp,
        signIn,
        signInWithGoogle,
        signInWithApple,
        createPassword,
        resetPassword,
        skipPasswordSetup,
        sendResetEmail,
        resendVerificationEmail,
        refreshUser,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
