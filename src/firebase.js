import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { getAnalytics, isSupported } from 'firebase/analytics';

const readEnvValue = (value) => (typeof value === 'string' ? value.trim() : '');

const firebaseConfig = {
  apiKey: readEnvValue(process.env.REACT_APP_FIREBASE_API_KEY),
  authDomain: readEnvValue(process.env.REACT_APP_FIREBASE_AUTH_DOMAIN),
  projectId: readEnvValue(process.env.REACT_APP_FIREBASE_PROJECT_ID),
  storageBucket: readEnvValue(process.env.REACT_APP_FIREBASE_STORAGE_BUCKET),
  messagingSenderId: readEnvValue(process.env.REACT_APP_FIREBASE_MESSAGING_SENDER_ID),
  appId: readEnvValue(process.env.REACT_APP_FIREBASE_APP_ID),
  measurementId: readEnvValue(process.env.REACT_APP_FIREBASE_MEASUREMENT_ID),
};

const isPlaceholderValue = (value) =>
  !value ||
  typeof value !== 'string' ||
  value.trim() === '' ||
  value.startsWith('your_');

export const isFirebaseConfigured =
  !isPlaceholderValue(firebaseConfig.apiKey) &&
  !isPlaceholderValue(firebaseConfig.authDomain) &&
  !isPlaceholderValue(firebaseConfig.projectId) &&
  !isPlaceholderValue(firebaseConfig.appId);

const canInitialize = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);

function initFirebaseApp() {
  if (!canInitialize) return null;
  return getApps().length ? getApp() : initializeApp(firebaseConfig);
}

const app = initFirebaseApp();

export const auth = app ? getAuth(app) : null;
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
export const db = app ? getFirestore(app) : null;
export const storage = app ? getStorage(app) : null;

let analyticsInstance = null;
export const getFirebaseAnalytics = () => analyticsInstance;

if (app && typeof window !== 'undefined') {
  isSupported()
    .then((supported) => {
      if (supported) {
        analyticsInstance = getAnalytics(app);
      }
    })
    .catch(() => {
      // Ignore unsupported analytics environments
    });
}

export default app;