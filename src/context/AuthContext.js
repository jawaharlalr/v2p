import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { auth, googleProvider, isFirebaseConfigured } from '../firebase';

const AuthContext = createContext(null);

function ensureAuthConfigured() {
  if (!auth || !isFirebaseConfigured) {
    const message =
      process.env.NODE_ENV === 'production'
        ? 'Firebase environment variables (REACT_APP_FIREBASE_*) are missing in this deployed build. Add them in Vercel Project Settings → Environment Variables and redeploy.'
        : 'Firebase credentials are not configured yet. Add your REACT_APP_FIREBASE_* values in .env and restart the dev server.';
    const err = new Error(message);
    err.code = 'vision2print/firebase-not-configured';
    throw err;
  }
}

export function formatAuthError(error) {
  const code = error?.code || '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Please check your credentials and try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password should be at least 6 characters long.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completing.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Please allow popups and retry.';
    case 'auth/network-request-failed':
      return 'Network error occurred. Check your connection and try again.';
    case 'auth/api-key-not-valid.-please-pass-a-valid-api-key.':
    case 'auth/invalid-api-key':
      return 'Firebase API key is invalid. Please update your .env file with valid Firebase credentials.';
    default:
      return error?.message || 'Authentication failed. Please try again.';
  }
}

function mapFirebaseUser(firebaseUser) {
  if (!firebaseUser) return null;
  return {
    uid: firebaseUser.uid,
    email: firebaseUser.email || '',
    displayName: firebaseUser.displayName || '',
    photoURL: firebaseUser.photoURL || '',
  };
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(Boolean(auth && isFirebaseConfigured));

  useEffect(() => {
    if (!auth || !isFirebaseConfigured) {
      setLoading(false);
      return undefined;
    }

    const unsubscribe = onAuthStateChanged(
      auth,
      (firebaseUser) => {
        setUser(mapFirebaseUser(firebaseUser));
        setLoading(false);
      },
      () => {
        setUser(null);
        setLoading(false);
      }
    );

    return unsubscribe;
  }, []);

  const loginWithEmail = useCallback(async (email, password) => {
    ensureAuthConfigured();
    const credential = await signInWithEmailAndPassword(auth, email, password);
    return credential.user;
  }, []);

  const registerWithEmail = useCallback(async (email, password, fullName) => {
    ensureAuthConfigured();
    const credential = await createUserWithEmailAndPassword(auth, email, password);
    const trimmedName = fullName?.trim();
    if (trimmedName) {
      await updateProfile(credential.user, { displayName: trimmedName });
      setUser({
        ...mapFirebaseUser(credential.user),
        displayName: trimmedName,
      });
    }
    return credential.user;
  }, []);

  const loginWithGoogle = useCallback(async () => {
    ensureAuthConfigured();
    const credential = await signInWithPopup(auth, googleProvider);
    return credential.user;
  }, []);

  const logout = useCallback(async () => {
    if (!auth) return;
    await signOut(auth);
  }, []);

  const value = useMemo(
    () => ({
      user,
      loading,
      isFirebaseConfigured,
      loginWithEmail,
      registerWithEmail,
      loginWithGoogle,
      logout,
    }),
    [user, loading, loginWithEmail, registerWithEmail, loginWithGoogle, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
