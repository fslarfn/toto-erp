"use client";
import { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from "react";
import { Order, Material, CashFlow, Payment, BankAccount, AccountReconciliation } from "@/types";
import { supabase } from "@/lib/supabase-client";
import { generateNumbers } from "@/lib/utils";
import { computeBalance, resolveAccountId, reconcileAccounts, buildTransferPair } from "@/lib/balance";
import { startAutoRefresh } from "@/lib/auto-refresh";
import { mergeLiveSnapshot } from "@/lib/merge-live-snapshot";
import { acceptSavedCashFlow } from "@/lib/finance-history";

// Input transaksi: kolom turunan (accountId/flags/transferGroup) opsional —
// store akan mengisinya (resolusi account_id dari nama kas, default flag false).
export type CashFlowInput =
    Omit<CashFlow, "id" | "accountId" | "isTest" | "isAdjustment" | "transferGroup"> &
    Partial<Pick<CashFlow, "accountId" | "isTest" | "isAdjustment" | "transferGroup">>;

interface AppStore {
    orders: Order[];
    materials: Material[];
    cashFlow: CashFlow[];
    payments: Payment[];
    bankAccounts: BankAccount[];
    loading: boolean;
    financeError: string;
    refreshFinance: () => Promise<void>;
    acceptCashFlow: (row: Record<string, unknown>) => void;

    addOrder: (o: Omit<Order, "id" | "poNumber" | "invoiceNumber" | "sjNumber" | "createdAt" | "productionStatus" | "deliveryStatus" | "paymentStatus" | "paidAmount" | "rowColor">) => Order;
    updateOrder: (id: string, updates: Partial<Order>) => void;
    deleteOrder: (id: string) => void;
    addMaterial: (m: Omit<Material, "id">) => void;
    updateMaterial: (id: string, updates: Partial<Material>) => void;
    deleteMaterial: (id: string) => void;
    /** Mengembalikan record yang dibuat (id dipakai penaut, mis. gaji.cash_flow_id). */
    addCashFlow: (c: CashFlowInput) => CashFlow;
    updateCashFlow: (id: string, updates: Partial<CashFlow>) => Promise<void>;
    /** Menghapus mutasi beserta rekonsiliasi dan jurnal sumber yang terkait. */
    deleteCashFlow: (id: string) => Promise<void>;
    /** Mutasi antar-kas: catat sebagai pasangan expense(sumber)+income(tujuan). */
    addTransfer: (p: { fromAccountId: string; toAccountId: string; amount: number; date: string; description?: string; createdBy?: string }) => void;
    addPayment: (p: Omit<Payment, "id">) => void;
    updateBankBalance: (id: string, delta: number) => void;
    /** Saldo terhitung (sumber kebenaran) untuk satu akun. */
    getComputedBalance: (accountId: string, opts?: { includeTest?: boolean }) => number;
    /** Rekonsiliasi: catat entri PENYESUAIAN agar saldo terhitung = saldo riil. */
    addAdjustment: (accountId: string, realBalance: number, note?: string) => void;
    /** Rekonsiliasi seluruh akun: stored vs computed vs diff. */
    reconcile: (opts?: { includeTest?: boolean }) => AccountReconciliation[];
    recalculateBalances: () => void;
    /** Sinkronkan SELURUH akun via RPC (idempotent). Mengembalikan ringkasan. */
    syncAllBalances: () => Promise<AccountReconciliation[]>;
    /** Dipanggil otomatis oleh useStore — memulai fetch data saat pertama kali dipakai (lazy-load). */
    ensureLoaded: () => void;
}

const StoreContext = createContext<AppStore | null>(null);

function orderToDb(o: Partial<Order>): Record<string, unknown> {
    const m: Record<string, unknown> = {};
    if (o.id !== undefined) m.id = o.id;
    if (o.poNumber !== undefined) m.po_number = o.poNumber;
    if (o.invoiceNumber !== undefined) m.invoice_number = o.invoiceNumber;
    if (o.sjNumber !== undefined) m.sj_number = o.sjNumber;
    if (o.customerName !== undefined) m.customer_name = o.customerName;
    if (o.orderDate !== undefined) m.order_date = o.orderDate;
    if (o.dueDate !== undefined) m.due_date = o.dueDate;
    if (o.description !== undefined) m.description = o.description;
    if (o.qty !== undefined) m.qty = o.qty;
    if (o.size !== undefined) m.size = o.size;
    if (o.vendor !== undefined) m.vendor = o.vendor;
    if (o.unitPrice !== undefined) m.unit_price = o.unitPrice;
    if (o.totalPrice !== undefined) m.total_price = o.totalPrice;
    if (o.notes !== undefined) m.notes = o.notes;
    if (o.productionStatus !== undefined) m.production_status = o.productionStatus;
    if (o.deliveryStatus !== undefined) m.delivery_status = o.deliveryStatus;
    if (o.paymentStatus !== undefined) m.payment_status = o.paymentStatus;
    if (o.paidAmount !== undefined) m.paid_amount = o.paidAmount;
    if (o.rowColor !== undefined) m.row_color = o.rowColor;
    if (o.createdBy !== undefined) m.created_by = o.createdBy;
    if (o.createdAt !== undefined) m.created_at = o.createdAt;
    return m;
}

function dbToMaterial(r: Record<string, unknown>): Material {
    return {
        id: r.id as string,
        code: (r.code as string) || "",
        name: (r.name as string) || "",
        category: (r.category as string) || "",
        unit: (r.unit as string) || "",
        currentStock: Number(r.current_stock) || 0,
        minimumStock: Number(r.minimum_stock) || 0,
        location: (r.location as string) || "",
        lastUpdated: (r.last_updated as string) || "",
    };
}

function materialToDb(m: Partial<Material>): Record<string, unknown> {
    const d: Record<string, unknown> = {};
    if (m.id !== undefined) d.id = m.id;
    if (m.code !== undefined) d.code = m.code;
    if (m.name !== undefined) d.name = m.name;
    if (m.category !== undefined) d.category = m.category;
    if (m.unit !== undefined) d.unit = m.unit;
    if (m.currentStock !== undefined) d.current_stock = m.currentStock;
    if (m.minimumStock !== undefined) d.minimum_stock = m.minimumStock;
    if (m.location !== undefined) d.location = m.location;
    if (m.lastUpdated !== undefined) d.last_updated = m.lastUpdated;
    return d;
}

function dbToCashFlow(r: Record<string, unknown>): CashFlow {
    return {
        id: r.id as string,
        type: (r.type as CashFlow["type"]) || "expense",
        category: (r.category as string) || "",
        amount: Number(r.amount) || 0,
        description: (r.description as string) || "",
        date: (r.date as string) || "",
        bankAccount: (r.bank_account as string) || "",
        accountId: (r.account_id as string) ?? null,
        createdBy: (r.created_by as string) || "",
        isTest: Boolean(r.is_test),
        isAdjustment: Boolean(r.is_adjustment),
        transferGroup: (r.transfer_group as string) ?? null,
    };
}

function cashFlowToDb(c: Partial<CashFlow>): Record<string, unknown> {
    const d: Record<string, unknown> = {};
    if (c.id !== undefined) d.id = c.id;
    if (c.type !== undefined) d.type = c.type;
    if (c.category !== undefined) d.category = c.category;
    if (c.amount !== undefined) d.amount = c.amount;
    if (c.description !== undefined) d.description = c.description;
    if (c.date !== undefined) d.date = c.date;
    if (c.bankAccount !== undefined) d.bank_account = c.bankAccount;
    if (c.accountId !== undefined) d.account_id = c.accountId;
    if (c.createdBy !== undefined) d.created_by = c.createdBy;
    if (c.isTest !== undefined) d.is_test = c.isTest;
    if (c.isAdjustment !== undefined) d.is_adjustment = c.isAdjustment;
    if (c.transferGroup !== undefined) d.transfer_group = c.transferGroup;
    return d;
}

function paymentToDb(p: Partial<Payment>): Record<string, unknown> {
    const d: Record<string, unknown> = {};
    if (p.id !== undefined) d.id = p.id;
    if (p.invoiceId !== undefined) d.invoice_id = p.invoiceId;
    if (p.orderId !== undefined) d.order_id = p.orderId;
    if (p.amountPaid !== undefined) d.amount_paid = p.amountPaid;
    if (p.paymentDate !== undefined) d.payment_date = p.paymentDate;
    if (p.paymentMethod !== undefined) d.payment_method = p.paymentMethod;
    if (p.bankAccount !== undefined) d.bank_account = p.bankAccount;
    if (p.notes !== undefined) d.notes = p.notes;
    if (p.recordedBy !== undefined) d.recorded_by = p.recordedBy;
    return d;
}

function dbToBankAccount(r: Record<string, unknown>): BankAccount {
    return {
        id: r.id as string,
        name: (r.name as string) || "",
        bank: (r.bank as string) || "",
        accountNumber: (r.account_number as string) || "",
        balance: Number(r.balance) || 0,
        initialBalance: Number(r.initial_balance) || 0,
    };
}

/** Ambil SEMUA baris dgn paginasi .range (hindari cap 1000 baris Supabase). */
async function fetchAllPaged(
    page: (from: number, to: number) => PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown }>
): Promise<Record<string, unknown>[]> {
    const all: Record<string, unknown>[] = [];
    let from = 0;
    while (true) {
        const { data, error } = await page(from, from + 999);
        if (error) throw error;
        if (data && data.length) { all.push(...data); if (data.length < 1000) break; from += 1000; }
        else break;
    }
    return all;
}

