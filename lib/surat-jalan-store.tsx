"use client";
import { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from "react";
import { supabase } from "@/lib/supabase-client";

/* ================================================================
   SURAT JALAN STORE — Supabase-backed
================================================================ */

export type SJType = "customer" | "pewarnaan";

export type SuratJalanRow = {
    id: string;
    type: SJType;
    tanggal: string;
    noSJ: string;
    vendor: string;
    ekspedisi: string;
    dibuat_oleh: string;
    items: SJItem[];
    statusPengiriman: string;
    nomorResi: string | null;
    catatanPengiriman: string | null;
    tanggalDiterima: string | null;
    updatedAt: string | null;
};

export type SJItem = {
    pesananId: number;
    customer: string;
    deskripsi: string;
    ukuran: string;
    qty: string;
    noInv: string;
};

function dbToSuratJalan(r: Record<string, unknown>, items: Record<string, unknown>[]): SuratJalanRow {
    return {
        id: r.id as string,
        type: (r.type as SJType) || "customer",
        tanggal: (r.tanggal as string) || "",
        noSJ: (r.no_sj as string) || "",
        vendor: (r.vendor as string) || "",
        ekspedisi: (r.ekspedisi as string) || "",
        dibuat_oleh: (r.dibuat_oleh as string) || "",
        statusPengiriman: (r.status_pengiriman as string) || "Diproses",
        nomorResi: (r.nomor_resi as string) || null,
        catatanPengiriman: (r.catatan_pengiriman as string) || null,
        tanggalDiterima: (r.tanggal_diterima as string) || null,
        updatedAt: (r.updated_at as string) || null,
        items: items.map(it => ({
            pesananId: (it.pesanan_id as number) || 0,
            customer: (it.customer as string) || "",
            deskripsi: (it.deskripsi as string) || "",
            ukuran: (it.ukuran as string) || "",
            qty: (it.qty as string) || "",
            noInv: (it.no_inv as string) || "",
        })),
    };
}

/** Ambil SEMUA item utk daftar id, dgn chunk id (hindari URL kepanjangan)
    + paginasi .range (hindari cap 1000 baris Supabase). */
async function fetchAllSJItems(ids: string[]): Promise<Record<string, unknown>[]> {
    const all: Record<string, unknown>[] = [];
    const CHUNK = 150;
    for (let i = 0; i < ids.length; i += CHUNK) {
        const chunk = ids.slice(i, i + CHUNK);
        let from = 0;
        while (true) {
            const { data, error } = await supabase
                .from("surat_jalan_items").select("*")
                .in("surat_jalan_id", chunk)
                .range(from, from + 999);
            if (error) { console.error("Error fetching surat_jalan_items:", error); break; }
            if (data && data.length) { all.push(...data); if (data.length < 1000) break; from += 1000; }
            else break;
        }
    }
    return all;
}

type Ctx = {
    suratJalans: SuratJalanRow[];
    loading: boolean;
    addSJ: (sj: Omit<SuratJalanRow, "id" | "statusPengiriman" | "nomorResi" | "catatanPengiriman" | "tanggalDiterima" | "updatedAt">) => Promise<string>;
    updateSJStatus: (id: string, partial: Partial<SuratJalanRow>) => void;
    deleteSJ: (id: string) => void;
    /** Dipanggil otomatis oleh useSuratJalan — memulai fetch data saat pertama kali dipakai (lazy-load). */
    ensureLoaded: () => void;
};

const SJCtx = createContext<Ctx | null>(null);

export function SuratJalanProvider({ children, operatingUnit = "toto_pusat" }: { children: ReactNode; operatingUnit?: "toto_pusat" | "toto_sidoarjo" }) {
    const [suratJalans, setSuratJalans] = useState<SuratJalanRow[]>([]);
    const [loading, setLoading] = useState(true);

    // Lazy-load: fetch header + item baru dimulai saat ada halaman yang memakai
    // useSuratJalan — bukan saat provider mount.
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
                // Paginasi header (hindari cap 1000 → SJ lama tidak hilang)
                const headers: Record<string, unknown>[] = [];
                let from = 0;
                while (true) {
                    const { data, error } = await supabase
                        .from("surat_jalan").select("*").eq("operating_unit", operatingUnit)
                        .order("tanggal", { ascending: false })
                        .range(from, from + 999);
                    if (error) { console.error("Error fetching surat_jalan:", error); break; }
                    if (data && data.length) { headers.push(...data); if (data.length < 1000) break; from += 1000; }
                    else break;
                }
                if (cancelled()) return;

                const ids = headers.map(h => h.id as string);
                const itemsData = ids.length > 0 ? await fetchAllSJItems(ids) : [];
                if (cancelled()) return;

                setSuratJalans(headers.map(h =>
                    dbToSuratJalan(h, itemsData.filter(it => (it as Record<string, unknown>).surat_jalan_id === h.id))
                ));
            } catch (e) { console.error("Surat Jalan fetch error:", e); }
            finally { if (!cancelled()) setLoading(false); }
        })();
    }, [operatingUnit]);

    // Realtime Subscriptions — ikut lazy: baru connect setelah data mulai dimuat.
    useEffect(() => {
        if (!started) return;
        const channel = supabase
            .channel("realtime_surat_jalan_store")
            // 1. Headers (surat_jalan)
            .on("postgres_changes", { event: "*", schema: "public", table: "surat_jalan", filter: `operating_unit=eq.${operatingUnit}` }, (payload) => {
                const { eventType, new: n, old: o } = payload;
                if (eventType === "INSERT") {
                    // Dedup: lewati bila id sudah ada (hindari duplikat dari echo realtime
                    // setelah addSJ optimistik) yg bisa tampil dgn item kosong / qty 0.
                    setSuratJalans(prev => prev.some(x => x.id === (n as { id: string }).id) ? prev : [dbToSuratJalan(n, []), ...prev]);
                } else if (eventType === "UPDATE") {
                    setSuratJalans(prev => prev.map(x => x.id === n.id ? { ...x, ...dbToSuratJalan(n, x.items) } : x));
                } else if (eventType === "DELETE") {
                    setSuratJalans(prev => prev.filter(x => x.id !== o.id));
                }
            })
            // 2. Items (surat_jalan_items)
            .on("postgres_changes", { event: "*", schema: "public", table: "surat_jalan_items" }, async (payload) => {
                const { new: ni, old: oi } = payload;
                const sjId = ((ni as any)?.surat_jalan_id || (oi as any)?.surat_jalan_id) as string;
                if (!sjId) return;

                const { data } = await supabase.from("surat_jalan_items").select("*").eq("surat_jalan_id", sjId);
                if (data) {
                    setSuratJalans(prev => prev.map(sj => sj.id === sjId ? {
                        ...sj,
                        items: data.map((it: Record<string, any>) => ({
                            pesananId: it.pesanan_id,
                            customer: it.customer,
                            deskripsi: it.deskripsi,
                            ukuran: it.ukuran,
                            qty: it.qty,
                            noInv: it.no_inv,
                        }))
                    } : sj));
                }
            })
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [started, operatingUnit]);

    const addSJ = useCallback(async (sj: Omit<SuratJalanRow, "id" | "statusPengiriman" | "nomorResi" | "catatanPengiriman" | "tanggalDiterima" | "updatedAt">): Promise<string> => {
        const id = `SJ-${Date.now()}`;
        const newSj: SuratJalanRow = { 
            ...sj, 
            id, 
            statusPengiriman: "Diproses", 
            nomorResi: null, 
            catatanPengiriman: null, 
            tanggalDiterima: null, 
            updatedAt: null 
        };
        
        // Optimistic update
        setSuratJalans(prev => [newSj, ...prev]);

        try {
            // 1. Insert Header
            const { error: err1 } = await supabase.from("surat_jalan").insert({
                id,
                type: sj.type,
                tanggal: sj.tanggal,
                no_sj: sj.noSJ,
                vendor: sj.vendor,
                ekspedisi: sj.ekspedisi,
                dibuat_oleh: sj.dibuat_oleh,
                operating_unit: operatingUnit,
            });
            
            if (err1) throw err1;

            // 2. Insert Items
            if (sj.items.length > 0) {
                const { error: err2 } = await supabase.from("surat_jalan_items").insert(
                    sj.items.map(it => ({
                        surat_jalan_id: id,
                        pesanan_id: it.pesananId,
                        customer: it.customer,
                        deskripsi: it.deskripsi,
                        ukuran: it.ukuran,
                        qty: it.qty,
                        no_inv: it.noInv,
                    }))
                );
                if (err2) throw err2;
            }
            return id;
        } catch (err: any) {
            console.error("Error creating surat_jalan:", err);
            // Rollback optimistic update
            setSuratJalans(prev => prev.filter(x => x.id !== id));
            alert("Gagal menyimpan Surat Jalan ke Database: " + (err.message || "Unknown Error"));
            throw err;
        }
    }, [operatingUnit]);

    const deleteSJ = useCallback(async (id: string) => {
        const target = suratJalans.find(s => s.id === id);
        if (!target) return;

        if (!confirm(`Hapus Surat Jalan ${target.noSJ}?`)) return;

        // Optimistic update
        setSuratJalans(prev => prev.filter(s => s.id !== id));

        try {
            const { error } = await supabase.from("surat_jalan").delete().eq("id", id).eq("operating_unit", operatingUnit);
            if (error) throw error;
        } catch (err: any) {
            console.error("Error deleting surat_jalan:", err);
            // Rollback
            setSuratJalans(prev => [target, ...prev].sort((a, b) => b.tanggal.localeCompare(a.tanggal)));
            alert("Gagal menghapus Surat Jalan: " + (err.message || "Unknown Error"));
        }
    }, [suratJalans, operatingUnit]);

    const updateSJStatus = useCallback(async (id: string, partialData: Partial<SuratJalanRow>) => {
        const oldData = suratJalans.find(sj => sj.id === id);
        if (!oldData) return;

        // Optimistic update
        setSuratJalans(prev => prev.map(sj => sj.id === id ? { ...sj, ...partialData } : sj));
        
        try {
            const dbPayload: any = { updated_at: new Date().toISOString() };
            if (partialData.statusPengiriman !== undefined) dbPayload.status_pengiriman = partialData.statusPengiriman;
            if (partialData.nomorResi !== undefined) dbPayload.nomor_resi = partialData.nomorResi;
            if (partialData.catatanPengiriman !== undefined) dbPayload.catatan_pengiriman = partialData.catatanPengiriman;
            if (partialData.tanggalDiterima !== undefined) dbPayload.tanggal_diterima = partialData.tanggalDiterima;

            const { error } = await supabase.from("surat_jalan").update(dbPayload).eq("id", id).eq("operating_unit", operatingUnit);
            if (error) throw error;
        } catch (err: any) {
            console.error("Error updating SJ status:", err);
            // Rollback
            setSuratJalans(prev => prev.map(sj => sj.id === id ? oldData : sj));
            alert("Gagal mengupdate status Surat Jalan: " + (err.message || "Unknown Error"));
        }
    }, [suratJalans, operatingUnit]);

    return (
        <SJCtx.Provider value={{ suratJalans, loading, addSJ, updateSJStatus, deleteSJ, ensureLoaded }}>
            {children}
        </SJCtx.Provider>
    );
}

export function useSuratJalan() {
    const ctx = useContext(SJCtx);
    // Halaman yang memakai hook ini otomatis memicu fetch pertama (lazy-load).
    // Effect dipanggil SEBELUM guard throw (rules-of-hooks: urutan hook wajib
    // konsisten antar-render), dengan dep stabil (ensureLoaded = useCallback).
    const ensureLoaded = ctx?.ensureLoaded;
    useEffect(() => { ensureLoaded?.(); }, [ensureLoaded]);
    if (!ctx) throw new Error("useSuratJalan must be used inside SuratJalanProvider");
    return ctx;
}
