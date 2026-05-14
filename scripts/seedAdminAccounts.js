import { initializeApp } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  getAuth,
  signInWithEmailAndPassword,
} from "firebase/auth";
import { doc, getFirestore, serverTimestamp, setDoc } from "firebase/firestore";
import fs from "node:fs";
import path from "node:path";

const rootDir = path.resolve(import.meta.dirname, "..");
const envPath = path.join(rootDir, ".env");

function readEnv(filePath) {
  return Object.fromEntries(
    fs
      .readFileSync(filePath, "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#"))
      .map((line) => {
        const separator = line.indexOf("=");
        return [line.slice(0, separator), line.slice(separator + 1)];
      }),
  );
}

function readAccounts() {
  const rawAccounts = process.env.ADMIN_BOOTSTRAP_ACCOUNTS;
  if (!rawAccounts) {
    throw new Error(
      "Missing ADMIN_BOOTSTRAP_ACCOUNTS. Expected JSON array of { email, password }.",
    );
  }

  const accounts = JSON.parse(rawAccounts);
  if (!Array.isArray(accounts) || accounts.length === 0) {
    throw new Error("ADMIN_BOOTSTRAP_ACCOUNTS must be a non-empty JSON array.");
  }

  return accounts.map((account) => {
    if (!account.email || !account.password) {
      throw new Error("Each admin account needs email and password.");
    }
    return account;
  });
}

const env = readEnv(envPath);
const accounts = readAccounts();

const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
});

const auth = getAuth(app);
const db = getFirestore(app);

for (const account of accounts) {
  let credential;

  try {
    credential = await createUserWithEmailAndPassword(auth, account.email, account.password);
    console.log(`Created auth user ${account.email}.`);
  } catch (error) {
    if (error.code !== "auth/email-already-in-use") {
      throw error;
    }

    credential = await signInWithEmailAndPassword(auth, account.email, account.password);
    console.log(`Auth user ${account.email} already exists; signed in.`);
  }

  await setDoc(
    doc(db, "users", credential.user.uid),
    {
      email: account.email,
      role: "admin",
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );

  console.log(`Seeded admin role for ${account.email}.`);
}

process.exit(0);
