"use client";
import DesktopOnly from "@/components/layout/DesktopOnly";
import { useState, useRef, useEffect, useCallback, useMemo, memo } from "react";
import { usePesanan, PAGE_SIZE, EMPTY_BUFFER, PesananRow, isRowFilled } from "@/lib/pesanan-store";
import * as XLSX from "xlsx";
import { belongsToInputPeriod, normalizePesananDate, pesananToday } from "@/lib/pesanan-input";

type ColKey = "tanggal" | "customer" | "deskripsi" | "ukuran" | "qty";
const COL_KEYS: ColKey[] = ["tanggal", "customer", "deskripsi", "ukuran", "qty"];
const COL_LABELS = ["Tanggal", "Nama Customer", "Deskripsi Pesanan", "Ukuran", "Qty"];

type Pos = { r: number; c: number };
type Sel = { start: Pos; end: Pos };

function normSel(sel: Sel) {
    return {
        r1: Math.min(sel.start.r, sel.end.r),
        r2: Math.max(sel.start.r, sel.end.r),
        c1: Math.min(sel.start.c, sel.end.c),
        c2: Math.max(sel.start.c, sel.end.c),
    };
}

/* ── Memoized Row Component ─────────────────────────────────── */
const TableRow = memo(function TableRow({
    row, ri, active, selBounds, isFilling, fillEndRow,
    onMouseDown, onMouseEnter, onFocus, onChange, onPaste,
    onFillHandleMouseDown, inputRefSetter, onFlushRow, onValidateAndCorrect,
    viewMode, inputStartIdx, browsePage, saveFailed,
}: {
    row: PesananRow; ri: number;
    active: Pos | null; selBounds: ReturnType<typeof normSel> | null;
    isFilling: boolean; fillEndRow: number | null;
    onMouseDown: (r: number, c: number, e: React.MouseEvent) => void;
    onMouseEnter: (r: number, c: number) => void;
    onFocus: (r: number, c: number) => void;
    onChange: (id: number, key: ColKey, val: string) => void;
    onPaste: (e: React.ClipboardEvent, r: number, c: number) => void;
    onFillHandleMouseDown: (e: React.MouseEvent) => void;
    inputRefSetter: (ri: number, ci: number, el: HTMLInputElement | null) => void;
    onFlushRow: (id: number) => void;
    onValidateAndCorrect: (id: number, key: ColKey, val: string) => void;
    viewMode: string; inputStartIdx: number | null; browsePage: number;
    saveFailed: boolean;
}) {
    const isFilled = row.customer || row.deskripsi;
    const isTemp = row.id >= 1000000000;
    const isFillRow = isFilling && selBounds && ri > selBounds.r2 && fillEndRow !== null && ri <= fillEndRow;
    const bg = isFillRow ? "#dbeafe" : isTemp ? "#FFFBEB" : isFilled ? "white" : "#FAFAF8";

    // ── Local state per row ──────────────────────────────────────
    // Selama mengetik hanya state lokal yang update → TIDAK ada re-render parent.
    // Store baru di-update saat blur (pindah cell), bukan setiap keystroke.
    const [localVals, setLocalVals] = useState<Record<ColKey, string>>(() => ({
        tanggal: row.tanggal, customer: row.customer,
        deskripsi: row.deskripsi, ukuran: row.ukuran, qty: row.qty,
    }));

    // Kolom yang sedang diketik user — jangan di-overwrite oleh sync eksternal
    const editingCols = useRef(new Set<ColKey>());

    // ── Komit berkala saat mengetik (safety net) ────────────────
    // Nilai tetap dikomit ke store + di-flush tiap jeda ketik 600ms — bukan
    // hanya saat blur. Kalau tab/aplikasi ditutup tanpa sempat pindah sel,
    // maksimal yang hilang cuma ketikan ≤600ms terakhir, bukan seluruh sel.
    const commitTimers = useRef<Partial<Record<ColKey, ReturnType<typeof setTimeout>>>>({});
    const latest = useRef({ row, onChange, onFlushRow, localVals });
    useEffect(() => { latest.current = { row, onChange, onFlushRow, localVals }; });
    useEffect(() => () => {
        // Unmount (mis. pindah halaman tanpa blur): komit kolom yang masih diketik.
        const timers = commitTimers.current;
        Object.values(timers).forEach((t) => t && clearTimeout(t));
        const { row: r, onChange: commit, onFlushRow: flush, localVals: vals } = latest.current;
        let committed = false;
        editingCols.current.forEach((k) => {
            if (vals[k] !== (r[k] as string)) { commit(r.id, k, vals[k]); committed = true; }
        });
        if (committed) flush(r.id);
    }, []);
    const scheduleCommit = (key: ColKey, v: string) => {
        const t = commitTimers.current[key];
        if (t) clearTimeout(t);
        commitTimers.current[key] = setTimeout(() => {
            delete commitTimers.current[key];
            const { row: r, onChange: commit, onFlushRow: flush } = latest.current;
            if (v !== (r[key] as string)) { commit(r.id, key, v); flush(r.id); }
        }, 600);
    };

    // Sync dari store ketika ada perubahan eksternal (paste, realtime, fill-down)
    // tapi SKIP kolom yang sedang diketik user
    useEffect(() => {
        setLocalVals(prev => {
            let changed = false;
            const next = { ...prev };
            for (const k of COL_KEYS) {
                const storeVal = row[k] as string;
                if (!editingCols.current.has(k) && storeVal !== prev[k]) {
                    next[k] = storeVal;
                    changed = true;
                }
            }
            return changed ? next : prev;
        });
    }, [row.tanggal, row.customer, row.deskripsi, row.ukuran, row.qty]); // eslint-disable-line react-hooks/exhaustive-deps

    return (
        <tr style={{ background: bg }}>
            <td title={saveFailed ? "⚠ Baris ini gagal tersimpan — akan dicoba ulang otomatis. Periksa koneksi internet." : undefined}
                style={{
                    height: 28, textAlign: "center", fontSize: 11, fontWeight: saveFailed ? 800 : 600,
                    color: saveFailed ? "white" : "#B89678",
                    background: saveFailed ? "#DC2626" : "#F8F4EE",
                    borderRight: "2px solid #C5A882", borderBottom: "1px solid #E6D5BE",
                    userSelect: "none", padding: "2px 4px",
                }}>
                {saveFailed ? "⚠" : viewMode === "input" ? (inputStartIdx ?? 0) + ri + 1 : (browsePage - 1) * PAGE_SIZE + ri + 1}
            </td>
            {COL_KEYS.map((key, ci) => {
                const isActive = active?.r === ri && active?.c === ci;
                const isSel = selBounds ? ri >= selBounds.r1 && ri <= selBounds.r2 && ci >= selBounds.c1 && ci <= selBounds.c2 : false;
                const isFillHandle = selBounds && ri === selBounds.r2 && ci === selBounds.c2;
                return (
                    <td key={key}
                        style={{
                            height: 28, padding: 0, boxSizing: "border-box",
                            borderRight: "1px solid #E6D5BE", borderBottom: "1px solid #E6D5BE",
                            position: "relative",
                            background: isSel ? (isActive ? "white" : "#DAE8FC") : "transparent",
                            outline: isActive ? "2px solid #A67B5B" : isSel ? "1px solid #6CAAE0" : "none",
                            outlineOffset: isActive ? -2 : -1,
                        }}
                        onMouseDown={(e) => onMouseDown(ri, ci, e)}
                        onMouseEnter={() => onMouseEnter(ri, ci)}>
                        <input
                            ref={(el) => inputRefSetter(ri, ci, el)}
                            type={key === "tanggal" ? "date" : "text"}
                            inputMode={key === "qty" || key === "ukuran" ? "decimal" : "text"}
                            value={localVals[key]}
                            onChange={(e) => {
                                // Update state lokal per huruf (tanpa re-render parent),
                                // plus komit+flush terjadwal tiap jeda ketik 600ms.
                                const v = e.target.value;
                                setLocalVals(prev => ({ ...prev, [key]: v }));
                                scheduleCommit(key, v);
                            }}
                            onPaste={(e) => {
                                // Ambil nilai cell pertama dari clipboard untuk update tampilan lokal
                                const rawText = e.clipboardData.getData("text");
                                const firstCell = rawText.split(/\r?\n/)[0]?.split("\t")[0] ?? "";
                                const normalizedFirstCell = key === "tanggal" ? normalizePesananDate(firstCell) : firstCell;
                                // Hapus editing flag agar sync dari store tidak diblok setelah paste
                                editingCols.current.delete(key);
                                // Update tampilan cell saat ini langsung tanpa menunggu store
                                setLocalVals(prev => ({ ...prev, [key]: normalizedFirstCell }));
                                // Delegasikan ke parent untuk handle multi-cell paste + simpan ke store
                                onPaste(e, ri, ci);
                            }}
                            onFocus={() => {
                                editingCols.current.add(key);
                                onFocus(ri, ci);
                            }}
                            onBlur={() => {
                                editingCols.current.delete(key);
                                const t = commitTimers.current[key];
                                if (t) { clearTimeout(t); delete commitTimers.current[key]; }
                                const finalVal = localVals[key];
                                // Sync ke store hanya jika nilai berubah dari store
                                if (finalVal !== (row[key] as string)) {
                                    onChange(row.id, key, finalVal);
                                }
                                onValidateAndCorrect(row.id, key, finalVal);
                                onFlushRow(row.id);
                            }}
                            placeholder={key === "customer" ? "Nama customer..." : key === "deskripsi" ? "Deskripsi pesanan..." : key === "ukuran" ? "cth: 1,9" : key === "qty" ? "0" : ""}
                            style={{
                                width: "100%", height: "100%", border: "none", outline: "none",
                                background: "transparent", padding: "3px 6px", fontSize: 12,
                                color: "#3C2F2F", fontFamily: "inherit",
                                textAlign: key === "qty" || key === "ukuran" ? "center" : "left",
                                boxSizing: "border-box", cursor: "default", userSelect: "text",
                            }}
                        />
                        {isFillHandle && (
                            <div onMouseDown={onFillHandleMouseDown}
                                style={{
                                    position: "absolute", bottom: -4, right: -4, width: 8, height: 8,
                                    borderRadius: 1, background: "#1a73e8", border: "1px solid white",
                                    cursor: "crosshair", zIndex: 20,
                                }} />
                        )}
                    </td>
                );
            })}
        </tr>
    );
});

