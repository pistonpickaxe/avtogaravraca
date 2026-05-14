import { initializeApp } from "firebase/app";
import { collection, getDocs, getFirestore, limit, orderBy, query } from "firebase/firestore";
import fs from "node:fs";
import path from "node:path";

const rootDir = path.resolve(import.meta.dirname, "..");
const env = Object.fromEntries(
  fs
    .readFileSync(path.join(rootDir, ".env"), "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      const separator = line.indexOf("=");
      return [line.slice(0, separator), line.slice(separator + 1)];
    }),
);

const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
});

const db = getFirestore(app);

const [stations, companies, routes, trips] = await Promise.all([
  getDocs(collection(db, "stations")),
  getDocs(collection(db, "bus_companies")),
  getDocs(collection(db, "routes")),
  getDocs(query(collection(db, "trips"), orderBy("departureTime", "asc"), limit(3))),
]);

console.log(`stations: ${stations.size}`);
console.log(`bus_companies: ${companies.size}`);
console.log(`routes: ${routes.size}`);
console.log(`first trips: ${trips.docs.map((item) => item.id).join(", ")}`);

process.exit(0);
