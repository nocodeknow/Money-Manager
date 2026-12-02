const istDateFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The current date in India for date controls and reporting. */
export function todayIST(now = new Date()): string {
  return istDateFormat.format(now);
}

const MINUS = "\u2212";

export const r2 = (n: number): number => {
  if (!Number.isFinite(n)) return 0;
  const sign = n < 0 ? -1 : 1;
  const rounded = Math.round(Math.abs(n) * 100 + 1e-9) / 100;
  return rounded === 0 ? 0 : sign * rounded;
};

const fmtPaise = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const fmtRupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

/** Currency defaults to two decimals; paise: false displays rounded whole rupees. */
export function inr(n: number, opts: { sign?: boolean; paise?: boolean } = {}): string {
  const v = r2(n);
  const abs = Math.abs(v);
  const body = (opts.paise === false ? fmtRupees : fmtPaise).format(abs);
  if (v < 0) return `${MINUS}${body}`;
  if (opts.sign && v > 0) return `+${body}`;
  return body;
}

/** Compact for chart axes: ₹45k, ₹1.2L, ₹2.4Cr */
export function inrCompact(n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? MINUS : "";
  const trim = (x: number) => (Math.round(x * 10) / 10).toString();
  if (abs >= 1e7) return `${sign}₹${trim(abs / 1e7)}Cr`;
  if (abs >= 1e5) return `${sign}₹${trim(abs / 1e5)}L`;
  if (abs >= 1e3) return `${sign}₹${trim(abs / 1e3)}k`;
  return `${sign}₹${Math.round(abs)}`;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function parseDate(d: string): Date {
  const [y, m, day] = d.split("-").map(Number);
  const date = new Date(0);
  date.setHours(0, 0, 0, 0);
  date.setFullYear(y, m - 1, day);
  return date;
}
export function toISO(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
export function addDays(d: string, n: number): string {
  const date = parseDate(d);
  date.setDate(date.getDate() + n);
  return toISO(date);
}

/** Full dates always use DD-MM-YYYY in the interface. */
export function fmtDate(d: string): string {
  const [year, month, day] = d.split("-");
  return `${day}-${month}-${year}`;
}
/** Human-readable statement dates, for example 16th Oct 2026. */
export function statementDate(value: string): string {
  const date = parseDate(value);
  const day = date.getDate();
  const suffix =
    day % 100 >= 11 && day % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[day % 10] ?? "th");
  const month = new Intl.DateTimeFormat("en-GB", { month: "short" }).format(date);
  return `${day}${suffix} ${month} ${date.getFullYear()}`;
}

export function dateFromDisplay(text: string): string | undefined {
  if (!/^\d{2}-\d{2}-\d{4}$/.test(text)) return undefined;
  const [day, month, year] = text.split("-");
  const iso = `${year}-${month}-${day}`;
  if (year === "0000" || toISO(parseDate(iso)) !== iso) return undefined;
  return iso;
}
export function fmtDay(d: string): string {
  return fmtDate(d);
}

export const monthKey = (d: string) => d.slice(0, 7);

export function monthLabel(key: string, short = false): string {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-IN", {
    month: short ? "short" : "long",
    year: short ? undefined : "numeric",
  });
}
export function monthLabelYear(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "short", year: "2-digit" });
}

export function monthEnd(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return toISO(new Date(y, m, 0));
}
export function monthStart(key: string): string {
  return `${key}-01`;
}

export function monthRange(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${pad(m)}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

export function pct(n: number, digits = 0): string {
  if (!isFinite(n)) return "—";
  return `${(n * 100).toFixed(digits)}%`;
}

export function relativeTime(ts: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 10) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  return `${Math.round(m / 60)} h ago`;
}
