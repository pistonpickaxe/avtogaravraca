import { useEffect, useMemo, useRef, useState } from "react";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
} from "firebase/firestore";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";
import {
  Bus,
  CalendarClock,
  Clock3,
  LogOut,
  Mail,
  MapPin,
  Menu,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { auth, db, firebaseEnabled, mapsUrl } from "./firebase";
import { formatCourseCount, languages, text, translateNote, translatePlace } from "./i18n.js";
import { seedTrips } from "./mockData";
import { scheduleRows } from "./scheduleData.js";

const LS_TRIPS = "avtogara_demo_trips_v2";
const LS_USER = "avtogara_demo_user";
const LS_LANG = "avtogara_language";

const blankTrip = {
  fromName: "Враца",
  toName: "",
  departureTime: "",
  status: "on-time",
  note: "",
  direction: "departure",
};

function asDate(value) {
  if (!value) return null;
  if (typeof value.toDate === "function") return value.toDate();
  return new Date(value);
}

function toDateInput(value) {
  const date = asDate(value);
  if (!date || Number.isNaN(date.getTime())) return "";
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function formatTime(value, lang = "bg") {
  const date = asDate(value);
  if (!date || Number.isNaN(date.getTime())) return "--:--";
  return new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "bg-BG", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function formatDate(value, lang = "bg") {
  const date = asDate(value);
  if (!date || Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "bg-BG", {
    weekday: "short",
    day: "2-digit",
    month: "short",
  }).format(date);
}

function dateKey(value = new Date()) {
  const date = asDate(value);
  if (!date || Number.isNaN(date.getTime())) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function dateFromKey(value) {
  if (!value) return null;
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day);
}

function isPastDateKey(value, today = dateKey()) {
  return Boolean(value && value < today);
}

function occurrenceOnDate(value, selectedDate) {
  const date = asDate(value);
  if (!date || Number.isNaN(date.getTime())) return null;

  const occurrence = dateFromKey(selectedDate);
  if (!occurrence) return null;
  occurrence.setHours(date.getHours(), date.getMinutes(), 0, 0);
  return occurrence;
}

function normalizeTrip(id, data) {
  return {
    id,
    fromName: data.fromName || data.from?.name || "Враца",
    toName: data.toName || data.to?.name || "",
    companyName: data.companyName || data.company?.name || "",
    departureTime: asDate(data.departureTime)?.toISOString() || data.departureTime,
    arrivalTime: asDate(data.arrivalTime)?.toISOString() || data.arrivalTime,
    price: Number(data.price || 0),
    availableSeats: Number(data.availableSeats || 0),
    platform: data.platform || "1",
    status: data.status || "on-time",
    note: data.note || "",
    direction: data.direction || (data.toName === "Враца" || data.to?.name === "Враца" ? "arrival" : "departure"),
  };
}

function readDemoTrips() {
  const saved = localStorage.getItem(LS_TRIPS);
  if (!saved) return seedTrips;
  try {
    return JSON.parse(saved);
  } catch {
    return seedTrips;
  }
}

function saveDemoTrips(trips) {
  localStorage.setItem(LS_TRIPS, JSON.stringify(trips));
}

function isVratsa(name) {
  return name?.toLocaleLowerCase("bg-BG") === "враца";
}

function groupTripsByDestination(trips, lang) {
  const groups = new Map();
  const order = scheduleRows.map((row) => row.destination);

  for (const destination of order) {
    groups.set(destination, { destination, departures: [], arrivals: [] });
  }

  for (const trip of trips) {
    const destination = isVratsa(trip.fromName) ? trip.toName : trip.fromName;
    if (!destination || isVratsa(destination)) continue;

    if (!groups.has(destination)) {
      groups.set(destination, { destination, departures: [], arrivals: [] });
    }

    const entry = {
      id: trip.id,
      time: formatTime(trip.departureTime, lang),
      note: translateNote(trip.note || "", lang),
    };
    const direction = trip.direction || (isVratsa(trip.toName) ? "arrival" : "departure");
    groups.get(destination)[direction === "arrival" ? "arrivals" : "departures"].push(entry);
  }

  return [...groups.values()]
    .filter((group) => group.departures.length || group.arrivals.length)
    .map((group) => ({
      ...group,
      departures: group.departures.sort((a, b) => a.time.localeCompare(b.time)),
      arrivals: group.arrivals.sort((a, b) => a.time.localeCompare(b.time)),
    }));
}

function hasAdminAccessLink() {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  return window.location.pathname === "/admin" || params.get("admin") === "1" || window.location.hash === "#admin";
}

function App() {
  const [trips, setTrips] = useState([]);
  const [user, setUser] = useState(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [lang, setLang] = useState(() => localStorage.getItem(LS_LANG) || "bg");
  const [filters, setFilters] = useState(() => ({ from: "", to: "", date: dateKey() }));
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [adminAccessRequested] = useState(() => hasAdminAccessLink());

  useEffect(() => {
    localStorage.setItem(LS_LANG, lang);
    document.documentElement.lang = lang;
    document.title = text(lang, "stationName");
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute("content", text(lang, "heroText"));
  }, [lang]);

  useEffect(() => {
    if (!firebaseEnabled) {
      setTrips(readDemoTrips());
      const savedUser = localStorage.getItem(LS_USER);
      if (savedUser) setUser(JSON.parse(savedUser));
      setLoading(false);
      return;
    }

    const unsubscribeAuth = onAuthStateChanged(auth, async (currentUser) => {
      if (!currentUser) {
        setUser(null);
        return;
      }

      const userRef = doc(db, "users", currentUser.uid);
      const snap = await getDoc(userRef);
      const role = snap.exists() ? snap.data().role : "user";
      if (role !== "admin") {
        await signOut(auth);
        setUser(null);
        return;
      }
      setUser({
        uid: currentUser.uid,
        email: currentUser.email,
        role,
      });
    });

    const tripsQuery = query(collection(db, "trips"), orderBy("departureTime", "asc"));
    const unsubscribeTrips = onSnapshot(tripsQuery, (snapshot) => {
      setTrips(snapshot.docs.map((item) => normalizeTrip(item.id, item.data())));
      setLoading(false);
    });

    return () => {
      unsubscribeAuth();
      unsubscribeTrips();
    };
  }, []);

  const destinations = useMemo(
    () =>
      [
        ...new Set(
          trips
            .flatMap((trip) => [trip.fromName, trip.toName])
            .filter((name) => name && name !== "Враца"),
        ),
      ].sort(),
    [trips],
  );

  const filteredTrips = useMemo(() => {
    const today = dateKey();
    const selectedDate = isPastDateKey(filters.date, today) ? today : filters.date;

    return trips
      .filter((trip) => {
        const dateMatch = !selectedDate || !isPastDateKey(selectedDate, today);
        const fromName = translatePlace(trip.fromName, lang).toLowerCase();
        const toName = translatePlace(trip.toName, lang).toLowerCase();
        const fromFilter = filters.from.toLowerCase();
        const toFilter = filters.to.toLowerCase();
        const destinationMatch =
          !filters.to ||
          trip.fromName.toLowerCase().includes(toFilter) ||
          trip.toName.toLowerCase().includes(toFilter) ||
          fromName.includes(toFilter) ||
          toName.includes(toFilter);
        return (
          (trip.fromName.toLowerCase().includes(fromFilter) || fromName.includes(fromFilter)) &&
          destinationMatch &&
          dateMatch
        );
      })
      .sort((a, b) => asDate(a.departureTime) - asDate(b.departureTime));
  }, [filters, lang, trips]);

  const scheduleGroups = useMemo(() => groupTripsByDestination(filteredTrips, lang), [filteredTrips, lang]);
  const minScheduleDate = dateKey();
  const nextTrip = useMemo(() => {
    const now = new Date();
    const selectedDate = isPastDateKey(filters.date) ? dateKey(now) : filters.date || dateKey(now);
    const candidates = filters.from ? filteredTrips : filteredTrips.filter((trip) => isVratsa(trip.fromName));
    return [...candidates]
      .map((trip) => ({ ...trip, nextDeparture: occurrenceOnDate(trip.departureTime, selectedDate) }))
      .filter((trip) => trip.nextDeparture && trip.nextDeparture >= now)
      .sort((a, b) => a.nextDeparture - b.nextDeparture)[0];
  }, [filteredTrips, filters.date, filters.from]);
  const isAdmin = user?.role === "admin";

  useEffect(() => {
    if (!adminAccessRequested) return;
    if (isAdmin) {
      setAuthOpen(false);
      setAdminOpen(true);
    } else {
      setAuthOpen(true);
    }
  }, [adminAccessRequested, isAdmin]);

  async function handleLogout() {
    if (firebaseEnabled) {
      await signOut(auth);
    } else {
      localStorage.removeItem(LS_USER);
    }
    setUser(null);
    setAdminOpen(false);
    setMessage(text(lang, "loggedOut"));
  }

  function handleNavigate(sectionId) {
    setMenuOpen(false);
    const target = document.getElementById(sectionId);
    if (!target) return;
    const headerOffset = 92;
    const top = target.getBoundingClientRect().top + window.scrollY - headerOffset;
    window.scrollTo({ top: Math.max(top, 0), behavior: "smooth" });
    window.history.replaceState(null, "", `#${sectionId}`);
  }

  async function handleSaveTrip(trip, editId) {
    const departureTime = new Date(trip.departureTime);
    const payload = {
      ...trip,
      fromName: "Враца",
      toName: trip.toName.trim(),
      companyName: trip.companyName || "Регионален превозвач",
      departureTime,
      arrivalTime: departureTime,
      price: Number(trip.price || 0),
      availableSeats: Number(trip.availableSeats || 40),
      platform: trip.platform || "1",
      status: "on-time",
      direction: "departure",
      updatedAt: new Date(),
    };

    if (firebaseEnabled) {
      if (editId) {
        await updateDoc(doc(db, "trips", editId), payload);
      } else {
        await addDoc(collection(db, "trips"), {
          ...payload,
          createdAt: new Date(),
        });
      }
    } else {
      const demoPayload = {
        ...payload,
        departureTime: payload.departureTime.toISOString(),
        arrivalTime: payload.arrivalTime.toISOString(),
      };
      const updated = editId
        ? trips.map((item) => (item.id === editId ? { ...demoPayload, id: editId } : item))
        : [{ ...demoPayload, id: crypto.randomUUID() }, ...trips];
      setTrips(updated);
      saveDemoTrips(updated);
    }

    setMessage(editId ? text(lang, "tripUpdated") : text(lang, "tripAdded"));
  }

  async function handleDeleteTrip(id) {
    if (firebaseEnabled) {
      await deleteDoc(doc(db, "trips", id));
    } else {
      const updated = trips.filter((trip) => trip.id !== id);
      setTrips(updated);
      saveDemoTrips(updated);
    }
    setMessage(text(lang, "tripDeleted"));
  }

  return (
    <div className="min-h-screen bg-ticket text-slate-900">
      <Header
        user={user}
        isAdmin={isAdmin}
        menuOpen={menuOpen}
        onToggleMenu={() => setMenuOpen((value) => !value)}
        onNavigate={handleNavigate}
        onOpenAdmin={() => setAdminOpen(true)}
        onLogout={handleLogout}
        lang={lang}
        onLangChange={setLang}
      />

      <main>
        <Hero
          filters={filters}
          setFilters={setFilters}
          destinations={destinations}
          nextTrip={nextTrip}
          totalTrips={filteredTrips.length}
          minDate={minScheduleDate}
          lang={lang}
        />

        <section id="schedule" className="mx-auto grid scroll-mt-24 max-w-7xl gap-6 px-4 py-10 sm:px-6 lg:grid-cols-[1fr_360px] lg:px-8">
          <div className="space-y-5">
            <SectionTitle
              eyebrow={text(lang, "scheduleEyebrow")}
              title={text(lang, "scheduleTitle")}
              text={text(lang, "scheduleText")}
            />
            {loading ? (
              <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
                {text(lang, "loadingSchedule")}
              </div>
            ) : (
              <ScheduleBoard groups={scheduleGroups} lang={lang} />
            )}
          </div>

          <AsideInfo lang={lang} />
        </section>

        <MarketingSection lang={lang} />
      </main>

      {message && <Toast message={message} onClose={() => setMessage("")} lang={lang} />}

      {authOpen && (
        <AuthModal
          onClose={() => setAuthOpen(false)}
          onUser={(nextUser) => {
            setUser(nextUser);
            setAuthOpen(false);
            setAdminOpen(true);
            setMessage(`${text(lang, "welcome")}, ${nextUser.email}.`);
          }}
          lang={lang}
        />
      )}

      {adminOpen && isAdmin && (
        <AdminPanel
          trips={trips}
          destinations={destinations}
          onClose={() => setAdminOpen(false)}
          onSave={handleSaveTrip}
          onDelete={handleDeleteTrip}
          lang={lang}
        />
      )}
    </div>
  );
}

function Header({ user, isAdmin, menuOpen, onToggleMenu, onNavigate, onOpenAdmin, onLogout, lang, onLangChange }) {
  const t = (key) => text(lang, key);
  const actions =
    user || isAdmin ? (
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        {isAdmin && (
          <button className="btn btn-secondary" onClick={onOpenAdmin}>
            <ShieldCheck size={18} />
            {t("admin")}
          </button>
        )}
        <button className="btn btn-ghost" onClick={onLogout}>
          <LogOut size={18} />
          {t("logout")}
        </button>
      </div>
    ) : null;

  const languageSwitch = (
    <div className="inline-flex rounded-lg bg-slate-100 p-1 text-xs font-black text-slate-600">
      {Object.entries(languages).map(([code, label]) => (
        <button
          key={code}
          className={`rounded-md px-3 py-2 transition ${lang === code ? "bg-white text-asphalt shadow-sm" : "hover:text-asphalt"}`}
          type="button"
          onClick={() => onLangChange(code)}
        >
          {label}
        </button>
      ))}
    </div>
  );

  return (
    <header className="sticky top-0 z-40 border-b border-white/70 bg-white/88 backdrop-blur-xl">
      <div className="mx-auto grid max-w-7xl grid-cols-[1fr_auto] items-center gap-4 px-4 py-3 sm:px-6 md:grid-cols-[1fr_auto_1fr] lg:px-8">
        <a className="flex items-center gap-3" href="#top">
          <span className="grid size-11 place-items-center rounded-lg bg-asphalt text-white">
            <Bus size={24} />
          </span>
          <span>
            <span className="block text-base font-black leading-tight">{t("stationName")}</span>
            <span className="block text-xs font-semibold uppercase tracking-wide text-terminal">
              {t("onlineSchedule")}
            </span>
          </span>
        </a>

        <nav className="hidden items-center justify-center gap-6 text-sm font-bold text-slate-700 md:flex">
          <a href="#schedule" onClick={(event) => {
            event.preventDefault();
            onNavigate("schedule");
          }}>
            {t("schedule")}
          </a>
          <a href="#info" onClick={(event) => {
            event.preventDefault();
            onNavigate("info");
          }}>
            {t("information")}
          </a>
        </nav>

        <div className="hidden justify-self-end gap-3 sm:flex sm:items-center">
          {languageSwitch}
          {actions}
        </div>
        <button className="icon-btn justify-self-end sm:hidden" onClick={onToggleMenu} aria-label={t("menu")}>
          {menuOpen ? <X size={22} /> : <Menu size={22} />}
        </button>
      </div>

      {menuOpen && (
        <div className="border-t border-slate-200 bg-white px-4 py-4 sm:hidden">
          <div className="mb-4 grid gap-3 text-sm font-bold text-slate-700">
            <a href="#schedule" onClick={(event) => {
              event.preventDefault();
              onNavigate("schedule");
            }}>
              {t("schedule")}
            </a>
            <a href="#info" onClick={(event) => {
              event.preventDefault();
              onNavigate("info");
            }}>
              {t("information")}
            </a>
          </div>
          <div className="mb-4">{languageSwitch}</div>
          {actions}
        </div>
      )}
    </header>
  );
}

function Hero({ filters, setFilters, destinations, nextTrip, totalTrips, minDate, lang }) {
  const t = (key) => text(lang, key);

  function updateDate(value) {
    setFilters({ ...filters, date: isPastDateKey(value, minDate) ? minDate : value });
  }

  return (
    <section id="top" className="relative min-h-[640px] overflow-hidden bg-asphalt text-white">
      <img
        className="absolute inset-0 size-full object-cover object-center"
        src="/hero-station.jpg"
        alt={t("heroAlt")}
      />
      <div className="absolute inset-0 bg-slate-950/42" />
      <div className="absolute inset-0 bg-gradient-to-r from-slate-950/94 via-slate-950/72 to-slate-950/36" />
      <div className="relative mx-auto flex min-h-[640px] max-w-7xl flex-col justify-center px-4 py-16 sm:px-6 lg:px-8">
        <div className="max-w-3xl drop-shadow-[0_2px_12px_rgba(0,0,0,0.45)]">
          <p className="mb-4 inline-flex items-center gap-2 rounded-full bg-white/18 px-4 py-2 text-sm font-bold text-white ring-1 ring-white/25 backdrop-blur">
            <MapPin size={17} />
            {t("stationName")}, {t("stationCity")}
          </p>
          <h1 className="max-w-2xl text-4xl font-black leading-tight sm:text-6xl">
            {t("heroTitle")}
          </h1>
          <p className="mt-5 max-w-2xl text-lg font-medium leading-8 text-slate-100">
            {t("heroText")}
          </p>
        </div>

        <div className="mt-9 max-w-5xl rounded-lg bg-white p-3 text-slate-900 shadow-soft ring-1 ring-white/70">
          <div className="grid gap-3 md:grid-cols-[1fr_1fr_180px_auto]">
            <label className="field">
              <span>{t("from")}</span>
              <input
                value={filters.from}
                onChange={(event) => setFilters({ ...filters, from: event.target.value })}
                placeholder={t("fromPlaceholder")}
              />
            </label>
            <label className="field">
              <span>{t("to")}</span>
              <select
                value={filters.to}
                onChange={(event) => setFilters({ ...filters, to: event.target.value })}
              >
                <option value="">{t("allDestinations")}</option>
                {destinations.map((destination) => (
                  <option key={destination} value={destination}>
                    {translatePlace(destination, lang)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>{t("date")}</span>
              <input
                type="date"
                min={minDate}
                value={filters.date}
                onChange={(event) => updateDate(event.target.value)}
              />
            </label>
            <button className="btn btn-primary h-[58px] self-end">
              <Search size={18} />
              {t("search")}
            </button>
          </div>
        </div>

        <div className="mt-5 grid gap-3 text-slate-900 sm:grid-cols-2">
          <Metric icon={<CalendarClock />} label={t("trips")} value={String(totalTrips)} />
          <Metric
            icon={<Clock3 />}
            label={t("nextBus")}
            value={
              nextTrip
                ? `${formatTime(nextTrip.nextDeparture, lang)} ${t("toDestination")} ${translatePlace(nextTrip.toName, lang)}`
                : t("noBus")
            }
          />
        </div>
      </div>
    </section>
  );
}

function Metric({ icon, label, value }) {
  return (
    <div className="rounded-lg bg-white p-4 shadow-soft ring-1 ring-slate-200/80">
      <div className="mb-2 flex items-center gap-2 text-sm font-bold text-terminal">
        {icon}
        {label}
      </div>
      <div className="text-xl font-black text-asphalt">{value}</div>
    </div>
  );
}

function SectionTitle({ eyebrow, title, text }) {
  return (
    <div>
      <p className="text-sm font-black uppercase tracking-wide text-terminal">{eyebrow}</p>
      <h2 className="mt-2 text-3xl font-black text-asphalt">{title}</h2>
      <p className="mt-3 max-w-3xl leading-7 text-slate-600">{text}</p>
    </div>
  );
}

function ScheduleBoard({ groups, lang }) {
  const t = (key) => text(lang, key);

  if (!groups.length) {
    return (
      <div className="rounded-lg border border-dashed border-slate-300 bg-white p-8 text-center">
        <p className="text-lg font-black text-asphalt">{t("noTripsTitle")}</p>
        <p className="mt-2 text-slate-600">{t("noTripsText")}</p>
      </div>
    );
  }

  const hasArrivals = groups.some((group) => group.arrivals.length);

  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
      <div
        className={`hidden bg-asphalt px-5 py-3 text-xs font-black uppercase tracking-wide text-white md:grid ${
          hasArrivals ? "grid-cols-[210px_1fr_1fr]" : "grid-cols-[210px_1fr]"
        }`}
      >
        <div>{t("direction")}</div>
        <div>{t("departures")}</div>
        {hasArrivals && <div>{t("arrivals")}</div>}
      </div>
      <div className="divide-y divide-slate-100">
        {groups.map((group) => (
          <section
            key={group.destination}
            className={`grid gap-4 p-4 md:gap-5 md:p-5 ${
              hasArrivals ? "md:grid-cols-[210px_1fr_1fr]" : "md:grid-cols-[210px_1fr]"
            }`}
          >
            <div>
              <p className="text-xs font-black uppercase tracking-wide text-slate-500 md:hidden">{t("direction")}</p>
              <h3 className="mt-1 text-xl font-black text-asphalt md:mt-0">{translatePlace(group.destination, lang)}</h3>
            </div>
            <TimeList label={t("departures")} times={group.departures} />
            {hasArrivals && <TimeList label={t("arrivals")} times={group.arrivals} />}
          </section>
        ))}
      </div>
    </div>
  );
}

function TimeList({ label, times }) {
  return (
    <div>
      <p className="mb-2 text-xs font-black uppercase tracking-wide text-slate-500 md:hidden">{label}</p>
      {times.length ? (
        <div className="flex flex-wrap gap-2">
          {times.map((item) => (
            <span key={`${item.id}-${item.time}`} className="time-chip">
              <span>{item.time}</span>
              {item.note && <small>{item.note}</small>}
            </span>
          ))}
        </div>
      ) : (
        <span className="text-sm font-bold text-slate-400">-</span>
      )}
    </div>
  );
}

function AsideInfo({ lang }) {
  const t = (key) => text(lang, key);

  return (
    <aside className="space-y-5">
      <div className="rounded-lg bg-asphalt p-6 text-white shadow-soft">
        <MapPin className="mb-4 text-signal" size={30} />
        <h3 className="text-2xl font-black">{t("stationName")}</h3>
        <p className="mt-2 text-slate-200">{t("stationAddress")}</p>
        <a className="btn mt-5 w-full bg-white text-asphalt hover:bg-slate-100" href={mapsUrl} target="_blank" rel="noreferrer">
          <MapPin size={18} />
          {t("openMap")}
        </a>
      </div>
      <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        <h3 className="text-xl font-black text-asphalt">{t("contactsTitle")}</h3>
        <div className="mt-4 grid gap-4 text-sm font-semibold text-slate-700">
          <a className="flex items-start gap-3 hover:text-terminal" href="mailto:avtogara_vraca.bg@abv.bg">
            <Mail className="mt-0.5 shrink-0 text-terminal" size={18} />
            <span>
              <span className="block text-xs font-black uppercase tracking-wide text-slate-500">{t("email")}</span>
              avtogara_vraca.bg@abv.bg
            </span>
          </a>
          <div className="flex items-start gap-3">
            <Phone className="mt-0.5 shrink-0 text-terminal" size={18} />
            <span>
              <span className="block text-xs font-black uppercase tracking-wide text-slate-500">
                {t("trafficManager")}
              </span>
              <a className="hover:text-terminal" href="tel:+359879313824">0879 313 824</a>
              <span className="px-2 text-slate-300">/</span>
              <a className="hover:text-terminal" href="tel:+35992622558">092 622 558</a>
            </span>
          </div>
          <div className="flex items-start gap-3">
            <Phone className="mt-0.5 shrink-0 text-terminal" size={18} />
            <span>
              <span className="block text-xs font-black uppercase tracking-wide text-slate-500">
                {t("stationManager")}
              </span>
              <a className="hover:text-terminal" href="tel:+359887707721">0887 707 721</a>
            </span>
          </div>
        </div>
      </div>
    </aside>
  );
}

function MarketingSection({ lang }) {
  return (
    <section id="info" className="scroll-mt-24 border-t border-slate-200 bg-white py-12">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionTitle
          eyebrow={text(lang, "projectEyebrow")}
          title={text(lang, "projectTitle")}
          text={text(lang, "projectText")}
        />
      </div>
    </section>
  );
}

function AuthModal({ onClose, onUser, lang }) {
  const t = (key) => text(lang, key);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);


  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");

    try {
      if (firebaseEnabled) {
        const credential = await signInWithEmailAndPassword(auth, email, password);
        const userRef = doc(db, "users", credential.user.uid);
        const snap = await getDoc(userRef);
        const role = snap.exists() ? snap.data().role : "user";
        if (role !== "admin") {
          await signOut(auth);
          throw new Error(t("noAdminAccess"));
        }
        onUser({
          uid: credential.user.uid,
          email,
          role,
        });
        return;
      }

      if (email.toLowerCase() !== "admin@demo.bg" || password !== "admin123") {
        throw new Error(t("invalidAdmin"));
      }
      const demoUser = { uid: "demo-admin", email, role: "admin" };
      localStorage.setItem(LS_USER, JSON.stringify(demoUser));
      onUser(demoUser);
    } catch (err) {
      setError(err.message || t("loginProblem"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={t("adminLogin")} onClose={onClose} lang={lang}>
      <form className="grid gap-4" onSubmit={submit}>
        <label className="field">
          <span>Email</span>
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </label>
        <label className="field">
          <span>{t("password")}</span>
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            minLength={6}
            required
          />
        </label>
        {error && <p className="rounded-lg bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
        <button className="btn btn-primary h-12" disabled={busy}>
          <UserRound size={18} />
          {busy ? t("wait") : t("login")}
        </button>
      </form>
    </Modal>
  );
}

function AdminPanel({ trips, destinations, onClose, onSave, onDelete, lang }) {
  const t = (key) => text(lang, key);
  const formRef = useRef(null);
  const destinationInputRef = useRef(null);
  const [form, setForm] = useState({
    ...blankTrip,
    departureTime: toDateInput(new Date()),
  });
  const [editId, setEditId] = useState(null);
  const [search, setSearch] = useState("");
  const groupedTrips = useMemo(
    () =>
      [...trips]
        .sort((a, b) => {
          const destinationA = isVratsa(a.fromName) ? a.toName : a.fromName;
          const destinationB = isVratsa(b.fromName) ? b.toName : b.fromName;
          return destinationA.localeCompare(destinationB, "bg") || asDate(a.departureTime) - asDate(b.departureTime);
        })
        .reduce((groups, trip) => {
          const destination = isVratsa(trip.fromName) ? trip.toName : trip.fromName;
          if (search && !destination.toLowerCase().includes(search.toLowerCase())) return groups;
          if (!groups.has(destination)) groups.set(destination, []);
          groups.get(destination).push(trip);
          return groups;
        }, new Map()),
    [trips, search],
  );
  const visibleGroups = [...groupedTrips.entries()];

  function editTrip(trip) {
    setEditId(trip.id);
    setForm({
      ...blankTrip,
      toName: isVratsa(trip.fromName) ? trip.toName : trip.fromName,
      departureTime: toDateInput(trip.departureTime),
      note: trip.note || "",
    });
  }

  function resetForm() {
    setEditId(null);
    setForm({
      ...blankTrip,
      departureTime: toDateInput(new Date()),
    });
  }


  function startNewTrip(destination) {
    setEditId(null);
    setForm({
      ...blankTrip,
      toName: destination,
      departureTime: toDateInput(new Date()),
    });
    requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      destinationInputRef.current?.focus();
    });
  }

  async function submit(event) {
    event.preventDefault();
    await onSave(form, editId);
    resetForm();
  }

  return (
    <Modal title={t("adminPanel")} onClose={onClose} wide lang={lang}>
      <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
        <form ref={formRef} className="grid scroll-mt-4 gap-3 rounded-lg border border-slate-200 bg-ticket p-4" onSubmit={submit}>
          <label className="field">
            <span>{t("directionField")}</span>
            <input
              ref={destinationInputRef}
              list="admin-destinations"
              value={form.toName}
              onChange={(event) => setForm({ ...form, toName: event.target.value })}
              placeholder={t("destinationPlaceholder")}
              required
            />
            <datalist id="admin-destinations">
              {destinations.map((destination) => (
                <option key={destination} value={destination}>
                  {translatePlace(destination, lang)}
                </option>
              ))}
            </datalist>
          </label>
          <label className="field">
            <span>{t("departureTime")}</span>
            <input
              type="datetime-local"
              value={form.departureTime}
              onChange={(event) => setForm({ ...form, departureTime: event.target.value })}
              required
            />
          </label>
          <label className="field">
            <span>{t("note")}</span>
            <input value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} />
          </label>
          <button className="btn btn-primary h-12">
            <Plus size={18} />
            {editId ? t("saveChanges") : t("addTrip")}
          </button>
          {editId && (
            <button className="btn btn-ghost h-11" type="button" onClick={resetForm}>
              {t("cancelEdit")}
            </button>
          )}
        </form>

        <div className="rounded-lg border border-slate-200 bg-white">
          <div className="sticky top-0 z-10 border-b border-slate-200 bg-white p-4">
            <label className="field">
              <span>{t("searchDirection")}</span>
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t("searchPlaceholder")}
              />
            </label>
          </div>

          <div className="max-h-[62vh] overflow-auto">
            {visibleGroups.length ? (
              <div className="divide-y divide-slate-100">
                {visibleGroups.map(([destination, destinationTrips]) => (
                  <section key={destination} className="p-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="text-xl font-black text-asphalt">{translatePlace(destination, lang)}</h3>
                        <p className="text-sm font-semibold text-slate-500">
                          {formatCourseCount(destinationTrips.length, lang)}
                        </p>
                      </div>
                      <button
                        className="btn btn-small btn-secondary"
                        type="button"
                        onClick={() => startNewTrip(destination)}
                      >
                        <Plus size={16} />
                        {t("newTime")}
                      </button>
                    </div>

                    <div className="grid gap-2">
                      {destinationTrips.map((trip) => (
                        <div
                          key={trip.id}
                          className="grid items-center gap-3 rounded-lg border border-slate-200 bg-ticket p-3 sm:grid-cols-[96px_1fr_auto]"
                        >
                          <div className="text-lg font-black text-asphalt">{formatTime(trip.departureTime, lang)}</div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-700">
                              {translateNote(trip.note, lang) || "-"}
                            </p>
                            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                              {formatDate(trip.departureTime, lang)}
                            </p>
                          </div>
                          <div className="flex gap-2 sm:justify-end">
                            <button className="btn btn-small btn-secondary" type="button" onClick={() => editTrip(trip)}>
                              {t("edit")}
                            </button>
                            <button className="icon-btn danger" type="button" onClick={() => onDelete(trip.id)} aria-label={t("delete")}>
                              <Trash2 size={18} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            ) : (
              <div className="p-8 text-center">
                <p className="text-lg font-black text-asphalt">{t("noTripsTitle")}</p>
                <p className="mt-2 text-slate-600">{t("noAdminTripsText")}</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}

function Modal({ title, children, onClose, wide = false, lang = "bg" }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/62 p-4 backdrop-blur-sm">
      <div className={`max-h-[92vh] w-full overflow-auto rounded-lg bg-white p-5 shadow-soft ${wide ? "max-w-6xl" : "max-w-md"}`}>
        <div className="mb-5 flex items-center justify-between gap-4">
          <h2 className="text-2xl font-black text-asphalt">{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label={text(lang, "close")}>
            <X size={22} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Toast({ message, onClose, lang = "bg" }) {
  return (
    <div className="fixed bottom-5 left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 items-center justify-between gap-4 rounded-lg bg-asphalt p-4 text-white shadow-soft">
      <p className="font-semibold">{message}</p>
      <button className="icon-btn dark" onClick={onClose} aria-label={text(lang, "close")}>
        <X size={18} />
      </button>
    </div>
  );
}

export default App;
