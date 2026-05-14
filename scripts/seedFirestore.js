import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import {
  Timestamp,
  collection,
  doc,
  getDocs,
  getFirestore,
  serverTimestamp,
  writeBatch,
} from "firebase/firestore";
import fs from "node:fs";
import path from "node:path";
import { normalizeScheduleEntry, scheduleRows } from "../src/scheduleData.js";

const rootDir = path.resolve(import.meta.dirname, "..");
const envPath = path.join(rootDir, ".env");

function readEnv(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing .env file at ${filePath}`);
  }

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

const env = readEnv(envPath);

const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
  measurementId: env.VITE_FIREBASE_MEASUREMENT_ID,
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

if (env.SEED_ADMIN_EMAIL && env.SEED_ADMIN_PASSWORD) {
  console.log(`Signing in as ${env.SEED_ADMIN_EMAIL}...`);
  await signInWithEmailAndPassword(auth, env.SEED_ADMIN_EMAIL, env.SEED_ADMIN_PASSWORD);
  console.log("Signed in.");
} else {
  console.warn(
    "No SEED_ADMIN_EMAIL/SEED_ADMIN_PASSWORD found in .env. Firestore writes require an admin user.",
  );
}

const slugify = (value) =>
  value
    .toLocaleLowerCase("bg-BG")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");

const dateAt = (time) => {
  const [hour, minute = "0"] = time.split(":");
  const date = new Date();
  date.setHours(Number(hour), Number(minute), 0, 0);
  return Timestamp.fromDate(date);
};

const stations = [
  {
    id: "vratsa-central",
    name: "Автогара Враца",
    city: "Враца",
    address: "гр. Враца, бул. „Васил Кънчов“ № 78",
    type: "main",
  },
  ...scheduleRows.map((row) => ({
    id: `${slugify(row.destination)}-station`,
    name: row.destination,
    city: row.destination.replace(/^№\d+\s+/, ""),
    type: "regional",
  })),
];

const companies = [
  {
    id: "regional-lines",
    name: "Регионален превозвач",
    website: "",
  },
  {
    id: "vratsa-lines",
    name: "Враца Транс",
    website: "",
  },
  {
    id: "local-lines",
    name: "Местен превозвач",
    website: "",
  },
];

const routes = scheduleRows.flatMap((row) => {
  const stationId = `${slugify(row.destination)}-station`;
  return [
    {
      id: `vratsa-${slugify(row.destination)}`,
      from: { stationId: "vratsa-central", name: "Враца" },
      to: { stationId, name: row.destination },
      distanceKm: 0,
    },
    {
      id: `${slugify(row.destination)}-vratsa`,
      from: { stationId, name: row.destination },
      to: { stationId: "vratsa-central", name: "Враца" },
      distanceKm: 0,
    },
  ];
});

const trips = scheduleRows.flatMap((row) => {
  const destinationSlug = slugify(row.destination);
  const departing = row.departures.map((entry, index) => {
    const { time, note } = normalizeScheduleEntry(entry);
    return {
      id: `trip-departure-${destinationSlug}-${time.replace(":", "")}-${index}`,
      routeId: `vratsa-${destinationSlug}`,
      companyId: "regional-lines",
      departureTime: dateAt(time),
      arrivalTime: dateAt(time),
      price: 0,
      availableSeats: 40,
      platform: "1",
      status: "on-time",
      note,
      direction: "departure",
    };
  });

  const arriving = row.arrivals.map((entry, index) => {
    const { time, note } = normalizeScheduleEntry(entry);
    return {
      id: `trip-arrival-${destinationSlug}-${time.replace(":", "")}-${index}`,
      routeId: `${destinationSlug}-vratsa`,
      companyId: "regional-lines",
      departureTime: dateAt(time),
      arrivalTime: dateAt(time),
      price: 0,
      availableSeats: 40,
      platform: "1",
      status: "on-time",
      note,
      direction: "arrival",
    };
  });

  return [...departing, ...arriving];
});

const byId = (items) => Object.fromEntries(items.map((item) => [item.id, item]));
const routeById = byId(routes);
const companyById = byId(companies);

let batch = writeBatch(db);
let pendingWrites = 0;
let committedWrites = 0;

async function flushBatch() {
  if (!pendingWrites) return;
  await batch.commit();
  committedWrites += pendingWrites;
  batch = writeBatch(db);
  pendingWrites = 0;
}

async function queueWrite(writeOperation) {
  writeOperation(batch);
  pendingWrites += 1;
  if (pendingWrites >= 450) {
    await flushBatch();
  }
}

for (const collectionName of ["trips", "routes", "stations", "bus_companies"]) {
  console.log(`Reading existing ${collectionName}...`);
  const snapshot = await getDocs(collection(db, collectionName));
  for (const item of snapshot.docs) {
    await queueWrite((activeBatch) => activeBatch.delete(item.ref));
  }
}

for (const item of stations) {
  await queueWrite((activeBatch) => activeBatch.set(doc(db, "stations", item.id), {
    ...item,
    updatedAt: serverTimestamp(),
  }));
}

for (const item of companies) {
  await queueWrite((activeBatch) => activeBatch.set(doc(db, "bus_companies", item.id), {
    ...item,
    updatedAt: serverTimestamp(),
  }));
}

for (const item of routes) {
  await queueWrite((activeBatch) => activeBatch.set(doc(db, "routes", item.id), {
    ...item,
    updatedAt: serverTimestamp(),
  }));
}

for (const trip of trips) {
  const route = routeById[trip.routeId];
  const company = companyById[trip.companyId];

  await queueWrite((activeBatch) => activeBatch.set(doc(collection(db, "trips"), trip.id), {
    routeId: trip.routeId,
    fromName: route.from.name,
    toName: route.to.name,
    from: route.from,
    to: route.to,
    company: {
      id: company.id,
      name: company.name,
    },
    companyName: company.name,
    departureTime: trip.departureTime,
    arrivalTime: trip.arrivalTime,
    price: trip.price,
    availableSeats: trip.availableSeats,
    platform: trip.platform,
    status: trip.status,
    note: trip.note,
    direction: trip.direction,
    updatedAt: serverTimestamp(),
  }));
}

console.log(`Writing ${trips.length} trips...`);
await flushBatch();

console.log(
  `Replaced Firestore schedule with ${stations.length} stations, ${companies.length} companies, ${routes.length} routes and ${trips.length} trips in ${firebaseConfig.projectId}. Committed ${committedWrites} writes.`,
);

process.exit(0);
