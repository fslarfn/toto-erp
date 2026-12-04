"use client";
import { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from "react";
import { supabase } from "@/lib/supabase-client";

/* ================================================================
   SURAT JALAN BAHAN BAKU STORE — Supabase-backed
================================================================ */

export type SJBahanItem = {
    materialId: string;
    kode: string;
    nama: string;
    jumlahBatang: number;
    panjangPerBatang: number;
    totalMeter: number;
    catatan: string;
};

export type SJBahanRow = {
    id: string;
    noSJ: string;
    tanggal: string;
    vendorWarna: string;
    warna: string;
    dibuatOleh: string;
    items: SJBahanItem[];
    totalBatang: number;
    totalMeter: number;
    status: "dikirim" | "selesai";
};

function dbToSJBahan(r: Record<string, unknown>, items: Record<string, unknown>[]): SJBahanRow {
    return {
        id: r.id as string,
        noSJ: (r.no_sj as string) || "",
        tanggal: (r.tanggal as string) || "",
        vendorWarna: (r.vendor_warna as string) || "",
        warna: (r.warna as string) || "",
        dibuatOleh: (r.dibuat_oleh as string) || "",
        totalBatang: Number(r.total_batang) || 0,
        totalMeter: Number(r.total_meter) || 0,
        status: (r.status as SJBahanRow["status"]) || "dikirim",
        items: items.map(it => ({
            materialId: (it.material_id as string) || "",
            kode: (it.kode as string) || "",
            nama: (it.nama as string) || "",
            jumlahBatang: Number(it.jumlah_batang) || 0,
            panjangPerBatang: Number(it.panjang_per_batang) || 6,
            totalMeter: Number(it.total_meter) || 0,
            catatan: (it.catatan as string) || "",
        })),
    };
}

type Ctx = {
    sjBahan: SJBahanRow[];
    loading: boolean;
    addSJBahan: (sj: Omit<SJBahanRow, "id">) => Promise<string>;
    updateSJBahan: (id: string, updates: Partial<SJBahanRow>) => void;
    deleteSJBahan: (id: string) => void;
    /** Dipanggil otomatis oleh useSJBahan — memulai fetch data saat pertama kali dipakai (lazy-load). */
    ensureLoaded: () => void;
};

/** Ambil semua item dgn chunk id + paginasi .range (hindari cap 1000). */
async function fetchAllSJBahanItems(ids: string[]): Promise<Record<string, unknown>[]> {
    const all: Record<string, unknown>[] = [];
    const CHUNK = 150;
    for (let i = 0; i < ids.length; i += CHUNK) {
        const chunk = ids.slice(i, i + CHUNK);
        let from = 0;
        while (true) {
            const { data, error } = await supabase
                .from("sj_bahan_items").select("*")
                .in("sj_bahan_id", chunk)
                .range(from, from + 999);
            if (error) { console.error("Error fetching sj_bahan_items:", error); break; }
            if (data && data.length) { all.push(...data); if (data.length < 1000) break; from += 1000; }
            else break;
        }
    }
    return all;
}

const SJBahanCtx = createContext<Ctx | null>(null);

export function SJBahanProvider({ children, operatingUnit = "toto_pusat" }: { children: ReactNode; operatingUnit?: string }) {
    const [sjBahan, setSjBahan] = useState<SJBahanRow[]>([]);
    const [loading, setLoading] = useState(true);

    // Lazy-load: fetch baru dimulai saat ada halaman yang memakai useSJBahan.
    const startedRef = useRef(false);
    const cancelledRef = useRef(false);
    const [started, setStarted] = useState(false);
    useEffect(() => {
        // Reset saat (re)mount — StrictMode dev menjalankan cleanup lalu setup ulang;
        // tanpa reset, ref tertinggal true dan hasil fetch dibuang selamanya.
        cancelledRef.current = false;
        return () => { cancelledRef.current = true; };
    }, []);

    const ensureLoaded = useCallback(() => {
        if (startedRef.current) return;
        startedRef.current = true;
        setStarted(true);
        const cancelled = () => cancelledRef.current;
        (async () => {
            try {
                const headers: Record<string, unknown>[] = [];
                let from = 0;
                while (true) {
                    const { data, error } = await supabase
                        .from("sj_bahan").select("*")
                        .eq("operating_unit", operatingUnit)
                        .order("tanggal", { ascending: false })
                        .range(from, from + 999);
                    if (error) { console.error("Error fetching sj_bahan:", error); break; }
                    if (data && data.length) { headers.push(...data); if (data.length < 1000) break; from += 1000; }
                    else break;
                }
                if (cancelled()) return;

                const ids = headers.map(h => h.id as string);
                const itemsData = ids.length > 0 ? await fetchAllSJBahanItems(ids) : [];
                if (cancelled()) return;

                setSjBahan(headers.map(h =>
                    dbToSJBahan(h, itemsData.filter(it => (it as Record<string, unknown>).sj_bahan_id === h.id))
                ));
            } catch (e) { console.error("SJ Bahan fetch error:", e); }
            finally { if (!cancelled()) setLoading(false); }
        })();
    }, [operatingUnit]);

    // Realtime Subscriptions — ikut lazy: baru connect setelah data mulai dimuat.
    useEffect(() => {
        if (!started) return;
        const channel = supabase
            .channel("realtime_sj_bahan_store")
            // 1. Headers (sj_bahan)
            .on("postgres_changes", { event: "*", schema: "public", table: "sj_bahan" }, (payload) => {
                const { eventType, new: n, old: o } = payload;
                if (eventType === "INSERT") {
                    if ((n as { operating_unit?: string }).operating_unit !== operatingUnit) return;
                    setSjBahan(prev => prev.some(x => x.id === (n as { id: string }).id) ? prev : [dbToSJBahan(n, []), ...prev]);
                } else if (eventType === "UPDATE") {
                    const row = n as Record<string, any>;
                    const mapped: Partial<SJBahanRow> = {};
                    if ("no_sj" in row) mapped.noSJ = row.no_sj;
                    if ("tanggal" in row) mapped.tanggal = row.tanggal;
                    if ("vendor_warna" in row) mapped.vendorWarna = row.vendor_warna;
                    if ("warna" in row) mapped.warna = row.warna;
                    if ("dibuat_oleh" in row) mapped.dibuatOleh = row.dibuat_oleh;
                    if ("total_batang" in row) mapped.totalBatang = row.total_batang;
                    if ("total_meter" in row) mapped.totalMeter = row.total_meter;
                    if ("status" in row) mapped.status = row.status;

                    setSjBahan(prev => prev.map(x => x.id === (n as any).id ? { ...x, ...mapped } : x));
                } else if (eventType === "DELETE") {
                    setSjBahan(prev => prev.filter(x => x.id !== (o as any).id));
                }
            })
            // 2. Items (sj_bahan_items) - Simple approach: re-fetch items for affected SJ if changed
            // Or just update the nested array
            .on("postgres_changes", { event: "*", schema: "public", table: "sj_bahan_items" }, async (payload) => {
                const { new: ni, old: oi } = payload;
                const sjId = ((ni as any)?.sj_bahan_id || (oi as any)?.sj_bahan_id) as string;
                if (!sjId) return;

                // For accuracy with nested data, we re-fetch items for this SJ ID
                const { data } = await supabase.from("sj_bahan_items").select("*").eq("sj_bahan_id", sjId);
                if (data) {
                    setSjBahan(prev => prev.map(sj => sj.id === sjId ? {
                        ...sj,
                        items: data.map((it: Record<string, any>) => ({
                            materialId: it.material_id,
                            kode: it.kode,
                            nama: it.nama,
                            jumlahBatang: it.jumlah_batang,
                            panjangPerBatang: it.panjang_per_batang,
                            totalMeter: it.total_meter,
                            catatan: it.catatan,
                        }))
                    } : sj));
                }
            })
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [started, operatingUnit]);

    const addSJBahan = useCallback(async (sj: Omit<SJBahanRow, "id">): Promise<string> => {
        const id = `SJB-${Date.now()}`;
        setSjBahan(prev => [{ ...sj, id }, ...prev]);
        try {
            const { error: err1 } = await supabase.from("sj_bahan").insert({
                id,
                no_sj: sj.noSJ,
                tanggal: sj.tanggal,
                vendor_warna: sj.vendorWarna,
                warna: sj.warna,
                dibuat_oleh: sj.dibuatOleh,
                total_batang: sj.totalBatang,
                total_meter: sj.totalMeter,
                status: sj.status,
                operating_unit: operatingUnit,
            });
            if (err1) throw err1;

            if (sj.items.length > 0) {
                const { error: err2 } = await supabase.from("sj_bahan_items").insert(
                    sj.items.map(it => ({
                        sj_bahan_id: id,
                        material_id: it.materialId,
                        kode: it.kode,
                        nama: it.nama,
                        jumlah_batang: it.jumlahBatang,
                        panjang_per_batang: it.panjangPerBatang,
                        total_meter: it.totalMeter,
                        catatan: it.catatan,
                    }))
                );
                if (err2) throw err2;
            }
            return id;
        } catch (err: any) {
            console.error("Error creating sj_bahan:", err);
            setSjBahan(prev => prev.filter(x => x.id !== id));
            alert("Gagal menyimpan SJ Bahan: " + (err.message || "Unknown Error"));
            throw err;
        }
    }, [operatingUnit]);

    const updateSJBahan = useCallback((id: string, updates: Partial<SJBahanRow>) => {
        setSjBahan(prev => prev.map(s => (s.id === id ? { ...s, ...updates } : s)));
        const dbUp: Record<string, unknown> = {};
        if (updates.noSJ !== undefined) dbUp.no_sj = updates.noSJ;
        if (updates.tanggal !== undefined) dbUp.tanggal = updates.tanggal;
        if (updates.vendorWarna !== undefined) dbUp.vendor_warna = updates.vendorWarna;
        if (updates.warna !== undefined) dbUp.warna = updates.warna;
        if (updates.dibuatOleh !== undefined) dbUp.dibuat_oleh = updates.dibuatOleh;
        if (updates.totalBatang !== undefined) dbUp.total_batang = updates.totalBatang;
        if (updates.totalMeter !== undefined) dbUp.total_meter = updates.totalMeter;
        if (updates.status !== undefined) dbUp.status = updates.status;
        if (Object.keys(dbUp).length > 0) {
            supabase.from("sj_bahan").update(dbUp).eq("id", id).eq("operating_unit", operatingUnit).then();
        }
    }, [operatingUnit]);

    const deleteSJBahan = useCallback((id: string) => {
        setSjBahan(prev => prev.filter(s => s.id !== id));
        supabase.from("sj_bahan").delete().eq("id", id).eq("operating_unit", operatingUnit).then();
    }, [operatingUnit]);

    return (
        <SJBahanCtx.Provider value={{ sjBahan, loading, addSJBahan, updateSJBahan, deleteSJBahan, ensureLoaded }}>
            {children}
        </SJBahanCtx.Provider>
    );
}

export function useSJBahan() {
    const ctx = useContext(SJBahanCtx);
    // Halaman yang memakai hook ini otomatis memicu fetch pertama (lazy-load).
    // Effect dipanggil SEBELUM guard throw (rules-of-hooks: urutan hook wajib
    // konsisten antar-render), dengan dep stabil (ensureLoaded = useCallback).
    const ensureLoaded = ctx?.ensureLoaded;
    useEffect(() => { ensureLoaded?.(); }, [ensureLoaded]);
    if (!ctx) throw new Error("useSJBahan must be used inside SJBahanProvider");
    return ctx;
}
