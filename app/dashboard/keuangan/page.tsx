"use client";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useStore } from "@/lib/store";
import { CashFlow } from "@/types";
import { formatCurrency, formatDate } from "@/lib/utils";
import ReconciliationPanel from "@/components/ReconciliationPanel";
import { computeTotals, isTransfer } from "@/lib/balance";
import { isCashFlowJournalLocked } from "@/lib/pajak/store";
import { useAuth } from "@/lib/auth";
import {
    allocateCustomerReceipt,
    createCustomerPaymentCashFlow,
    loadOpenCustomerInvoices,
    OpenCustomerInvoiceRow,
    registerCustomerReceipt,
    searchCustomerInvoices,
} from "@/lib/payments/store";
import { calculateInvoicePayment } from "@/lib/payments/matching";
import { sortFinanceHistory } from "@/lib/finance-history";
import { startAutoRefresh } from "@/lib/auto-refresh";
import { supabase } from "@/lib/supabase-client";

const BANK_ACCOUNTS = ["Bank BCA Toto", "Bank BCA Yanto", "Cash"];
// Paginasi riwayat transaksi — meniru pola Input Pesanan (100 baris/halaman).
const PAGE_SIZE = 100;
const CATEGORIES_IN = ["Penerimaan Belum Teridentifikasi", "Pembayaran Invoice", "DP Invoice", "Penjualan", "Setoran Modal", "Penerimaan Pinjaman", "Lainnya"];
const CATEGORIES_OUT = ["Pembayaran Supplier", "Bahan Baku", "Gaji", "Pewarnaan", "Ongkos Produksi", "Ongkos Jalan Produksi", "Operasional", "Transportasi", "Perawatan Mesin", "Administrasi dan Kantor", "Penjualan dan Pemasaran", "Sewa", "Pembelian Aset", "Pembayaran Pajak", "Cicilan Pinjaman", "Prive Owner", "Lainnya"];

// Saran auto-kategori berdasarkan kata kunci keterangan → konsistensi laporan.
const CATEGORY_KEYWORDS: { kws: string[]; category: string; type: "income" | "expense" }[] = [
    { kws: ["bensin", "solar", "bbm", "ongkir", "ongkos", "transport", "tol", "parkir", "grab", "gojek", "ekspedisi"], category: "Transportasi", type: "expense" },
    { kws: ["makan", "konsumsi", "snack", "galon", "atk", "listrik", "air", "internet", "pulsa", "sewa", "kebersihan"], category: "Operasional", type: "expense" },
    { kws: ["gaji", "upah", "thr", "bonus", "lembur", "honor"], category: "Gaji", type: "expense" },
    { kws: ["aluminium", "alumunium", "kaca", "material", "besi", "engsel", "kunci", "kusen", "bahan baku"], category: "Bahan Baku", type: "expense" },
    { kws: ["service", "servis", "perawatan", "perbaikan", "mesin", "sparepart", "spare part", "oli"], category: "Perawatan Mesin", type: "expense" },
    { kws: ["pelunasan", "lunas", "pembayaran invoice", "bayar invoice"], category: "Pembayaran Invoice", type: "income" },
    { kws: ["dp ", "down payment", "uang muka", "panjar"], category: "DP Invoice", type: "income" },
    { kws: ["penjualan", "omzet"], category: "Penjualan", type: "income" },
    { kws: ["prive", "penarikan owner", "ambil owner"], category: "Prive Owner", type: "expense" },
    { kws: ["bayar supplier", "pelunasan supplier", "tagihan supplier"], category: "Pembayaran Supplier", type: "expense" },
    { kws: ["beli mesin", "beli kendaraan", "aset tetap", "peralatan baru"], category: "Pembelian Aset", type: "expense" },
    { kws: ["setoran modal", "tambahan modal"], category: "Setoran Modal", type: "income" },
    { kws: ["pinjaman bank", "pencairan pinjaman"], category: "Penerimaan Pinjaman", type: "income" },
];

function suggestCategory(desc: string, type: "income" | "expense"): string | null {
    const d = desc.toLowerCase();
    if (d.trim().length < 3) return null;
    for (const r of CATEGORY_KEYWORDS) {
        if (r.type === type && r.kws.some((k) => d.includes(k))) return r.category;
    }
    return null;
}

type FormState = {
    tanggal: string;
    type: "income" | "expense";
    category: string;
    amount: string;
    kas: string;
    keterangan: string;
    isTest?: boolean;
    isAdjustment?: boolean;
};