/* ================================================================
   MAIN PAGE
================================================================ */
function PesananPage() {
    const { rows, loading, failedRowIds, unsavedRowIds, updateRow, addRows, flushAllRows, flushRow, fetchFilter } = usePesanan();
    const [savedFlash, setSavedFlash] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [active, setActive] = useState<Pos | null>(null);
    const [sel, setSel] = useState<Sel | null>(null);
    const [isDragging, setIsDragging] = useState(false);
    const [isFilling, setIsFilling] = useState(false);
    const [fillEndRow, setFillEndRow] = useState<number | null>(null);

    // View state: "input" = default (last data + empty), "browse" = paginated history
    const [viewMode, setViewMode] = useState<"input" | "browse">("input");
    const [browsePage, setBrowsePage] = useState(1);
    const [inputStartIdx, setInputStartIdx] = useState<number | null>(null);

    const inputRefs = useRef<(HTMLInputElement | null)[][]>([]);

    // Saat tab/aplikasi kehilangan fokus (pindah app di HP/tablet, tutup tab):
    // blur sel aktif supaya ketikan terakhir terkomit, lalu flush semua pending.
    // Best-effort — di desktop hampir selalu sempat terkirim.
    useEffect(() => {
        const commitAll = () => {
            const el = document.activeElement as HTMLElement | null;
            if (el && typeof el.blur === "function") el.blur();
            void flushAllRows().catch(() => setSavedFlash(false));
        };
        const onVis = () => { if (document.visibilityState === "hidden") commitAll(); };
        document.addEventListener("visibilitychange", onVis);
        window.addEventListener("pagehide", commitAll);
        return () => {
            document.removeEventListener("visibilitychange", onVis);
            window.removeEventListener("pagehide", commitAll);
        };
    }, [flushAllRows]);

    const now = new Date();
    const [month, setMonth] = useState<number | "all">(now.getMonth() + 1);
    const [year, setYear] = useState(now.getFullYear());
    const years: number[] = [];
    for (let y = 2023; y <= now.getFullYear() + 1; y++) years.push(y);
    const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

    /* ── Computed data ─────────────────────────────────────── */
    const filteredRows = useMemo(() => {
        return rows.filter(r => belongsToInputPeriod(r, year, month));
    }, [rows, year, month]);

    const lastFilledIdx = useMemo(() => {
        for (let i = filteredRows.length - 1; i >= 0; i--) {
            if (isRowFilled(filteredRows[i])) return i;
        }
        return -1;
    }, [filteredRows]);

    const filledCount = useMemo(() =>
        filteredRows.filter(r => isRowFilled(r)).length, [filteredRows]);

    const totalBrowsePages = useMemo(() =>
        Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE)), [filteredRows.length]);

    // Reset input start when filter changes.
    // Run pertama DILEWATI: data awal sudah dimuat ensureLoaded (semua baris,
    // terbaru dulu) — fetchFilter bulan berjalan saat mount hanya mengunduh
    // ulang data yang sama & menambah churn state ketika halaman baru dibuka.
    const firstFilterRun = useRef(true);
    useEffect(() => {
        setInputStartIdx(null);
        if (firstFilterRun.current) { firstFilterRun.current = false; return; }
        fetchFilter(year, month);
    }, [month, year, fetchFilter]);

    // Update input start index after loading or when data grows at the tail
    useEffect(() => {
        if (!loading && viewMode === "input") {
            const targetStart = Math.max(0, lastFilledIdx + 1 - PAGE_SIZE);

            // Initial load
            if (inputStartIdx === null) {
                setInputStartIdx(targetStart);
            }
            // Follow data if lastFilledIdx moves past current window,
            // BUT only when user is not actively editing a cell.
            // Shifting the window mid-edit would invalidate active.r (row index),
            // causing focus to jump to the wrong row.
            else if (lastFilledIdx >= (inputStartIdx + PAGE_SIZE) && active === null) {
                setInputStartIdx(targetStart);
            }
        }
    }, [loading, lastFilledIdx, viewMode, inputStartIdx, active]);

    // Ensure enough empty rows exist
    useEffect(() => {
        if (loading) return;
        const emptyAfterData = rows.filter(r => r.id >= 1000000000 && !isRowFilled(r)).length;
        if (emptyAfterData < EMPTY_BUFFER) {
            addRows(EMPTY_BUFFER - emptyAfterData);
        }
    }, [loading, rows, addRows]);

    /* ── Display rows based on view mode ───────────────────── */
    const displayRows = useMemo(() => {
        if (viewMode === "input" && inputStartIdx !== null) {
            // Last 100 data + 100 empty = ~200 rows
            return filteredRows.slice(inputStartIdx, inputStartIdx + PAGE_SIZE + EMPTY_BUFFER);
        } else {
            const start = (browsePage - 1) * PAGE_SIZE;
            return filteredRows.slice(start, start + PAGE_SIZE);
        }
    }, [viewMode, inputStartIdx, browsePage, filteredRows]);

    // An existing ID alone does not confirm the latest edits were saved.
    const displaySavedCount = useMemo(() =>
        displayRows.filter(r => isRowFilled(r) && r.id < 1000000000 && !unsavedRowIds.has(r.id) && !failedRowIds.has(r.id)).length, [displayRows, unsavedRowIds, failedRowIds]);

    // Include pending/failed edits to existing records, not just new rows.
    const displayUnsavedCount = useMemo(() =>
        displayRows.filter(r => isRowFilled(r) && (r.id >= 1000000000 || unsavedRowIds.has(r.id) || failedRowIds.has(r.id))).length, [displayRows, unsavedRowIds, failedRowIds]);

    /* ── Navigation helpers ─────────────────────────────────── */
    const goToInput = useCallback(() => {
        const start = Math.max(0, lastFilledIdx + 1 - PAGE_SIZE);
        setInputStartIdx(start);
        setViewMode("input");
        setActive(null);
        setSel(null);
    }, [lastFilledIdx]);

    const goToBrowse = useCallback((page: number) => {
        setBrowsePage(Math.max(1, Math.min(page, totalBrowsePages)));
        setViewMode("browse");
        setActive(null);
        setSel(null);
    }, [totalBrowsePages]);

    /* ── Resize input refs ─────────────────────────────────── */
    useEffect(() => {
        while (inputRefs.current.length < displayRows.length) {
            inputRefs.current.push(Array(5).fill(null));
        }
        if (inputRefs.current.length > displayRows.length + 50) {
            inputRefs.current.length = displayRows.length;
        }
    }, [displayRows.length]);

    const focusCell = useCallback((r: number, c: number) => {
        const el = inputRefs.current[r]?.[c];
        if (el) { el.focus(); el.select(); }
        setActive({ r, c });
        setSel({ start: { r, c }, end: { r, c } });
        setFillEndRow(null);
    }, []);

    const inputRefSetter = useCallback((ri: number, ci: number, el: HTMLInputElement | null) => {
        if (!inputRefs.current[ri]) inputRefs.current[ri] = Array(5).fill(null);
        inputRefs.current[ri][ci] = el;
    }, []);

    /* ── Keyboard navigation ───────────────────────────────── */
    useEffect(() => {
        const maxR = displayRows.length - 1;
        const onKey = (e: KeyboardEvent) => {
            if (!active) return;
            const { r, c } = active;

            if ((e.ctrlKey || e.metaKey) && e.key === "c") {
                const b = sel ? normSel(sel) : { r1: r, r2: r, c1: c, c2: c };
                const lines: string[] = [];
                for (let ri = b.r1; ri <= b.r2; ri++) {
                    lines.push(
                        Array.from({ length: b.c2 - b.c1 + 1 }, (_, ci) => {
                            // Baca dari DOM input agar dapat nilai terbaru (termasuk yang belum di-blur)
                            const inputEl = inputRefs.current[ri]?.[b.c1 + ci];
                            return inputEl?.value ?? (displayRows[ri][COL_KEYS[b.c1 + ci] as keyof PesananRow] as string ?? "");
                        }).join("\t")
                    );
                }
                navigator.clipboard?.writeText(lines.join("\n")).catch(() => { });
                return;
            }

            const navKeys = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab", "Enter"];
            if (!navKeys.includes(e.key)) return;
            const aEl = document.activeElement as HTMLInputElement | null;
            const isInput = aEl?.tagName === "INPUT";
            if (isInput && e.key === "ArrowLeft" && (aEl?.selectionStart ?? 0) !== 0) return;
            if (isInput && e.key === "ArrowRight" && (aEl?.selectionStart ?? 0) !== (aEl?.value.length ?? 0)) return;
            e.preventDefault();

            let nr = r, nc = c;
            switch (e.key) {
                case "ArrowUp": nr = Math.max(0, r - 1); break;
                case "ArrowDown":
                case "Enter": nr = Math.min(maxR, r + 1); break;
                case "ArrowLeft": nc = Math.max(0, c - 1); break;
                case "ArrowRight": nc = Math.min(4, c + 1); break;
                case "Tab":
                    if (e.shiftKey) { nc = c > 0 ? c - 1 : 4; if (nc === 4) nr = Math.max(0, r - 1); }
                    else { nc = c < 4 ? c + 1 : 0; if (nc === 0) nr = Math.min(maxR, r + 1); }
                    break;
            }

            if (e.shiftKey && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
                setSel((prev) => prev ? { start: prev.start, end: { r: nr, c: nc } } : { start: { r, c }, end: { r: nr, c: nc } });
                setActive({ r: nr, c: nc });
                return;
            }
            focusCell(nr, nc);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [active, sel, displayRows, focusCell]);

    /* ── Drag selection ────────────────────────────────────── */
    const onCellMouseDown = useCallback((r: number, c: number, e: React.MouseEvent) => {
        if (e.button !== 0) return;
        e.preventDefault();
        focusCell(r, c);
        setIsDragging(true);
    }, [focusCell]);

    const onCellMouseEnter = useCallback((r: number, c: number) => {
        if (isDragging) { setSel((prev) => prev ? { ...prev, end: { r, c } } : null); setActive({ r, c }); }
        if (isFilling && sel && r > normSel(sel).r2) setFillEndRow(r);
    }, [isDragging, isFilling, sel]);

    const onMouseUp = useCallback(() => {
        setIsDragging(false);
        if (isFilling && fillEndRow !== null && sel) {
            const b = normSel(sel);
            const filledIds: number[] = [];
            for (let ri = b.r2 + 1; ri <= fillEndRow; ri++) {
                const patch: Partial<PesananRow> = {};
                for (let ci = b.c1; ci <= b.c2; ci++) {
                    const key = COL_KEYS[ci];
                    patch[key] = displayRows[b.r1][key] as string;
                }
                updateRow(displayRows[ri].id, patch);
                filledIds.push(displayRows[ri].id);
            }
            // Auto-save semua baris yang terkena fill-down
            setSavedFlash(false);
            void Promise.all(filledIds.map(id => flushRow(id))).then(results => {
                setSavedFlash(results.every(Boolean));
                setTimeout(() => setSavedFlash(false), 2000);
            });
            setSel((old) => old ? { start: old.start, end: { r: fillEndRow, c: sel ? normSel(sel).c2 : 0 } } : null);
            setFillEndRow(null);
        }
        setIsFilling(false);
    }, [isFilling, fillEndRow, sel, displayRows, updateRow, flushRow]);

    useEffect(() => {
        window.addEventListener("mouseup", onMouseUp);
        return () => window.removeEventListener("mouseup", onMouseUp);
    }, [onMouseUp]);

    const onFillHandleMouseDown = useCallback((e: React.MouseEvent) => {
        e.stopPropagation(); e.preventDefault();
        setIsFilling(true);
        if (sel) setFillEndRow(normSel(sel).r2);
    }, [sel]);

    /* ── Ref data terbaru utk handler ──────────────────────── */
    // handleChange/handlePaste membaca rows/displayRows lewat REF, bukan sebagai
    // dependency useCallback. Kalau jadi dependency, identitas fungsi berubah
    // setiap rows berubah (tiap event realtime / komit ketikan) → prop TableRow
    // berubah → React.memo jebol → ±200 baris tampil re-render semua.
    const rowsRef = useRef(rows);
    const displayRowsRef = useRef(displayRows);
    useEffect(() => { rowsRef.current = rows; displayRowsRef.current = displayRows; });

    /* ── Paste ─────────────────────────────────────────────── */
    const handlePaste = useCallback((e: React.ClipboardEvent, startR: number, startC: number) => {
        e.preventDefault();
        const dRows = displayRowsRef.current;
        const lines = e.clipboardData.getData("text").split(/\r?\n/).filter(Boolean);
        const affectedIds = new Set<number>();
        lines.forEach((line, ri) => {
            line.split("\t").forEach((val, ci) => {
                const tr = startR + ri, tc = startC + ci;
                if (tr < dRows.length && tc < 5) {
                    updateRow(dRows[tr].id, { [COL_KEYS[tc]]: val } as Partial<PesananRow>);
                    affectedIds.add(dRows[tr].id);
                }
            });
        });
        // Auto-save semua baris yang terkena paste
        if (affectedIds.size > 0) {
            setSavedFlash(false);
            void Promise.all([...affectedIds].map(id => flushRow(id))).then(results => {
                setSavedFlash(results.every(Boolean));
                setTimeout(() => setSavedFlash(false), 2000);
            });
        }
    }, [updateRow, flushRow]);

    /* ── Change handler + Flush callback ───────────────────── */
    // Dipanggil dari TableRow.onBlur (setelah user selesai mengetik di satu cell).
    // Tidak lagi dipanggil setiap keystroke — local state TableRow yang menangani display.
    const handleChange = useCallback((id: number, key: ColKey, val: string) => {
        const patch: Partial<PesananRow> = { [key]: val };

        // Auto-fill tanggal saat user selesai isi field pertama di baris kosong
        if (key !== "tanggal" && id >= 1000000000) {
            const currentRow = rowsRef.current.find(r => r.id === id);
            if (currentRow && !currentRow.tanggal) {
                patch.tanggal = pesananToday();
            }
        }

        updateRow(id, patch, false); // autoFlush=false — blur handler yang trigger flushRow
    }, [updateRow]);

    const handleFlushRow = useCallback((id: number) => {
        // Dipanggil saat blur (pindah cell) — save LANGSUNG tanpa tunggu debounce
        setSavedFlash(false);
        void flushRow(id).then(ok => {
            setSavedFlash(ok);
            setTimeout(() => setSavedFlash(false), 2000);
        });
    }, [flushRow]);

    /* ── Validasi tipe data saat blur ──────────────────────── */
    const handleValidateAndCorrect = useCallback((id: number, key: ColKey, val: string) => {
        if (key === "qty") {
            // Qty harus angka dan tidak boleh negatif
            const num = parseFloat(val.replace(",", "."));
            if (val !== "" && (isNaN(num) || num < 0)) {
                updateRow(id, { qty: "0" }, false);
            }
        } else if (key === "ukuran") {
            // Ukuran harus angka valid (boleh desimal dengan titik atau koma)
            const num = parseFloat(val.replace(",", "."));
            if (val !== "" && isNaN(num)) {
                updateRow(id, { ukuran: "" }, false);
            }
        }
    }, [updateRow]);

    /* ── Focus handler ─────────────────────────────────────── */

    const handleFocus = useCallback((r: number, c: number) => {
        setActive({ r, c });
        if (!isDragging) setSel({ start: { r, c }, end: { r, c } });
    }, [isDragging]);

    /* ── Export ─────────────────────────────────────────────── */
    const exportExcel = () => {
        const data = filteredRows.filter((r) => r.customer || r.deskripsi || r.tanggal).map((r, i) => ({
            "No": i + 1, "Tanggal": r.tanggal, "Nama Customer": r.customer,
            "Deskripsi Pesanan": r.deskripsi, "Ukuran": r.ukuran, "Qty": r.qty,
        }));
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), "Pesanan");
        XLSX.writeFile(wb, `pesanan-${new Date().toISOString().slice(0, 10)}.xlsx`);
    };

    // Memoize selBounds agar referensinya stabil antar render.
    // Tanpa ini, normSel() menghasilkan object baru setiap render sehingga
    // React.memo pada TableRow tidak efektif dan semua baris re-render setiap keystroke.
    const selBounds = useMemo(() => sel ? normSel(sel) : null, [sel]);

    /* ── Styles ────────────────────────────────────────────── */
    const thStyle: React.CSSProperties = {
        background: "#EDE0D4", color: "#5C4033", fontWeight: 700, fontSize: 11,
        padding: "5px 6px", borderRight: "1px solid #D1BFA3",
        borderBottom: "2px solid #C5A882", whiteSpace: "nowrap",
        position: "sticky", top: 0, zIndex: 10, userSelect: "none", textAlign: "center",
    };

    if (loading) {
        return (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", flex: 1, background: "#F5EBDD" }}>
                <div style={{ textAlign: "center", color: "#A67B5B" }}>
                    <div style={{ fontSize: 36, marginBottom: 12, animation: "spin 1s linear infinite" }}>⏳</div>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>Memuat data pesanan...</div>
                </div>
            </div>
        );
    }

    return (
        <div style={{ display: "flex", flexDirection: "column", flex: 1, overflow: "hidden", background: "#F5EBDD" }}
            onMouseUp={onMouseUp}>

            {/* Toolbar */}
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 14px", background: "white", borderBottom: "1px solid #E6D5BE", flexShrink: 0, flexWrap: "wrap" }}>
                <div>
                    <span style={{ fontSize: 15, fontWeight: 700, color: "#5C4033" }}>Input Pesanan</span>
                    <span style={{ fontSize: 11, color: "#B89678", marginLeft: 10 }}>
                        {viewMode === "input"
                            ? `${displaySavedCount} tersimpan${displayUnsavedCount > 0 ? ` · ${displayUnsavedCount} belum disimpan` : ""} · ${filledCount} pesanan total`
                            : `Hal. ${browsePage}/${totalBrowsePages} · ${filledCount} pesanan total`
                        }
                    </span>
                </div>

                <div style={{ display: "flex", gap: 6, alignItems: "center", marginLeft: 8 }}>
                    <select value={month} onChange={(e) => setMonth(e.target.value === "all" ? "all" : +e.target.value)}
                        style={{ border: "1px solid #D1BFA3", borderRadius: 5, padding: "2px 6px", fontSize: 11, background: "#FFFBF7", color: "#5C4033" }}>
                        <option value="all">Semua Bulan</option>
                        {MONTH_NAMES.map((m, i) => <option key={i} value={i + 1}>{m}</option>)}
                    </select>
                    <select value={year} onChange={(e) => setYear(+e.target.value)}
                        style={{ border: "1px solid #D1BFA3", borderRadius: 5, padding: "2px 6px", fontSize: 11, background: "#FFFBF7", color: "#5C4033" }}>
                        {years.map((y) => <option key={y} value={y}>{y}</option>)}
                    </select>
                </div>

                <span style={{ fontSize: 10, color: "#C5A882", marginLeft: 4 }}>↑↓←→ navigasi · Shift+drag seleksi · Ctrl+C salin · Ctrl+V tempel · drag 🟦 fill bawah</span>
                <div style={{ marginLeft: "auto", display: "flex", gap: 8, alignItems: "center" }}>
                    {/* Indikator auto-save */}
                    {savedFlash && unsavedRowIds.size === 0 && failedRowIds.size === 0 && (
                        <span style={{
                            fontSize: 11, color: "#15803D", fontWeight: 600,
                            background: "#DCFCE7", padding: "3px 10px", borderRadius: 99,
                            border: "1px solid #86EFAC", transition: "opacity 0.3s",
                        }}>✓ Tersimpan</span>
                    )}
                    {/* Tombol simpan semua sebagai fallback darurat */}
                    <button onClick={async () => {
                        (document.activeElement as HTMLElement | null)?.blur();
                        setSavedFlash(false);
                        setIsSaving(true);
                        try {
                            await flushAllRows();
                            setSavedFlash(true);
                            setTimeout(() => setSavedFlash(false), 3000);
                        } catch (err) {
                            alert("❌ Gagal menyimpan beberapa data. Silakan coba lagi.");
                        } finally {
                            setIsSaving(false);
                        }
                    }}
                        disabled={isSaving}
                        style={{
                            border: "none", borderRadius: 6, padding: "6px 16px", fontSize: 12,
                            background: isSaving ? "#166534" : "#15803D", color: "white",
                            cursor: isSaving ? "not-allowed" : "pointer",
                            fontWeight: 700, boxShadow: "0 2px 4px rgba(0,0,0,0.1)",
                            opacity: isSaving ? 0.8 : 1, minWidth: 130,
                        }}>
                        {isSaving ? "⏳ Menyimpan..." : "💾 SIMPAN DATA"}
                    </button>
                    <button onClick={exportExcel}
                        style={{ border: "1px solid #D1BFA3", borderRadius: 5, padding: "4px 14px", fontSize: 12, background: "#F5EBDD", color: "#5C4033", cursor: "pointer", fontWeight: 600 }}>
                        ⬇ Excel
                    </button>
                </div>
            </div>

            {/* Table */}
            <div style={{ flex: 1, overflow: "auto", background: "white", userSelect: "none" }}>
                <table style={{ borderCollapse: "collapse", width: "100%", tableLayout: "fixed", fontSize: 12 }}>
                    <colgroup>
                        <col style={{ width: 40 }} />
                        <col style={{ width: 110 }} />
                        <col style={{ width: "22%" }} />
                        <col style={{ width: "36%" }} />
                        <col style={{ width: 90 }} />
                        <col style={{ width: 65 }} />
                    </colgroup>
                    <thead>
                        <tr>
                            <th style={{ ...thStyle, width: 40 }}>No</th>
                            {COL_LABELS.map((label, ci) => (
                                <th key={ci} style={{ ...thStyle, textAlign: ci >= 1 && ci <= 2 ? "left" : "center", paddingLeft: ci >= 1 && ci <= 2 ? 8 : 6 }}>{label}</th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {displayRows.map((row, ri) => (
                            <TableRow
                                key={row.sync_id || row.id}
                                row={row}
                                ri={ri}
                                active={active}
                                selBounds={selBounds}
                                isFilling={isFilling}
                                fillEndRow={fillEndRow}
                                onMouseDown={onCellMouseDown}
                                onMouseEnter={onCellMouseEnter}
                                onFocus={handleFocus}
                                saveFailed={failedRowIds.has(row.id)}
                                onChange={handleChange}
                                onPaste={handlePaste}
                                onFillHandleMouseDown={onFillHandleMouseDown}
                                inputRefSetter={inputRefSetter}
                                onFlushRow={handleFlushRow}
                                onValidateAndCorrect={handleValidateAndCorrect}
                                viewMode={viewMode}
                                inputStartIdx={inputStartIdx}
                                browsePage={browsePage}
                            />
                        ))}
                    </tbody>
                </table>
            </div>

            {/* ── Pagination Bar ──────────────────────────────────── */}
            <div style={{
                display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
                padding: "8px 14px", background: "white", borderTop: "1px solid #E6D5BE", flexShrink: 0, flexWrap: "wrap"
            }}>
                {/* Browse older pages */}
                <button
                    onClick={() => goToBrowse(viewMode === "browse" ? browsePage - 1 : 1)}
                    disabled={viewMode === "browse" && browsePage <= 1}
                    style={{
                        border: "1px solid #D1BFA3", borderRadius: 6, padding: "5px 14px", fontSize: 12,
                        background: "white", color: "#5C4033", cursor: "pointer", fontWeight: 600,
                        opacity: viewMode === "browse" && browsePage <= 1 ? 0.4 : 1,
                    }}>
                    ◀ Sebelumnya
                </button>

                {/* Page numbers */}
                <div style={{ display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap", justifyContent: "center" }}>
                    {Array.from({ length: Math.min(totalBrowsePages, 7) }, (_, i) => {
                        let pageNum: number;
                        if (totalBrowsePages <= 7) {
                            pageNum = i + 1;
                        } else if (viewMode === "browse" && browsePage > 4) {
                            const start = Math.min(browsePage - 3, totalBrowsePages - 6);
                            pageNum = start + i;
                        } else {
                            pageNum = i + 1;
                        }
                        const isActive = viewMode === "browse" && browsePage === pageNum;
                        return (
                            <button key={pageNum} onClick={() => goToBrowse(pageNum)}
                                style={{
                                    width: 32, height: 32, borderRadius: 6, border: "1px solid #D1BFA3",
                                    fontSize: 12, fontWeight: 700, cursor: "pointer",
                                    background: isActive ? "#A67B5B" : "white",
                                    color: isActive ? "white" : "#5C4033",
                                }}>
                                {pageNum}
                            </button>
                        );
                    })}
                </div>

                <button
                    onClick={() => viewMode === "browse" ? goToBrowse(browsePage + 1) : null}
                    disabled={viewMode !== "browse" || browsePage >= totalBrowsePages}
                    style={{
                        border: "1px solid #D1BFA3", borderRadius: 6, padding: "5px 14px", fontSize: 12,
                        background: "white", color: "#5C4033", cursor: "pointer", fontWeight: 600,
                        opacity: viewMode !== "browse" || browsePage >= totalBrowsePages ? 0.4 : 1,
                    }}>
                    Berikutnya ▶
                </button>

                {/* Divider */}
                <div style={{ width: 1, height: 24, background: "#E6D5BE", margin: "0 4px", display: "none" }} />

                {/* +100 Baris button */}
                <button onClick={() => addRows(100)}
                    style={{
                        border: "1px solid #D1BFA3", borderRadius: 6, padding: "5px 16px", fontSize: 12, fontWeight: 700, cursor: "pointer",
                        background: "#DCFCE7", color: "#15803D", display: "flex", alignItems: "center", gap: 6,
                    }}>
                    ➕ 100 Baris
                </button>

                {/* Input Terbaru button */}
                <button onClick={goToInput}
                    style={{
                        border: viewMode === "input" ? "2px solid #A67B5B" : "1px solid #D1BFA3",
                        borderRadius: 6, padding: "5px 16px", fontSize: 12, fontWeight: 700, cursor: "pointer",
                        background: viewMode === "input" ? "#A67B5B" : "#FEF3E8",
                        color: viewMode === "input" ? "white" : "#A67B5B",
                        display: "flex", alignItems: "center", gap: 6,
                    }}>
                    📝 Input Terbaru
                </button>
            </div>
        </div>
    );
}

// Di HP tampilkan keterangan "buka di komputer" (components/layout/DesktopOnly).
export default function PesananPageMobileGuard() {
    return (
        <DesktopOnly label="Input Pesanan">
            <PesananPage />
        </DesktopOnly>
    );
}
