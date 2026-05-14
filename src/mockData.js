import { normalizeScheduleEntry, scheduleRows } from "./scheduleData.js";

const todayAt = (time, dayOffset = 0) => {
  const [hour, minute = "0"] = time.split(":");
  const date = new Date();
  date.setDate(date.getDate() + dayOffset);
  date.setHours(Number(hour), Number(minute), 0, 0);
  return date.toISOString();
};

const slugify = (value) =>
  value
    .toLocaleLowerCase("bg-BG")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");

const tripFromEntry = ({ destination, entry, type, index }) => {
  const { time, note } = normalizeScheduleEntry(entry);
  const fromName = type === "departure" ? "Враца" : destination;
  const toName = type === "departure" ? destination : "Враца";

  return {
    id: `trip-${type}-${slugify(destination)}-${time.replace(":", "")}-${index}`,
    fromName,
    toName,
    companyName: "Регионален превозвач",
    departureTime: todayAt(time),
    arrivalTime: todayAt(time),
    price: 0,
    availableSeats: 40,
    platform: "1",
    status: "on-time",
    note,
    direction: type,
  };
};

export const station = {
  id: "vratsa-central",
  name: "Автогара Враца",
  city: "Враца",
  address: "гр. Враца, бул. „Васил Кънчов“ № 78",
};

export const sampleCompanies = [
  { id: "regional-lines", name: "Регионален превозвач" },
  { id: "vratsa-lines", name: "Враца Транс" },
  { id: "local-lines", name: "Местен превозвач" },
];

export const seedTrips = scheduleRows.flatMap((row) => [
  ...row.departures.map((entry, index) =>
    tripFromEntry({ destination: row.destination, entry, type: "departure", index }),
  ),
  ...row.arrivals.map((entry, index) =>
    tripFromEntry({ destination: row.destination, entry, type: "arrival", index }),
  ),
]);