function reportWriteError(action: string, error: unknown) {
    const message = error instanceof Error
        ? error.message
        : error && typeof error === "object" && "message" in error
            ? String((error as { message?: unknown }).message ?? "Kesalahan database")
            : String(error || "Kesalahan database");
    console.error(`${action} gagal:`, error);
    if (typeof window !== "undefined") {
        window.alert(`${action} gagal disimpan.\n\n${message}\n\nSilakan periksa koneksi lalu coba lagi.`);
    }
}

let pendingStoreWrites = 0;
let storeWriteRevision = 0;
function runWrite(
    action: string,
    request: PromiseLike<{ error: unknown }>,
    onError?: () => void,
) {
    pendingStoreWrites++;
    storeWriteRevision++;
    void Promise.resolve(request)
        .then(({ error }) => {
            if (error) {
                onError?.();
                reportWriteError(action, error);
            }
        })
        .catch((error: unknown) => {
            onError?.();
            reportWriteError(action, error);
        }).finally(() => { pendingStoreWrites--; });
}

export function StoreProvider({ children, operatingUnit = "toto_pusat" }: { children: ReactNode; operatingUnit?: "toto_pusat" | "toto_sidoarjo" }) {
    const [orders, setOrders] = useState<Order[]>([]);
    const [materials, setMaterials] = useState<Material[]>([]);
    const [cashFlow, setCashFlow] = useState<CashFlow[]>([]);
    const [payments] = useState<Payment[]>([]);
    const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
    const [loading, setLoading] = useState(true);
    const [financeError, setFinanceError] = useState("");
    const acceptCashFlow = useCallback((row: Record<string, unknown>) => {
        storeWriteRevision++;
        setCashFlow(current => acceptSavedCashFlow(current, dbToCashFlow(row)));
    }, []);
    const financeState = useRef({ cashFlow, bankAccounts });
    financeState.current = { cashFlow, bankAccounts };
    const financeRefreshing = useRef(false);

    // Lazy-load: fetch 3 tabel aktif (paginasi → hindari cap 1000 baris) baru dimulai
    // saat ada halaman yang memakai useStore — BUKAN saat provider mount.
    // Provider ini ada di ROOT layout, jadi tanpa ini halaman login pun ikut
    // mengunduh ribuan baris cash_flow dkk.
    const startedRef = useRef(false);
    const cancelledRef = useRef(false);
    const [started, setStarted] = useState(false);
    useEffect(() => {
        // Reset saat (re)mount — StrictMode dev menjalankan cleanup lalu setup ulang;
        // tanpa reset, ref tertinggal true dan hasil fetch dibuang selamanya.
        cancelledRef.current = false;
        return () => { cancelledRef.current = true; };
    }, []);

    const refreshFinance = useCallback(async () => {
        if (financeRefreshing.current || pendingStoreWrites > 0) return;
        financeRefreshing.current = true;
        const revision = storeWriteRevision;
        const baseline = financeState.current;
        try {
            const [cf, ba] = await Promise.all([
                fetchAllPaged((f, t) => supabase.from("cash_flow").select("id, type, category, amount, description, date, bank_account, account_id, created_by, is_test, is_adjustment, transfer_group").eq("operating_unit", operatingUnit).order("id").range(f, t)),
                fetchAllPaged((f, t) => supabase.from("bank_accounts").select("id, name, bank, account_number, balance, initial_balance").eq("operating_unit", operatingUnit).order("id").range(f, t)),
            ]);
            if (cancelledRef.current || revision !== storeWriteRevision || pendingStoreWrites > 0) return;
            setCashFlow(current => mergeLiveSnapshot(baseline.cashFlow, current, cf.map(dbToCashFlow)));
            setBankAccounts(current => mergeLiveSnapshot(baseline.bankAccounts, current, ba.map(dbToBankAccount)));
            setFinanceError("");
        } catch (error) {
            setFinanceError("Data keuangan belum berhasil diperbarui. Riwayat dan saldo mungkin belum terbaru.");
            throw error;
        } finally { financeRefreshing.current = false; }
    }, [operatingUnit]);

    useEffect(() => {
        if (!started) return;
        return startAutoRefresh(refreshFinance, window, document,
            () => document.visibilityState === "visible" && navigator.onLine);
    }, [started, refreshFinance]);

    const ensureLoaded = useCallback(() => {
        if (startedRef.current) return;
        startedRef.current = true;
        setStarted(true);
        const cancelled = () => cancelledRef.current;
        (async () => {
            try {
                const [mats] = await Promise.all([
                    fetchAllPaged((f, t) => supabase.from("materials").select("id, code, name, category, unit, current_stock, minimum_stock, location, last_updated").eq("operating_unit", operatingUnit).order("code").range(f, t)),
                    refreshFinance(),
                ]);
                if (!cancelled()) {
                    setMaterials(mats.map(dbToMaterial));
                }
            } catch (e) {
                console.error("Store fetch error:", e);
            } finally {
                if (!cancelled()) setLoading(false);
            }
        })();
    }, [refreshFinance, operatingUnit]);

    // Realtime Subscriptions — ikut lazy: baru connect setelah data mulai dimuat.
    useEffect(() => {
        if (!started) return;
        const channel = supabase
            .channel(`realtime_general_store_${operatingUnit}`)
            // Orders/payments legacy sengaja tidak disubscribe: seluruh UI aktif
            // memakai pesanan_rows dan cash_flow sebagai sumber kebenaran.
            // 1. Materials
            .on("postgres_changes", { event: "*", schema: "public", table: "materials", filter: `operating_unit=eq.${operatingUnit}` }, (payload) => {
                const { eventType, new: n, old: o } = payload;
                if (eventType === "INSERT") setMaterials(prev => [...prev, dbToMaterial(n as Record<string, unknown>)]);
                else if (eventType === "UPDATE") {
                    const row = n as Record<string, unknown>;
                    const mapped: Partial<Material> = {};
                    if ("id" in row) mapped.id = String(row.id ?? "");
                    if ("code" in row) mapped.code = String(row.code ?? "");
                    if ("name" in row) mapped.name = String(row.name ?? "");
                    if ("category" in row) mapped.category = String(row.category ?? "");
                    if ("unit" in row) mapped.unit = String(row.unit ?? "");
                    if ("current_stock" in row) mapped.currentStock = Number(row.current_stock);
                    if ("minimum_stock" in row) mapped.minimumStock = Number(row.minimum_stock);
                    if ("location" in row) mapped.location = String(row.location ?? "");
                    setMaterials(prev => prev.map(x => x.id === String(row.id ?? "") ? { ...x, ...mapped } : x));
                }
                else if (eventType === "DELETE") setMaterials(prev => prev.filter(x => x.id !== (o as Record<string, unknown>).id));
            })
            // 2. Cash Flow
            .on("postgres_changes", { event: "*", schema: "public", table: "cash_flow", filter: `operating_unit=eq.${operatingUnit}` }, (payload) => {
                const { eventType, new: n, old: o } = payload;
                if (eventType === "INSERT") {
                    // Idempoten: lewati bila id sudah ada (mis. sudah ditambah optimistic
                    // di addCashFlow/addTransfer) agar tidak dobel saat realtime echo balik.
                    const row = n as Record<string, unknown>;
                    setCashFlow(prev => prev.some(x => x.id === row.id) ? prev : [dbToCashFlow(row), ...prev]);
                }
                else if (eventType === "UPDATE") {
                    const row = n as Record<string, unknown>;
                    const mapped: Partial<CashFlow> = {};
                    if ("id" in row) mapped.id = String(row.id ?? "");
                    if ("type" in row) mapped.type = row.type as CashFlow["type"];
                    if ("category" in row) mapped.category = String(row.category ?? "");
                    if ("amount" in row) mapped.amount = Number(row.amount);
                    if ("description" in row) mapped.description = String(row.description ?? "");
                    if ("date" in row) mapped.date = String(row.date ?? "");
                    if ("bank_account" in row) mapped.bankAccount = String(row.bank_account ?? "");
                    if ("account_id" in row) mapped.accountId = row.account_id == null ? null : String(row.account_id);
                    if ("is_test" in row) mapped.isTest = Boolean(row.is_test);
                    if ("is_adjustment" in row) mapped.isAdjustment = Boolean(row.is_adjustment);
                    if ("transfer_group" in row) mapped.transferGroup = row.transfer_group == null ? null : String(row.transfer_group);
                    setCashFlow(prev => prev.map(x => x.id === String(row.id ?? "") ? { ...x, ...mapped } : x));
                }
                else if (eventType === "DELETE") setCashFlow(prev => prev.filter(x => x.id !== (o as Record<string, unknown>).id));
                // recalculate handled by useEffect when cashFlow state settles
            })
            // 3. Bank Accounts
            .on("postgres_changes", { event: "*", schema: "public", table: "bank_accounts", filter: `operating_unit=eq.${operatingUnit}` }, (payload) => {
                const { eventType, new: n, old: o } = payload;
                if (eventType === "INSERT") {
                    const account = dbToBankAccount(n as Record<string, unknown>);
                    setBankAccounts(prev => prev.some(row => row.id === account.id) ? prev : [...prev, account]);
                }
                else if (eventType === "UPDATE") {
                    const row = n as Record<string, unknown>;
                    const mapped: Partial<BankAccount> = {};
                    if ("id" in row) mapped.id = String(row.id ?? "");
                    if ("name" in row) mapped.name = String(row.name ?? "");
                    if ("bank" in row) mapped.bank = String(row.bank ?? "");
                    if ("account_number" in row) mapped.accountNumber = String(row.account_number ?? "");
                    if ("balance" in row) mapped.balance = Number(row.balance);
                    if ("initial_balance" in row) mapped.initialBalance = Number(row.initial_balance);
                    setBankAccounts(prev => prev.map(x => x.id === String(row.id ?? "") ? { ...x, ...mapped } : x));
                }
                else if (eventType === "DELETE") setBankAccounts(prev => prev.filter(x => x.id !== (o as Record<string, unknown>).id));
            })
            .subscribe((status) => {
                console.log("General Store Realtime Status:", status);
                if (status === "SUBSCRIBED") window.dispatchEvent(new Event("erp:realtime-reconnected"));
            });

        return () => {
            supabase.removeChannel(channel);
        };
    }, [started, operatingUnit]);


    const addOrder = useCallback((orderData: Parameters<AppStore["addOrder"]>[0]) => {
        const nums = generateNumbers(orders.length);
        const newOrder: Order = {
            ...orderData,
            id: crypto.randomUUID(),
            ...nums,
            productionStatus: "belum_produksi",
            deliveryStatus: "belum_kirim",
            paymentStatus: "belum_bayar",
            paidAmount: 0,
            rowColor: "",
            createdAt: new Date().toISOString(),
        };
        // We rely on Real-time to update the UI
        runWrite("Menambah order", supabase.from("orders").insert(orderToDb(newOrder)));
        return newOrder;
    }, [orders.length]);

    const updateOrder = useCallback((id: string, updates: Partial<Order>) => {
        setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, ...updates } : o)));
        runWrite("Mengubah order", supabase.from("orders").update(orderToDb(updates)).eq("id", id));
    }, []);

    const deleteOrder = useCallback((id: string) => {
        setOrders((prev) => prev.filter((o) => o.id !== id));
        runWrite("Menghapus order", supabase.from("orders").delete().eq("id", id));
    }, []);

    const addMaterial = useCallback((m: Omit<Material, "id">) => {
        const newMat = { ...m, id: crypto.randomUUID() };
        runWrite("Menambah material", supabase.from("materials").insert({ ...materialToDb(newMat), operating_unit: operatingUnit }));
    }, [operatingUnit]);

    const updateMaterial = useCallback((id: string, updates: Partial<Material>) => {
        setMaterials((prev) => prev.map((m) => (m.id === id ? { ...m, ...updates } : m)));
        runWrite("Mengubah material", supabase.from("materials").update(materialToDb(updates)).eq("id", id).eq("operating_unit", operatingUnit));
    }, [operatingUnit]);

    const deleteMaterial = useCallback((id: string) => {
        setMaterials((prev) => prev.filter((m) => m.id !== id));
        runWrite("Menghapus material", supabase.from("materials").delete().eq("id", id).eq("operating_unit", operatingUnit));
    }, [operatingUnit]);

    const updateBankBalance = useCallback((id: string, delta: number) => {
        setBankAccounts((prev) =>
            prev.map((b) => {
                if (b.id === id) {
                    const newBal = b.balance + delta;
                    runWrite("Memperbarui saldo rekening", supabase.from("bank_accounts").update({ balance: newBal }).eq("id", id).eq("operating_unit", operatingUnit));
                    return { ...b, balance: newBal };
                }
                return b;
            })
        );
    }, [operatingUnit]);

    const addCashFlow = useCallback((entry: CashFlowInput) => {
        const id = crypto.randomUUID();
        // Resolusi account_id dari nama kas (FK), bukan lagi pencocokan string saat hitung saldo.
        const accountId = entry.accountId ?? resolveAccountId(entry.bankAccount, bankAccounts);
        const newCf: CashFlow = {
            id,
            type: entry.type,
            category: entry.category,
            amount: entry.amount,
            description: entry.description,
            date: entry.date,
            bankAccount: entry.bankAccount,
            accountId,
            createdBy: entry.createdBy,
            isTest: entry.isTest ?? false,
            isAdjustment: entry.isAdjustment ?? false,
            transferGroup: entry.transferGroup ?? null,
        };
        // Optimistic: realtime juga akan menyusulkan. Saldo = TERHITUNG dari cash_flow
        // (lihat lib/balance.computeBalance) → tidak ada lagi mutasi balance manual.
        setCashFlow(prev => [newCf, ...prev]);
        runWrite("Menambah transaksi keuangan", supabase.from("cash_flow").insert({ ...cashFlowToDb(newCf), operating_unit: operatingUnit }), () => {
            setCashFlow((prev) => prev.filter((row) => row.id !== id));
        });
        return newCf;
    }, [bankAccounts, operatingUnit]);

    const addTransfer = useCallback((p: { fromAccountId: string; toAccountId: string; amount: number; date: string; description?: string; createdBy?: string }) => {
        const nameOf = (accId: string) => bankAccounts.find(b => b.id === accId)?.name ?? "";
        const [out, inn] = buildTransferPair(p);
        const outRow: CashFlow = { ...out, id: crypto.randomUUID(), bankAccount: nameOf(out.accountId!) };
        const innRow: CashFlow = { ...inn, id: crypto.randomUUID(), bankAccount: nameOf(inn.accountId!) };
        setCashFlow(prev => [innRow, outRow, ...prev]);
        runWrite("Mencatat mutasi rekening", supabase.from("cash_flow").insert([
            { ...cashFlowToDb(outRow), operating_unit: operatingUnit },
            { ...cashFlowToDb(innRow), operating_unit: operatingUnit },
        ]), () => {
            setCashFlow((prev) => prev.filter((row) => row.id !== outRow.id && row.id !== innRow.id));
        });
    }, [bankAccounts, operatingUnit]);

    const updateCashFlow = useCallback(async (id: string, updates: Partial<CashFlow>) => {
        const oldRecord = cashFlow.find(c => c.id === id);
        if (!oldRecord) throw new Error("Transaksi tidak ditemukan. Muat ulang halaman.");
        const patch = { ...updates };
        if (patch.bankAccount !== undefined && patch.accountId === undefined) {
            patch.accountId = resolveAccountId(patch.bankAccount, bankAccounts);
        }
        pendingStoreWrites++;
        storeWriteRevision++;
        try {
            const { data, error } = await supabase.from("cash_flow")
                .update(cashFlowToDb(patch)).eq("id", id).eq("operating_unit", operatingUnit).select("id").single();
            if (error) throw new Error(error.message);
            if (!data) throw new Error("Transaksi tidak berhasil diperbarui.");
            setCashFlow(prev => prev.map(c => c.id === id ? { ...c, ...patch } : c));
        } finally {
            pendingStoreWrites--;
        }
    }, [cashFlow, bankAccounts, operatingUnit]);

    const deleteCashFlow = useCallback(async (id: string) => {
        const target = cashFlow.find(c => c.id === id);
        if (!target) throw new Error("Transaksi tidak ditemukan. Muat ulang halaman.");

        pendingStoreWrites++;
        storeWriteRevision++;
        try {
            const { error } = operatingUnit === "toto_sidoarjo"
                ? await supabase.from("cash_flow").delete().eq("id", id).eq("operating_unit", operatingUnit)
                : await supabase.rpc("delete_cash_flow_with_dependents", { p_cash_flow_id: id });
            if (error) throw new Error(error.message);

            setCashFlow((prev) => prev.filter((c) => c.id !== id));
            if (typeof window !== "undefined") {
                window.dispatchEvent(new Event("erp:payment-changed"));
                window.dispatchEvent(new Event("erp:invoice-adjustments-changed"));
            }
        } finally {
            pendingStoreWrites--;
        }
        // Saldo diturunkan dari cash_flow sehingga akan ikut berubah bersama data.
    }, [cashFlow, operatingUnit]);

    const addPayment = useCallback((payment: Omit<Payment, "id">) => {
        const newPayment = { ...payment, id: crypto.randomUUID() };
        
        // Update Order status in DB (Real-time will update the local state)
        supabase.from("orders").select("paid_amount, total_price").eq("id", payment.orderId).single().then(({ data, error }) => {
            if (error) {
                reportWriteError("Membaca status pembayaran", error);
                return;
            }
            if (data) {
                const newPaid = Number(data.paid_amount) + payment.amountPaid;
                const newStatus = newPaid >= Number(data.total_price) ? "lunas" : newPaid > 0 ? "bayar_sebagian" : "belum_bayar";
                runWrite("Memperbarui status pembayaran", supabase.from("orders").update({ paid_amount: newPaid, payment_status: newStatus }).eq("id", payment.orderId));
            }
        });

        runWrite("Mencatat pembayaran", supabase.from("payments").insert(paymentToDb(newPayment)));

        // Update Bank Balance
        const bank = bankAccounts.find(b => b.name === payment.bankAccount);
        if (bank) {
            updateBankBalance(bank.id, payment.amountPaid);
        }
    }, [bankAccounts, updateBankBalance]);

    const getComputedBalance = useCallback((accountId: string, opts?: { includeTest?: boolean }) => {
        return computeBalance(accountId, bankAccounts, cashFlow, opts);
    }, [bankAccounts, cashFlow]);

    // Rekonsiliasi (Opsi B): catat 1 entri PENYESUAIAN sebesar selisih agar
    // saldo terhitung = saldo riil. TIDAK mengubah/menghapus transaksi lain.
    const addAdjustment = useCallback((accountId: string, realBalance: number, note?: string) => {
        const acc = bankAccounts.find(b => b.id === accountId);
        if (!acc) return;
        // Saldo app saat ini (termasuk penyesuaian sebelumnya, kecuali test).
        const current = computeBalance(accountId, bankAccounts, cashFlow, { includeTest: false });
        const selisih = Math.round((realBalance - current) * 100) / 100;
        if (Math.abs(selisih) < 0.01) return; // sudah sama, tak perlu penyesuaian
        const id = crypto.randomUUID();
        const entry: CashFlow = {
            id,
            type: selisih > 0 ? "income" : "expense",
            category: "Penyesuaian Saldo",
            amount: Math.abs(selisih),
            description: note?.trim() || `Penyesuaian rekonsiliasi ${acc.name} → Rp ${realBalance.toLocaleString("id-ID")}`,
            date: new Date().toISOString().slice(0, 10),
            bankAccount: acc.name,
            accountId,
            createdBy: "finance",
            isTest: false,
            isAdjustment: true,
            transferGroup: null,
        };
        setCashFlow(prev => [entry, ...prev]);
        runWrite("Mencatat penyesuaian saldo", supabase.from("cash_flow").insert({ ...cashFlowToDb(entry), operating_unit: operatingUnit }), () => {
            setCashFlow((prev) => prev.filter((row) => row.id !== id));
        });
    }, [bankAccounts, cashFlow, operatingUnit]);

    const reconcile = useCallback((opts?: { includeTest?: boolean }) => {
        // Saldo terhitung untuk rekonsiliasi: KECUALIKAN entri penyesuaian (is_adjustment)
        // agar penyeimbang otomatis tidak menutupi selisih nyata.
        return reconcileAccounts(bankAccounts, cashFlow, { includeAdjustment: false, ...opts });
    }, [bankAccounts, cashFlow]);

    // Recalc lokal: loop SELURUH akun via computeBalance (account_id, bukan nama),
    // tulis cache yang berubah saja → idempotent.
    const recalculateBalances = useCallback(() => {
        setBankAccounts(prev => {
            return prev.map(bank => {
                const newBalance = computeBalance(bank.id, prev, cashFlow);
                if (Math.abs(bank.balance - newBalance) > 0.01) {
                    runWrite("Menyinkronkan saldo rekening", supabase.from("bank_accounts").update({ balance: newBalance }).eq("id", bank.id).eq("operating_unit", operatingUnit));
                    return { ...bank, balance: newBalance };
                }
                return bank;
            });
        });
    }, [cashFlow, operatingUnit]);

    // Tombol "Sinkronkan Saldo": SATU batch idempotent di server (RPC).
    const syncAllBalances = useCallback(async (): Promise<AccountReconciliation[]> => {
        if (operatingUnit === "toto_sidoarjo") {
            recalculateBalances();
            return reconcileAccounts(bankAccounts, cashFlow);
        }
        const { data, error } = await supabase.rpc("sync_all_balances");
        if (error) {
            // Fallback: hitung & tulis dari client bila RPC belum ada di DB.
            recalculateBalances();
            return reconcileAccounts(bankAccounts, cashFlow);
        }
        type Row = { account_id: string; name: string; old_balance: number; new_balance: number; diff: number };
        const rows = (data ?? []) as Row[];
        // Selaraskan state lokal dengan hasil server.
        setBankAccounts(prev => prev.map(b => {
            const row = rows.find(r => r.account_id === b.id);
            return row ? { ...b, balance: Number(row.new_balance) } : b;
        }));
        return rows.map(r => ({
            id: r.account_id, name: r.name,
            storedBalance: Number(r.old_balance),
            computedBalance: Number(r.new_balance),
            diff: Number(r.new_balance) - Number(r.old_balance),
        }));
    }, [bankAccounts, cashFlow, recalculateBalances, operatingUnit]);

    // CATATAN: auto-sync saldo dihapus sengaja.
    // Sebelumnya saldo "tersimpan" (bank_accounts.balance) ditimpa otomatis dengan
    // saldo terhitung tiap load → rekonsiliasi selalu "Seimbang" & tak pernah
    // mendeteksi selisih. Kini saldo tersimpan dibiarkan apa adanya (record akun);
    // saldo terhitung dihitung independen; sinkronisasi hanya lewat tombol
    // "Sinkronkan Saldo" (syncAllBalances) saat finance memang ingin menyamakan.

    return (
        <StoreContext.Provider value={{
            orders, materials, cashFlow, payments, bankAccounts, loading,
            financeError, refreshFinance, acceptCashFlow,
            addOrder, updateOrder, deleteOrder,
            addMaterial, updateMaterial, deleteMaterial,
            addCashFlow, updateCashFlow, deleteCashFlow, addTransfer, addPayment, updateBankBalance,
            getComputedBalance, addAdjustment, reconcile, recalculateBalances, syncAllBalances,
            ensureLoaded,
        }}>
            {children}
        </StoreContext.Provider>
    );
}

export function useStore() {
    const ctx = useContext(StoreContext);
    // Halaman yang memakai hook ini otomatis memicu fetch pertama (lazy-load).
    // Effect dipanggil SEBELUM guard throw (rules-of-hooks: urutan hook wajib
    // konsisten antar-render), dengan dep stabil (ensureLoaded = useCallback).
    const ensureLoaded = ctx?.ensureLoaded;
    useEffect(() => { ensureLoaded?.(); }, [ensureLoaded]);
    if (!ctx) throw new Error("useStore must be used inside StoreProvider");
    return ctx;
}