export default function KeuanganPage() {
    const pathname = usePathname();
    const operatingUnit = pathname.startsWith("/dashboard/sidoarjo") ? "toto_sidoarjo" : "toto_pusat";
    const { user } = useAuth();
    const { cashFlow, bankAccounts, updateCashFlow, deleteCashFlow, addTransfer, getComputedBalance, addAdjustment, syncAllBalances, acceptCashFlow, refreshFinance, financeError } = useStore();
    const [recentCashFlowId, setRecentCashFlowId] = useState<string>();
    const [refreshingHistory, setRefreshingHistory] = useState(false);

    const now = new Date();
    const thisMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const [filterMonth, setFilterMonth] = useState(thisMonthStr);
    const [searchKeterangan, setSearchKeterangan] = useState("");
    const [showTest, setShowTest] = useState(false);
    const [page, setPage] = useState(1);

    // Opsi kas: dari bank_accounts (agar account_id ter-resolve), fallback ke daftar statis.
    const kasOptions = bankAccounts.length ? bankAccounts.map((b) => b.name) : BANK_ACCOUNTS;

    // ── Mutasi antar kas ──
    const [transfer, setTransfer] = useState({
        from: "", to: "", amount: "", date: now.toISOString().slice(0, 10), keterangan: "",
    });
    const [form, setForm] = useState<FormState>({
        tanggal: now.toISOString().slice(0, 10),
        type: "income",
        category: "Penerimaan Belum Teridentifikasi",
        amount: "",
        kas: "Bank BCA Toto",
        keterangan: "",
    });
    const [saving, setSaving] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [openInvoices, setOpenInvoices] = useState<OpenCustomerInvoiceRow[]>([]);
    const [invoiceSearchResults, setInvoiceSearchResults] = useState<OpenCustomerInvoiceRow[]>([]);
    const [loadingInvoices, setLoadingInvoices] = useState(false);
    const [searchingInvoices, setSearchingInvoices] = useState(false);
    const [invoiceLoadError, setInvoiceLoadError] = useState("");
    const [invoiceQuery, setInvoiceQuery] = useState("");
    const [selectedInvoiceKey, setSelectedInvoiceKey] = useState("");
    const [bankReference, setBankReference] = useState("");
    const [showInvoiceSuggestions, setShowInvoiceSuggestions] = useState(false);

    // ── Edit Modal state ───────────────────────────────────────
    const [editingTx, setEditingTx] = useState<CashFlow | null>(null);
    const [editForm, setEditForm] = useState<FormState>({
        tanggal: "", type: "income", category: "", amount: "", kas: "", keterangan: "",
    });
    const [editSaving, setEditSaving] = useState(false);
    const [toastMsg, setToastMsg] = useState("");

    const showToast = (msg: string) => {
        setToastMsg(msg);
        setTimeout(() => setToastMsg(""), 3000);
    };

    const isInvoiceIncome = form.type === "income" && ["Pembayaran Invoice", "DP Invoice"].includes(form.category);
    // Hasil pencarian server dapat berasal dari invoice lama yang belum masuk
    // ke cache awal browser. Gunakan keduanya agar invoice yang ditemukan
    // tetap bisa dipilih dan dialokasikan.
    const selectedInvoice = openInvoices.find((invoice) => invoice.invoice_key === selectedInvoiceKey)
        ?? invoiceSearchResults.find((invoice) => invoice.invoice_key === selectedInvoiceKey)
        ?? null;
    const formAmount = parseFloat(form.amount.replace(/[^0-9.]/g, "")) || 0;
    const deferredInvoiceQuery = useDeferredValue(invoiceQuery.trim().toLowerCase());
    const invoiceSuggestions = useMemo(() => {
        if (!deferredInvoiceQuery) return openInvoices.slice(-20).reverse();
        return invoiceSearchResults;
    }, [deferredInvoiceQuery, invoiceSearchResults, openInvoices]);

    useEffect(() => {
        if (!isInvoiceIncome) return;
        let cancelled = false;
        const refresh = async () => {
            setLoadingInvoices(true);
            try {
                const rows = await loadOpenCustomerInvoices(operatingUnit);
                if (!cancelled) {
                    setOpenInvoices(rows);
                    setInvoiceLoadError("");
                }
            } catch (error: unknown) {
                if (!cancelled) {
                    const message = error instanceof Error ? error.message : "Daftar invoice gagal dimuat";
                    setInvoiceLoadError(message);
                }
            } finally {
                if (!cancelled) setLoadingInvoices(false);
            }
        };
        const stop = startAutoRefresh(refresh, window, document,
            () => document.visibilityState === "visible" && navigator.onLine);
        const channel = supabase.channel(`finance-open-invoice-status-${operatingUnit}`)
            .on("postgres_changes", { event: "*", schema: "public", table: "pesanan_rows", filter: `operating_unit=eq.${operatingUnit}` },
                () => window.dispatchEvent(new Event("erp:payment-changed")))
            .subscribe();
        return () => { cancelled = true; stop(); void supabase.removeChannel(channel); };
    }, [isInvoiceIncome, operatingUnit]);

    useEffect(() => {
        if (!isInvoiceIncome || !deferredInvoiceQuery) {
            setInvoiceSearchResults([]);
            setSearchingInvoices(false);
            return;
        }
        let cancelled = false;
        setSearchingInvoices(true);
        const timer = window.setTimeout(() => {
            void searchCustomerInvoices(deferredInvoiceQuery, operatingUnit)
                .then((rows) => {
                    if (!cancelled) {
                        setInvoiceSearchResults(rows);
                        setInvoiceLoadError("");
                    }
                })
                .catch((error: unknown) => {
                    if (cancelled) return;
                    const message = error instanceof Error ? error.message : "Pencarian invoice gagal";
                    // Migration belum dijalankan saat uji lokal: tetap cari
                    // seluruh daftar invoice terbuka yang sudah dimuat, tanpa
                    // membatasi hasil ke 20 baris.
                    if (/search_customer_invoices|PGRST202|does not exist/i.test(message)) {
                        setInvoiceSearchResults(openInvoices.filter((invoice) =>
                            `${invoice.invoice_number} ${invoice.customer_name}`.toLowerCase().includes(deferredInvoiceQuery),
                        ));
                        setInvoiceLoadError("");
                        return;
                    }
                    setInvoiceLoadError(message);
                })
                .finally(() => { if (!cancelled) setSearchingInvoices(false); });
        }, 220);
        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [deferredInvoiceQuery, isInvoiceIncome, openInvoices, operatingUnit]);

    const chooseInvoice = (invoice: OpenCustomerInvoiceRow) => {
        const generatedDescription = `Pembayaran invoice ${invoice.invoice_number || invoice.invoice_key} — ${invoice.customer_name}`;
        setSelectedInvoiceKey(invoice.invoice_key);
        setInvoiceQuery(invoice.invoice_number || invoice.customer_name);
        setShowInvoiceSuggestions(false);
        setForm((current) => ({
            ...current,
            keterangan: !current.keterangan || current.keterangan.startsWith("Pembayaran invoice ")
                ? generatedDescription
                : current.keterangan,
        }));
    };

    const months = [...new Set([...cashFlow.map((c) => c.date.substring(0, 7)), thisMonthStr])].sort().reverse();

    const filtered = sortFinanceHistory(cashFlow
        .filter((c) => showTest || !c.isTest)
        .filter((c) => filterMonth === "semua" || c.date.startsWith(filterMonth))
        .filter((c) => !searchKeterangan.trim() || c.description.toLowerCase().includes(searchKeterangan.toLowerCase().trim())), recentCashFlowId);

    // Masuk/Keluar: KECUALIKAN mutasi antar-kas (transfer internal bukan omzet/biaya).
    // `filtered` sudah menerapkan toggle test → pakai includeTest:true di sini.
    // Total dihitung dari SEMUA baris terfilter (bukan hanya halaman aktif).
    const { income: totalIn, expense: totalOut } = computeTotals(filtered, { includeTest: true });

    // Paginasi: hanya cara render yang dibatasi, data tetap lengkap.
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const safePage = Math.min(page, totalPages);
    const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

    // Saldo TERHITUNG (sumber kebenaran) — bukan field tersimpan.
    const computedFor = (id: string) => getComputedBalance(id, { includeTest: showTest });
    const netSaldo = bankAccounts.reduce((s, b) => s + computedFor(b.id), 0);
    // Rekonsiliasi: saldo riil dibandingkan ke saldo app non-test (includeTest:false).
    const recRows = bankAccounts.map((b) => ({ id: b.id, name: b.name, appBalance: getComputedBalance(b.id, { includeTest: false }) }));

    // ── Form Input handlers ────────────────────────────────────
    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const amount = parseFloat(form.amount.replace(/[^0-9.]/g, "")) || 0;
        if (amount <= 0) {
            alert("Jumlah harus lebih dari 0.");
            return;
        }
        if (isInvoiceIncome && invoiceQuery.trim() && !selectedInvoice) {
            alert("Pilih invoice dari hasil pencarian agar pembayaran terhubung ke tagihan yang benar.");
            return;
        }
        // Peringatan: transfer internal harus lewat "Mutasi Antar Kas", bukan transaksi biasa.
        if (/mutasi/i.test(form.keterangan)) {
            const tetap = confirm(
                "Sepertinya ini transfer antar kas (\"MUTASI\").\n\n" +
                "Sebaiknya gunakan fitur \"🔁 Mutasi Antar Kas\" agar tercatat sebagai pasangan " +
                "dan TIDAK terhitung sebagai pemasukan/pengeluaran operasional.\n\n" +
                "Tetap simpan sebagai transaksi biasa?"
            );
            if (!tetap) return;
        }
        setSaving(true);
        try {
            const cashFlowInput = {
                type: form.type,
                category: form.category,
                amount,
                description: form.keterangan,
                date: form.tanggal,
                bankAccount: form.kas,
                createdBy: user?.username || user?.name || "finance",
            };
            const savedCashFlow = await createCustomerPaymentCashFlow({
                ...cashFlowInput,
                accountId: bankAccounts.find((account) => account.name === form.kas)?.id ?? null,
                operatingUnit,
            });
            // Use the confirmed DB row immediately, even if realtime is disconnected.
            acceptCashFlow(savedCashFlow);
            setRecentCashFlowId(String(savedCashFlow.id));
            setFilterMonth(String(savedCashFlow.date).slice(0, 7));
            setSearchKeterangan("");
            setPage(1);

            if (isInvoiceIncome && selectedInvoice) {
                try {
                    const username = user?.username || user?.name || "finance";
                    const receiptId = await registerCustomerReceipt({
                        cashFlowId: savedCashFlow.id,
                        payerName: selectedInvoice.customer_name,
                        bankReference,
                        username,
                    });
                    const { allocatedAmount, remainingInvoice, receiptRemainder } = calculateInvoicePayment(
                        amount,
                        selectedInvoice.outstanding_amount,
                    );
                    await allocateCustomerReceipt({
                        receiptId,
                        invoiceKey: selectedInvoice.invoice_key,
                        invoiceNumber: selectedInvoice.invoice_number,
                        customerName: selectedInvoice.customer_name,
                        amount: allocatedAmount,
                        username,
                    });

                    setOpenInvoices((rows) => remainingInvoice <= 0
                        ? rows.filter((invoice) => invoice.invoice_key !== selectedInvoice.invoice_key)
                        : rows.map((invoice) => invoice.invoice_key === selectedInvoice.invoice_key
                            ? {
                                ...invoice,
                                allocated_amount: invoice.allocated_amount + allocatedAmount,
                                outstanding_amount: remainingInvoice,
                            }
                            : invoice));

                    if (remainingInvoice <= 0 && receiptRemainder <= 0) {
                        showToast(`✅ Invoice ${selectedInvoice.invoice_number} lunas dan pembayaran terhubung`);
                    } else if (remainingInvoice > 0) {
                        showToast(`✅ Pembayaran sebagian tercatat · sisa tagihan ${formatCurrency(remainingInvoice)}`);
                    } else {
                        showToast(`✅ Invoice lunas · kelebihan ${formatCurrency(receiptRemainder)} belum dialokasikan`);
                    }
                } catch (error) {
                    console.error("Rekonsiliasi otomatis gagal:", error);
                    alert("Uang masuk sudah tersimpan, tetapi pengaitan invoice gagal. Jangan input ulang transaksi agar tidak tercatat dua kali. Periksa di Keuangan dan atur status lunas melalui Tagihan bila pembayaran telah penuh.");
                }
            } else if (isInvoiceIncome) {
                showToast("✅ Uang masuk tersimpan. Status invoice dapat diatur di Tagihan.");
            } else {
                showToast("✅ Transaksi berhasil disimpan");
            }

            setForm((p) => ({ ...p, amount: "", keterangan: "" }));
            setInvoiceQuery("");
            setSelectedInvoiceKey("");
            setBankReference("");
        } catch (error) {
            const message = error instanceof Error ? error.message : "Kesalahan database";
            console.error("Simpan transaksi gagal:", error);
            alert(`Transaksi gagal disimpan.\n\n${message}`);
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (id: string) => {
        if (confirm("Apakah Anda yakin ingin menghapus transaksi ini?")) {
            try {
                await deleteCashFlow(id);
                await refreshFinance();
                showToast("✅ Transaksi, rekonsiliasi, dan jurnal terkait telah dihapus.");
            } catch (error) {
                const message = error instanceof Error ? error.message : "Penghapusan transaksi gagal.";
                showToast(`❌ ${message}`);
            }
        }
    };

    const handleSync = async () => {
        setSyncing(true);
        const summary = await syncAllBalances();
        setSyncing(false);
        const changed = summary.filter((s) => Math.abs(s.diff) > 0.01);
        if (changed.length === 0) {
            showToast("✅ Semua saldo sudah seimbang");
        } else {
            const detail = changed.map((s) => `${s.name}: ${s.diff > 0 ? "+" : ""}${formatCurrency(s.diff)}`).join(" · ");
            showToast(`✅ ${changed.length} akun disinkronkan — ${detail}`);
        }
    };

    const handleTransfer = (e: React.FormEvent) => {
        e.preventDefault();
        const amount = parseFloat(transfer.amount.replace(/[^0-9.]/g, "")) || 0;
        if (!transfer.from || !transfer.to || transfer.from === transfer.to || amount <= 0) {
            alert("Pilih kas sumber & tujuan yang berbeda dan jumlah > 0.");
            return;
        }
        const fromAcc = bankAccounts.find((b) => b.name === transfer.from);
        const toAcc = bankAccounts.find((b) => b.name === transfer.to);
        if (!fromAcc || !toAcc) { alert("Akun kas tidak ditemukan."); return; }
        addTransfer({
            fromAccountId: fromAcc.id,
            toAccountId: toAcc.id,
            amount,
            date: transfer.date,
            description: transfer.keterangan || `Mutasi ${transfer.from} → ${transfer.to}`,
            createdBy: "finance",
        });
        setTransfer((p) => ({ ...p, amount: "", keterangan: "" }));
        showToast("✅ Mutasi antar kas tercatat (pasangan masuk + keluar)");
    };

    const categoryOptions = form.type === "income" ? CATEGORIES_IN : CATEGORIES_OUT;

    // ── Edit Modal handlers ────────────────────────────────────
    const handleEditOpen = async (tx: CashFlow) => {
        try {
            if (await isCashFlowJournalLocked(tx.id)) {
                showToast("Transaksi sudah masuk jurnal terkunci dan tidak dapat diedit. Buat jurnal koreksi bila diperlukan.");
                return;
            }
        } catch { showToast("Gagal memeriksa status jurnal. Edit dibatalkan untuk keamanan."); return; }
        setEditingTx(tx);
        setEditForm({
            tanggal: tx.date,
            type: tx.type,
            category: tx.category,
            amount: String(tx.amount),
            kas: tx.bankAccount,
            keterangan: tx.description,
            isTest: tx.isTest,
            isAdjustment: tx.isAdjustment,
        });
    };

    const handleEditClose = () => {
        setEditingTx(null);
    };

    const handleEditSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!editingTx) return;

        const parsedAmount = parseFloat(editForm.amount.replace(/[^0-9.]/g, "")) || 0;
        if (parsedAmount <= 0) {
            alert("Jumlah harus lebih dari 0.");
            return;
        }

        setEditSaving(true);
        try {
        await updateCashFlow(editingTx.id, {
            date: editForm.tanggal,
            type: editForm.type,
            category: editForm.category,
            amount: parsedAmount,
            bankAccount: editForm.kas,
            description: editForm.keterangan,
            isTest: !!editForm.isTest,
            isAdjustment: !!editForm.isAdjustment,
        });
        setEditingTx(null);
        showToast("✅ Transaksi berhasil diperbarui");
        } catch (error) {
            alert(error instanceof Error ? error.message : "Transaksi gagal disimpan.");
        } finally {
            setEditSaving(false);
        }
    };

    const editCategoryOptions = editForm.type === "income" ? CATEGORIES_IN : CATEGORIES_OUT;

    return (
        <div className="page-content space-y-5">
            <div className="page-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                    <h1 className="page-title-h1">Keuangan</h1>
                    <p className="page-subtitle">Manajemen kas dan riwayat transaksi</p>
                </div>
                <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>

                    <Link href="/dashboard/pajak" className="btn btn-secondary" style={{fontSize:13,textDecoration:"none"}}>Akuntansi & Pajak</Link>
                    <button
                        onClick={handleSync}
                        disabled={syncing}
                        className="btn btn-secondary"
                        style={{ fontSize: 13, display: "flex", alignItems: "center", gap: 6 }}
                    >
                        {syncing ? "⌛ Menghitung..." : "🔄 Sinkronkan Saldo"}
                    </button>
                </div>
            </div>

            {/* Saldo Summary */}
            <div className="rgrid rgrid-4" style={{ gap: "0.875rem" }}>
                {bankAccounts.map((b) => (
                    <div key={b.id} className="stat-card">
                        <div style={{ fontSize: 11, fontWeight: 600, color: "#B89678", marginBottom: 4 }}>{b.name}</div>
                        <div style={{ fontSize: "1.15rem", fontWeight: 700, color: "var(--text-dark)" }}>{formatCurrency(computedFor(b.id))}</div>
                    </div>
                ))}
                <div className="stat-card" style={{ background: "var(--primary)", border: "1px solid var(--primary-dark)" }}>
                    <div style={{ fontSize: 11, fontWeight: 600, color: "rgba(255,255,255,0.75)", marginBottom: 4 }}>Total Saldo</div>
                    <div style={{ fontSize: "1.15rem", fontWeight: 700, color: "white" }}>{formatCurrency(netSaldo)}</div>
                </div>
            </div>

            {/* Panel Rekonsiliasi: input saldo riil → catat penyesuaian */}
            <ReconciliationPanel rows={recRows} onAdjust={addAdjustment} />

            {/* Mutasi Antar Kas (pasangan income+expense, total tetap balance) */}
            <div className="card">
                <div className="card-header">🔁 Mutasi Antar Kas</div>
                <div className="card-body">
                    <form onSubmit={handleTransfer}>
                        <div className="rform-transfer">
                            <div>
                                <label className="form-label">Dari Kas</label>
                                <select value={transfer.from} onChange={(e) => setTransfer((p) => ({ ...p, from: e.target.value }))} className="form-select" required>
                                    <option value="" disabled>Pilih kas…</option>
                                    {kasOptions.map((b) => <option key={b}>{b}</option>)}
                                </select>
                            </div>
                            <div>
                                <label className="form-label">Ke Kas</label>
                                <select value={transfer.to} onChange={(e) => setTransfer((p) => ({ ...p, to: e.target.value }))} className="form-select" required>
                                    <option value="" disabled>Pilih kas…</option>
                                    {kasOptions.map((b) => <option key={b}>{b}</option>)}
                                </select>
                            </div>
                            <div>
                                <label className="form-label">Jumlah (Rp)</label>
                                <input type="text" value={transfer.amount} onChange={(e) => setTransfer((p) => ({ ...p, amount: e.target.value }))} placeholder="500000" className="form-input" required />
                            </div>
                            <div>
                                <label className="form-label">Tanggal</label>
                                <input type="date" value={transfer.date} onChange={(e) => setTransfer((p) => ({ ...p, date: e.target.value }))} className="form-input" required />
                            </div>
                            <button type="submit" className="btn btn-secondary" style={{ padding: "0.625rem 1.25rem", whiteSpace: "nowrap" }}>🔁 Catat Mutasi</button>
                        </div>
                    </form>
                </div>
            </div>

            {/* Form Input */}
            <div className="card">
                <div className="card-header">Input Transaksi Keuangan</div>
                <div className="card-body">
                    <form onSubmit={handleSubmit}>
                        <div className="rform-4" style={{ marginBottom: "1rem" }}>
                            <div>
                                <label className="form-label">Tanggal</label>
                                <input type="date" value={form.tanggal} onChange={(e) => setForm((p) => ({ ...p, tanggal: e.target.value }))} className="form-input" required />
                            </div>
                            <div>
                                <label className="form-label">Tipe</label>
                                <select value={form.type} onChange={(e) => {
                                    setForm((p) => ({ ...p, type: e.target.value as "income" | "expense", category: e.target.value === "income" ? "Penerimaan Belum Teridentifikasi" : "Bahan Baku" }));
                                    setInvoiceQuery("");
                                    setSelectedInvoiceKey("");
                                }} className="form-select">
                                    <option value="income">Pemasukan</option>
                                    <option value="expense">Pengeluaran</option>
                                </select>
                            </div>
                            <div>
                                <label className="form-label">Kategori</label>
                                <select value={form.category} onChange={(e) => {
                                    setForm((p) => ({ ...p, category: e.target.value }));
                                    if (!["Pembayaran Invoice", "DP Invoice"].includes(e.target.value)) {
                                        setInvoiceQuery("");
                                        setSelectedInvoiceKey("");
                                    }
                                }} className="form-select">
                                    {categoryOptions.map((c) => <option key={c}>{c}</option>)}
                                </select>
                            </div>
                            <div>
                                <label className="form-label">Sumber / Tujuan Kas</label>
                                <select value={form.kas} onChange={(e) => setForm((p) => ({ ...p, kas: e.target.value }))} className="form-select">
                                    {kasOptions.map((b) => <option key={b}>{b}</option>)}
                                </select>
                            </div>
                        </div>

                        {isInvoiceIncome && (
                            <div style={{ marginBottom: "1rem", padding: "1rem", border: "1px solid #dfc6ad", borderRadius: 12, background: "#fffaf5" }}>
                                <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 10 }}>
                                    <div>
                                        <div style={{ fontWeight: 700, color: "var(--text-dark)" }}>Hubungkan ke tagihan</div>
                                        <div style={{ fontSize: 12, color: "#8A7B6E", marginTop: 2 }}>Opsional. Kosongkan jika nomor invoice belum diketahui; transaksi tetap dicatat di Keuangan.</div>
                                    </div>
                                    {selectedInvoice && (
                                        <span style={{ alignSelf: "flex-start", padding: "4px 9px", borderRadius: 999, background: "#dcfce7", color: "#15803d", fontSize: 11, fontWeight: 700 }}>Invoice dipilih</span>
                                    )}
                                </div>

                                <div className="rgrid rgrid-3" style={{ gap: "0.75rem", alignItems: "start" }}>
                                    <div style={{ position: "relative" }}>
                                        <label className="form-label">Nomor invoice / nama customer</label>
                                        <input
                                            type="text"
                                            value={invoiceQuery}
                                            onChange={(e) => {
                                                setInvoiceQuery(e.target.value);
                                                setSelectedInvoiceKey("");
                                                setShowInvoiceSuggestions(true);
                                            }}
                                            onFocus={() => setShowInvoiceSuggestions(true)}
                                            onBlur={() => setShowInvoiceSuggestions(false)}
                                            placeholder={loadingInvoices ? "Memuat invoice…" : "Cari semua nomor invoice atau customer…"}
                                            className="form-input"
                                            disabled={loadingInvoices}
                                            autoComplete="off"
                                        />
                                        {showInvoiceSuggestions && !loadingInvoices && invoiceSuggestions.length > 0 && (
                                            <div style={{ position: "absolute", zIndex: 30, left: 0, right: 0, top: "calc(100% + 4px)", maxHeight: 260, overflowY: "auto", background: "white", border: "1px solid #dfc6ad", borderRadius: 10, boxShadow: "0 12px 28px rgba(76,55,38,.14)" }}>
                                                {invoiceSuggestions.map((invoice) => (
                                                    <button
                                                        key={invoice.invoice_key}
                                                        type="button"
                                                        onMouseDown={(event) => event.preventDefault()}
                                                        onClick={() => chooseInvoice(invoice)}
                                                        style={{ width: "100%", display: "flex", justifyContent: "space-between", gap: 10, padding: "10px 12px", border: 0, borderBottom: "1px solid #f0e4d8", background: "white", textAlign: "left", cursor: "pointer" }}
                                                    >
                                                        <span>
                                                            <strong style={{ display: "block", color: "#3f342d" }}>{invoice.invoice_number || "Tanpa nomor"}</strong>
                                                            <span style={{ fontSize: 12, color: "#7c6d62" }}>{invoice.customer_name}</span>
                                                        </span>
                                                        <span style={{ color: "#9a6847", fontWeight: 700, whiteSpace: "nowrap", fontSize: 12 }}>{formatCurrency(invoice.outstanding_amount)}</span>
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                        {showInvoiceSuggestions && !loadingInvoices && !searchingInvoices && !!deferredInvoiceQuery && invoiceSuggestions.length === 0 && !invoiceLoadError && (
                                            <div style={{ marginTop: 5, color: "#8A7B6E", fontSize: 11 }}>Tidak ada invoice terbuka yang cocok.</div>
                                        )}
                                        {invoiceLoadError && <div style={{ marginTop: 5, color: "#b91c1c", fontSize: 11 }}>Gagal memuat invoice: {invoiceLoadError}</div>}
                                    </div>

                                    <div>
                                        <label className="form-label">Nama pemesan/customer</label>
                                        <input type="text" value={selectedInvoice?.customer_name ?? ""} placeholder="Terisi otomatis setelah invoice dipilih" className="form-input" readOnly />
                                    </div>

                                    <div>
                                        <label className="form-label">Referensi bukti/mutasi</label>
                                        <input type="text" value={bankReference} onChange={(e) => setBankReference(e.target.value)} placeholder="Opsional" className="form-input" />
                                    </div>
                                </div>

                                {selectedInvoice && (
                                    <div style={{ marginTop: 10, display: "flex", gap: 14, flexWrap: "wrap", padding: "9px 11px", borderRadius: 8, background: "#f4ece4", fontSize: 12, color: "#665447" }}>
                                        <span>Total: <strong>{formatCurrency(selectedInvoice.total_amount)}</strong></span>
                                        <span>Sudah dibayar: <strong>{formatCurrency(selectedInvoice.allocated_amount)}</strong></span>
                                        <span>Sisa tagihan: <strong style={{ color: "#b45309" }}>{formatCurrency(selectedInvoice.outstanding_amount)}</strong></span>
                                        {form.amount && formAmount > 0 && (
                                            <span style={{ marginLeft: "auto", fontWeight: 700, color: formAmount >= selectedInvoice.outstanding_amount ? "#15803d" : "#b45309" }}>
                                                {formAmount >= selectedInvoice.outstanding_amount ? "Akan ditandai lunas" : `Pembayaran sebagian · sisa ${formatCurrency(selectedInvoice.outstanding_amount - formAmount)}`}
                                            </span>
                                        )}
                                    </div>
                                )}
                            </div>
                        )}

                        <div className="rform-amount">
                            <div>
                                <label className="form-label">Jumlah (Rp)</label>
                                <input
                                    type="text"
                                    value={form.amount}
                                    onChange={(e) => setForm((p) => ({ ...p, amount: e.target.value }))}
                                    placeholder="500000"
                                    className="form-input"
                                    required
                                />
                            </div>
                            <div>
                                <label className="form-label">Keterangan</label>
                                <input
                                    type="text"
                                    value={form.keterangan}
                                    onChange={(e) => setForm((p) => ({ ...p, keterangan: e.target.value }))}
                                    placeholder="Keterangan transaksi..."
                                    className="form-input"
                                />
                                {(() => {
                                    const saran = suggestCategory(form.keterangan, form.type);
                                    if (!saran || saran === form.category) return null;
                                    return (
                                        <button
                                            type="button"
                                            onClick={() => setForm((p) => ({ ...p, category: saran }))}
                                            style={{ marginTop: 6, background: "#FEF9C3", color: "#A16207", border: "1px solid #FDE68A", borderRadius: 6, padding: "3px 8px", fontSize: 11, fontWeight: 600, cursor: "pointer" }}
                                        >
                                            💡 Saran kategori: <strong>{saran}</strong> — klik untuk pakai
                                        </button>
                                    );
                                })()}
                            </div>
                            <button type="submit" disabled={saving} className="btn btn-primary" style={{ padding: "0.625rem 1.5rem" }}>
                                {saving ? "Menyimpan..." : "💾 Simpan Transaksi"}
                            </button>
                        </div>
                    </form>
                </div>
            </div>

            {/* Riwayat Transaksi */}
            <div className="card">
                {financeError && <div role="alert" style={{ padding: 12, color: "#B91C1C", background: "#FEF2F2" }}>{financeError}</div>}
                <div className="card-header" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                        <span>Riwayat Transaksi</span>
                        <button className="btn btn-secondary" disabled={refreshingHistory} onClick={async () => {
                            setRefreshingHistory(true);
                            try { await refreshFinance(); } catch { /* Store displays the read error. */ }
                            finally { setRefreshingHistory(false); }
                        }}>{refreshingHistory ? "Memuat..." : "Muat ulang riwayat & saldo"}</button>
                        <div style={{ display: "flex", gap: "1rem", alignItems: "center", fontSize: 13, flexWrap: "wrap" }}>
                            <span style={{ color: "#B89678" }}>
                                Masuk: <strong style={{ color: "#10b981" }}>{formatCurrency(totalIn)}</strong> |
                                Keluar: <strong style={{ color: "#ef4444" }}>{formatCurrency(totalOut)}</strong>
                            </span>
                            <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12, color: "#8A7B6E", cursor: "pointer" }}>
                                <input type="checkbox" checked={showTest} onChange={(e) => { setShowTest(e.target.checked); setPage(1); }} />
                                Tampilkan entri uji/test
                            </label>
                            <select
                                className="form-select"
                                style={{ width: "auto", padding: "4px 8px", fontSize: 12 }}
                                value={filterMonth}
                                onChange={(e) => { setFilterMonth(e.target.value); setPage(1); }}
                            >
                                <option value="semua">Semua Periode</option>
                                {months.map((m) => (
                                    <option key={m} value={m}>{m}</option>
                                ))}
                            </select>
                        </div>
                    </div>
                    <div style={{ position: "relative" }}>
                        <span style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", fontSize: 14, pointerEvents: "none", opacity: 0.4 }}>🔍</span>
                        <input
                            type="text"
                            placeholder="Cari keterangan transaksi..."
                            value={searchKeterangan}
                            onChange={(e) => { setSearchKeterangan(e.target.value); setPage(1); }}
                            style={{ width: "100%", padding: "7px 32px 7px 32px", borderRadius: 8, border: "1.5px solid #e5e0d8", fontSize: 13, background: "#faf8f5", outline: "none", boxSizing: "border-box" as const }}
                            onFocus={(e) => (e.target.style.borderColor = "#B89678")}
                            onBlur={(e) => (e.target.style.borderColor = "#e5e0d8")}
                        />
                        {searchKeterangan && (
                            <button
                                onClick={() => setSearchKeterangan("")}
                                style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", cursor: "pointer", fontSize: 14, opacity: 0.5, padding: 2 }}
                            >✕</button>
                        )}
                    </div>
                </div>
                <div className="table-container">
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>Tanggal</th>
                                <th>Keterangan</th>
                                <th>Kategori</th>
                                <th>Sumber/Tujuan Kas</th>
                                <th>Tipe</th>
                                <th style={{ textAlign: "right" }}>Jumlah</th>
                                <th style={{ width: 80, textAlign: "center" }}>Aksi</th>
                            </tr>
                        </thead>
                        <tbody>
                            {pageRows.map((c) => (
                                <tr key={c.id}>
                                    <td style={{ fontSize: 13 }}>{formatDate(c.date)}</td>
                                    <td style={{ fontWeight: 500 }}>
                                        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                                            <span>{c.description}</span>
                                            {c.isTest && <span className="badge" style={{ background: "#FEF3C7", color: "#B45309", fontSize: 10 }}>TEST</span>}
                                            {c.isAdjustment && <span className="badge" style={{ background: "#E0E7FF", color: "#4338CA", fontSize: 10 }}>ADJ</span>}
                                            {isTransfer(c) && <span className="badge" style={{ background: "#DBEAFE", color: "#1D4ED8", fontSize: 10 }}>MUTASI</span>}
                                        </div>
                                    </td>
                                    <td>
                                        <span className="badge" style={{ background: "#FDF3E7", color: "#B89678" }}>{c.category}</span>
                                    </td>
                                    <td>{c.bankAccount}</td>
                                    <td>
                                        <span className={`badge ${c.type === "income" ? "status-siap_kirim" : "status-belum_produksi"}`} style={{ fontSize: 11 }}>
                                            {c.type === "income" ? "Pemasukan" : "Pengeluaran"}
                                        </span>
                                    </td>
                                    <td style={{ textAlign: "right", fontWeight: 600, color: c.type === "income" ? "#10b981" : "#ef4444" }}>
                                        {c.type === "income" ? "+" : "-"}{formatCurrency(c.amount)}
                                    </td>
                                    <td style={{ textAlign: "center", whiteSpace: "nowrap" }}>
                                        <button
                                            onClick={() => handleEditOpen(c)}
                                            className="btn btn-ghost"
                                            style={{ color: "#A67B5B", padding: 4 }}
                                            title="Edit Transaksi"
                                        >
                                            ✏️
                                        </button>
                                        <button
                                            onClick={() => handleDelete(c.id)}
                                            className="btn btn-ghost"
                                            style={{ color: "#ef4444", padding: 4 }}
                                            title="Hapus Transaksi"
                                        >
                                            🗑️
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                {/* Kontrol paginasi */}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 16px", borderTop: "1px solid #E6D5BE", fontSize: 12, color: "#8A7B6E", flexWrap: "wrap", gap: 8 }}>
                    <span>
                        Menampilkan {filtered.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} dari {filtered.length} transaksi
                    </span>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <button
                            onClick={() => setPage(Math.max(1, safePage - 1))}
                            disabled={safePage <= 1}
                            className="btn btn-secondary"
                            style={{ padding: "4px 12px", fontSize: 12, opacity: safePage <= 1 ? 0.5 : 1 }}
                        >‹ Sebelumnya</button>
                        <span style={{ fontWeight: 600, color: "#5C4033" }}>Hal. {safePage} / {totalPages}</span>
                        <button
                            onClick={() => setPage(Math.min(totalPages, safePage + 1))}
                            disabled={safePage >= totalPages}
                            className="btn btn-secondary"
                            style={{ padding: "4px 12px", fontSize: 12, opacity: safePage >= totalPages ? 0.5 : 1 }}
                        >Berikutnya ›</button>
                    </div>
                </div>
            </div>

            {/* ── Edit Modal ─────────────────────────────────────────── */}
            {editingTx && (
                <div
                    style={{
                        position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)",
                        zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center",
                        padding: "1rem",
                    }}
                    onClick={(e) => { if (e.target === e.currentTarget) handleEditClose(); }}
                >
                    <div style={{
                        background: "white", borderRadius: 12, width: "100%", maxWidth: 560,
                        boxShadow: "0 20px 60px rgba(0,0,0,0.2)",
                        border: "1px solid #E6D5BE",
                    }}>
                        {/* Modal Header */}
                        <div style={{
                            padding: "16px 20px", borderBottom: "1px solid #E6D5BE",
                            display: "flex", justifyContent: "space-between", alignItems: "center",
                            background: "#FDF8F3", borderRadius: "12px 12px 0 0",
                        }}>
                            <span style={{ fontWeight: 700, fontSize: 15, color: "#5C4033" }}>✏️ Edit Transaksi</span>
                            <button
                                onClick={handleEditClose}
                                style={{
                                    background: "none", border: "none", fontSize: 18,
                                    cursor: "pointer", color: "#B89678", lineHeight: 1,
                                }}
                            >
                                ×
                            </button>
                        </div>

                        {/* Modal Body */}
                        <form onSubmit={handleEditSubmit}>
                            <div style={{ padding: "20px" }}>
                                <div className="rgrid rgrid-half" style={{ marginBottom: "1rem" }}>
                                    <div>
                                        <label className="form-label">Tanggal</label>
                                        <input
                                            type="date"
                                            value={editForm.tanggal}
                                            onChange={(e) => setEditForm(p => ({ ...p, tanggal: e.target.value }))}
                                            className="form-input"
                                            required
                                        />
                                    </div>
                                    <div>
                                        <label className="form-label">Tipe</label>
                                        <select
                                            value={editForm.type}
                                            onChange={(e) => setEditForm(p => ({
                                                ...p,
                                                type: e.target.value as "income" | "expense",
                                                category: e.target.value === "income" ? CATEGORIES_IN[0] : CATEGORIES_OUT[0],
                                            }))}
                                            className="form-select"
                                        >
                                            <option value="income">Pemasukan</option>
                                            <option value="expense">Pengeluaran</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="form-label">Kategori</label>
                                        <select
                                            value={editForm.category}
                                            onChange={(e) => setEditForm(p => ({ ...p, category: e.target.value }))}
                                            className="form-select"
                                        >
                                            {editCategoryOptions.map((c) => <option key={c}>{c}</option>)}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="form-label">Sumber / Tujuan Kas</label>
                                        <select
                                            value={editForm.kas}
                                            onChange={(e) => setEditForm(p => ({ ...p, kas: e.target.value }))}
                                            className="form-select"
                                        >
                                            {kasOptions.map((b) => <option key={b}>{b}</option>)}
                                        </select>
                                    </div>
                                </div>
                                <div className="rgrid rgrid-half">
                                    <div>
                                        <label className="form-label">Jumlah (Rp)</label>
                                        <input
                                            type="text"
                                            value={editForm.amount}
                                            onChange={(e) => setEditForm(p => ({ ...p, amount: e.target.value }))}
                                            placeholder="500000"
                                            className="form-input"
                                            required
                                        />
                                    </div>
                                    <div>
                                        <label className="form-label">Keterangan</label>
                                        <input
                                            type="text"
                                            value={editForm.keterangan}
                                            onChange={(e) => setEditForm(p => ({ ...p, keterangan: e.target.value }))}
                                            placeholder="Keterangan transaksi..."
                                            className="form-input"
                                        />
                                    </div>
                                </div>
                                {/* Penanda non-riil (jangan hapus data — cukup di-flag) */}
                                <div style={{ display: "flex", gap: 20, marginTop: 14, fontSize: 13, color: "#6B5B4D" }}>
                                    <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                                        <input type="checkbox" checked={!!editForm.isTest} onChange={(e) => setEditForm(p => ({ ...p, isTest: e.target.checked }))} />
                                        Entri uji/test (dikecualikan dari laporan)
                                    </label>
                                    <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                                        <input type="checkbox" checked={!!editForm.isAdjustment} onChange={(e) => setEditForm(p => ({ ...p, isAdjustment: e.target.checked }))} />
                                        Penyesuaian (adjustment)
                                    </label>
                                </div>
                            </div>

                            {/* Modal Footer */}
                            <div style={{
                                padding: "14px 20px", borderTop: "1px solid #E6D5BE",
                                display: "flex", justifyContent: "flex-end", gap: 10,
                                background: "#FDF8F3", borderRadius: "0 0 12px 12px",
                            }}>
                                <button
                                    type="button"
                                    onClick={handleEditClose}
                                    className="btn btn-secondary"
                                    style={{ padding: "8px 20px" }}
                                >
                                    Batal
                                </button>
                                <button
                                    type="submit"
                                    disabled={editSaving}
                                    className="btn btn-primary"
                                    style={{ padding: "8px 20px" }}
                                >
                                    {editSaving ? "Menyimpan..." : "💾 Simpan Perubahan"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* ── Toast Notification ─────────────────────────────────── */}
            {toastMsg && (
                <div style={{
                    position: "fixed", bottom: 28, right: 28, zIndex: 2000,
                    background: "#DCFCE7", color: "#15803D", fontWeight: 600, fontSize: 13,
                    padding: "12px 20px", borderRadius: 10,
                    border: "1px solid #86EFAC",
                    boxShadow: "0 4px 16px rgba(0,0,0,0.12)",
                    animation: "fadeIn 0.2s ease",
                }}>
                    {toastMsg}
                </div>
            )}
        </div>
    );
}
