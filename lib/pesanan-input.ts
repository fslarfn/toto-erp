export const TEMP_ROW_ID = 1_000_000_000;

/**
 * Format tanggal untuk `<input type="date">` dan kolom DATE Postgres.
 * Jangan memakai `Intl.DateTimeFormat("en-CA")`: Safari dapat menghasilkan
 * `MM/DD/YYYY`, sedangkan input date hanya menerima `YYYY-MM-DD`.
 */
export function pesananToday(now = new Date()) {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(now);
    const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
    return `${value("year")}-${value("month")}-${value("day")}`;
}

/** Normalisasi input tanggal dari browser, paste Excel, maupun data lama. */
export function normalizePesananDate(value: string | null | undefined): string {
    const source = String(value ?? "").trim();
    if (!source) return "";

    const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(source);
    const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(source);
    const year = Number(iso?.[1] ?? dmy?.[3]);
    const month = Number(iso?.[2] ?? dmy?.[2]);
    const day = Number(iso?.[3] ?? dmy?.[1]);
    if (!year || !month || !day) return source;

    const check = new Date(Date.UTC(year, month - 1, day));
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return source;
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Only local placeholders belong to every month. Persisted undated rows are
 * historical records, never reusable blank slots for a new order. */
export function belongsToInputPeriod(row: { id: number; tanggal: string | null }, year: number, month: number | "all") {
    if (!row.tanggal) return row.id >= TEMP_ROW_ID;
    const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(normalizePesananDate(row.tanggal));
    return !!match && Number(match[1]) === year && (month === "all" || Number(match[2]) === month);
}

/** Serialize autosave and Save All, including callers holding the old temp ID. */
export class PesananSaveQueue {
    private aliases = new Map<number, number>();
    private tails = new Map<number, Promise<unknown>>();

    resolve(id: number): number { return this.aliases.get(id) ?? id; }
    identify(tempId: number, realId: number) {
        this.aliases.set(tempId, realId);
        const tail = this.tails.get(tempId);
        if (tail) this.tails.set(realId, tail);
    }
    run<T>(id: number, save: (resolvedId: number) => Promise<T>): Promise<T> {
        const key = this.resolve(id);
        const previous = this.tails.get(key) ?? Promise.resolve();
        const next = previous.catch(() => undefined).then(() => save(this.resolve(id)));
        this.tails.set(key, next);
        void next.finally(() => {
            for (const candidate of [key, this.resolve(id)]) {
                if (this.tails.get(candidate) === next) this.tails.delete(candidate);
            }
        }).catch(() => undefined);
        return next;
    }
}
