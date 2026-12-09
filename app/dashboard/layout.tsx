"use client";
import { useState, useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import { useAuth, getRoleDisplay } from "@/lib/auth";
import { useLicense } from "@/lib/license-store";
import { useWorkspace, getWorkspaceFromPath, type WorkspaceRole } from "@/lib/workspace-store";
import WorkspaceSwitcher from "@/components/layout/WorkspaceSwitcher";
import { PesananProvider } from "@/lib/pesanan-store";
import { SuratJalanProvider } from "@/lib/surat-jalan-store";
import { SJBahanProvider } from "@/lib/sj-bahan-store";
import { TagihanBahanProvider } from "@/lib/tagihan-bahan-store";
import { QuotationProvider } from "@/lib/quotation-store";
import { CrmProvider } from "@/lib/crm-store";
import { StoreProvider } from "@/lib/store";
import { KaryawanProvider } from "@/lib/karyawan-store";
import { AbsensiProvider } from "@/lib/absensi-store";
import NotificationSettings from "@/components/notifications/NotificationSettings";
import NotificationPanel from "@/components/NotificationPanel";
import { useNotifications } from "@/hooks/useNotifications";
import GlobalSearch, { type GlobalSearchMenuItem } from "@/components/layout/GlobalSearch";

const NAV_ITEMS = [
    {
        section: "Menu Utama",
        items: [
            { href: "/dashboard", label: "Dashboard", module: "dashboard", icon: HomeIcon },
            { href: "/dashboard/pesanan", label: "Input Pesanan", module: "pesanan", icon: ClipboardIcon },
            { href: "/dashboard/status-barang", label: "Status Barang", module: "status-barang", icon: PackageIcon },
            { href: "/dashboard/kalender", label: "Kalender Operasional", module: "any", icon: CalendarIcon },
        ],
    },
    {
        section: "Keuangan",
        items: [
            { href: "/dashboard/crm", label: "CRM Customer", module: "crm", icon: CustomerIcon },
            { href: "/dashboard/penawaran", label: "Penawaran", module: "keuangan", icon: PenawaranIcon },
            { href: "/dashboard/keuangan", label: "Keuangan", module: "keuangan", icon: WalletIcon },
            { href: "/dashboard/invoice", label: "Invoice", module: "keuangan", icon: InvoiceIcon },
            { href: "/dashboard/tagihan", label: "Tagihan", module: "keuangan", icon: TagihanIcon },
            { href: "/dashboard/tagihan-bahan", label: "Tagihan Bahan Baku", module: "keuangan", icon: BoxIcon },
            { href: "/dashboard/hpp", label: "HPP Barang", module: "pajak", icon: CalculatorIcon },
            { href: "/dashboard/laporan", label: "Laporan", module: "keuangan", icon: BarChartIcon },
            { href: "/dashboard/pajak", label: "Akuntansi & Pajak", module: "pajak", icon: CalculatorIcon },
        ],
    },
    {
        section: "Gudang & Produksi",
        items: [
            { href: "/dashboard/stok-bahan", label: "Stok Bahan", module: "stok-bahan", icon: BoxIcon },
            { href: "/dashboard/sj-bahan", label: "SJ Bahan Baku", module: "stok-bahan", icon: ColorPaletteIcon },
            { href: "/dashboard/produksi", label: "Alur Pesanan", module: "produksi", icon: FactoryIcon },
            { href: "/dashboard/print-po", label: "Print PO", module: "produksi", icon: PrinterIcon },
            { href: "/dashboard/surat-jalan", label: "Surat Jalan", module: "produksi", icon: TruckIcon },
        ],
    },
    {
        section: "SDM",
        items: [
            { href: "/dashboard/karyawan", label: "Karyawan", module: "keuangan", icon: KaryawanIcon },
            { href: "/dashboard/absensi", label: "Absensi", module: "admin-only", icon: AbsensiIcon },
            { href: "/dashboard/absensi/edit", label: "Edit Absen", module: "faisal-only", icon: EditAbsenIcon },
        ],
    },
    {
        section: "Administrasi",
        items: [
            { href: "/dashboard/admin/billing", label: "Admin Billing", module: "admin-only", icon: BillingIcon },
            { href: "/dashboard/akun", label: "Akun Saya", module: "any", icon: UserCircleIcon },
        ],
    },
];

const ALUCURV_NAV_ITEMS = [
    {
        section: "Menu Utama",
        items: [
            { href: "/dashboard/alucurv", label: "Dashboard", icon: HomeIcon },
            { href: "/dashboard/alucurv/order", label: "Order", icon: CartIcon },
        ],
    },
    {
        section: "Keuangan",
        items: [
            { href: "/dashboard/alucurv/penawaran", label: "Penawaran", icon: PenawaranIcon },
            { href: "/dashboard/alucurv/invoice", label: "Invoice", icon: InvoiceIcon },
            { href: "/dashboard/alucurv/keuangan", label: "Keuangan", icon: WalletIcon },
            { href: "/dashboard/alucurv/laporan", label: "Laporan", icon: BarChartIcon },
            { href: "/dashboard/alucurv/hpp", label: "Kalkulator HPP", icon: CalculatorIcon },
        ],
    },
    {
        section: "Gudang & Produksi",
        items: [
            { href: "/dashboard/alucurv/stok", label: "Stok Barang", icon: BoxIcon },
            { href: "/dashboard/alucurv/pengadaan", label: "Pengadaan Bahan Baku", icon: ShoppingBagIcon },
            { href: "/dashboard/alucurv/surat-jalan", label: "Surat Jalan", icon: TruckIcon },
            { href: "/dashboard/alucurv/bending", label: "Bending CV Toto", icon: WrenchIcon },
        ],
    },
    {
        section: "SDM",
        items: [
            { href: "/dashboard/alucurv/karyawan", label: "Karyawan", icon: KaryawanIcon },
            { href: "/dashboard/alucurv/absensi", label: "Absensi", icon: AbsensiIcon },
        ],
    },
    {
        section: "Administrasi",
        items: [
            { href: "/dashboard/alucurv/pengaturan", label: "Pengaturan", icon: SettingsIcon },
        ],
    },
];

// Seluruh menu Cabang memakai URL sendiri dan selalu menyaring data per unit.
// Susunannya mengikuti Toto Pusat agar operator tidak perlu belajar alur baru.
const SIDOARJO_NAV_ITEMS = [
    {
        section: "Menu Utama",
        items: [
            { href: "/dashboard/sidoarjo", label: "Dashboard Cabang", module: "dashboard", icon: HomeIcon },
            { href: "/dashboard/sidoarjo/pesanan", label: "Input Pesanan", module: "pesanan", icon: ClipboardIcon },
            { href: "/dashboard/sidoarjo/status-barang", label: "Status Barang", module: "status-barang", icon: PackageIcon },
            { href: "/dashboard/sidoarjo/kalender", label: "Kalender Operasional", module: "kalender", icon: CalendarIcon },
        ],
    },
    {
        section: "Keuangan",
        items: [
            { href: "/dashboard/sidoarjo/crm", label: "CRM Customer", module: "crm", icon: CustomerIcon },
            { href: "/dashboard/sidoarjo/penawaran", label: "Penawaran", module: "keuangan", icon: PenawaranIcon },
            { href: "/dashboard/sidoarjo/invoice", label: "Invoice", module: "keuangan", icon: InvoiceIcon },
            { href: "/dashboard/sidoarjo/tagihan", label: "Tagihan", module: "keuangan", icon: TagihanIcon },
            { href: "/dashboard/sidoarjo/tagihan-bahan", label: "Tagihan Bahan Baku", module: "keuangan", icon: BoxIcon },
            { href: "/dashboard/sidoarjo/hpp", label: "HPP Barang", module: "pajak", icon: CalculatorIcon },
            { href: "/dashboard/sidoarjo/laporan", label: "Laporan", module: "keuangan", icon: BarChartIcon },
            { href: "/dashboard/sidoarjo/keuangan", label: "Keuangan", module: "keuangan", icon: WalletIcon },
            { href: "/dashboard/sidoarjo/pajak", label: "Akuntansi & Pajak", module: "pajak", icon: CalculatorIcon },
        ],
    },
    {
        section: "Gudang & Produksi",
        items: [
            { href: "/dashboard/sidoarjo/stok-bahan", label: "Stok Bahan", module: "stok-bahan", icon: BoxIcon },
            { href: "/dashboard/sidoarjo/sj-bahan", label: "SJ Bahan Baku", module: "stok-bahan", icon: ColorPaletteIcon },
            { href: "/dashboard/sidoarjo/produksi", label: "Alur Pesanan", module: "produksi", icon: FactoryIcon },
            { href: "/dashboard/sidoarjo/print-po", label: "Print PO", module: "produksi", icon: PrinterIcon },
            { href: "/dashboard/sidoarjo/surat-jalan", label: "Surat Jalan", module: "produksi", icon: TruckIcon },
        ],
    },
    {
        section: "SDM",
        items: [
            { href: "/dashboard/sidoarjo/karyawan", label: "Karyawan", module: "karyawan", icon: KaryawanIcon },
            { href: "/dashboard/sidoarjo/absensi", label: "Absensi", module: "absensi", icon: AbsensiIcon },
            { href: "/dashboard/sidoarjo/absensi/edit", label: "Edit Absen", module: "absensi-edit", icon: EditAbsenIcon },
        ],
    },
    {
        section: "Administrasi",
        items: [
            { href: "/dashboard/sidoarjo/akun", label: "Akun Saya", module: "any", icon: UserCircleIcon },
        ],
    },
];

const SIDOARJO_ROLE_ACCESS: Record<WorkspaceRole, readonly string[]> = {
    owner: ["*"],
    manager: ["*"],
    // Finance mengikuti cakupan kerja finance Toto Pusat, tetapi tidak dapat
    // mengubah absensi manual cabang.
    finance: ["dashboard", "pesanan", "status-barang", "kalender", "crm", "keuangan", "pajak", "stok-bahan", "produksi", "karyawan", "absensi", "any"],
    sales: ["pesanan", "status-barang", "kalender", "crm", "any"],
    produksi: ["dashboard", "pesanan", "status-barang", "kalender", "stok-bahan", "produksi", "any"],
    barang: ["dashboard", "pesanan", "status-barang", "kalender", "stok-bahan", "produksi", "any"],
    finishing: ["status-barang", "produksi", "any"],
};

const GABUNGAN_NAV_ITEMS = [
    {
        section: "Gabungan",
        items: [
            { href: "/dashboard/gabungan", label: "Dashboard Gabungan", icon: GabunganIcon },
            { href: "/dashboard/gabungan/operasional", label: "Operasional", icon: FactoryIcon },
            { href: "/dashboard/gabungan/keuangan", label: "Keuangan & Saldo", icon: WalletIcon },
            { href: "/dashboard/gabungan/piutang", label: "Piutang & Tagihan", icon: InvoiceIcon },
        ],
    },
];

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
    const { user, logout, hasAccess } = useAuth();
    const { license } = useLicense();
    const { hasWorkspace, memberships, loading: workspaceLoading, canViewGabungan } = useWorkspace();
    const router = useRouter();
    const pathname = usePathname();
    const activeWorkspace = getWorkspaceFromPath(pathname);

    // <title> browser mengikuti brand aktif (Toto coklat / Alucurv tosca / Gabungan).
    useEffect(() => {
        if (activeWorkspace === "alucurv") document.title = "Alucurv — ERP";
        else if (activeWorkspace === "sidoarjo") document.title = "Toto Sidoarjo — ERP";
        else if (activeWorkspace === "gabungan") document.title = "Gabungan — Toto & Alucurv ERP";
        else document.title = "CV TOTO ALUMINIUM MANUFACTURE - Sistem Informasi Manufaktur";
    }, [activeWorkspace]);
    const [collapsed, setCollapsed] = useState(false);
    const [mobileOpen, setMobileOpen] = useState(false);
    const [notifOpen, setNotifOpen] = useState(false);
    const [notifPanelOpen, setNotifPanelOpen] = useState(false);
    const [showTrialModal, setShowTrialModal] = useState(false);
    const { notifications, unreadCount, loading: notifLoading, markAsRead, markAllRead } = useNotifications();
    const isAdmin = ["faisal", "vira", "riska", "toto", "fauzi", "yuni"].includes(user?.username || "");
    const isFinishing = user?.role === "finishing";
    // Fail-open: hanya blokir kalau memberships sudah pasti ke-fetch (>0 baris) dan
    // memang tidak ada baris 'toto' — kalau tabel belum ada/query gagal, memberships
    // tetap [] dan user TIDAK diblokir (perilaku lama tetap jalan, lihat workspace-store.tsx).
    // User cabang/alucurv tidak boleh jatuh ke halaman Toto Pusat hanya karena
    // membuka URL /dashboard. Fallback diturunkan dari membership yang benar.
    const hasTotoPusat = hasWorkspace("toto");
    const restrictedToNonPusat = memberships.length > 0 && !hasTotoPusat;
    const nonPusatHome = hasWorkspace("sidoarjo") ? "/dashboard/sidoarjo" : "/dashboard/alucurv";
    const hasActiveWorkspace = activeWorkspace === "gabungan"
        ? canViewGabungan
        : hasWorkspace(activeWorkspace);
    const sidoarjoRole = memberships.find((membership) => membership.workspace === "sidoarjo")?.role;
    const canShowSidoarjoItem = (item: (typeof SIDOARJO_NAV_ITEMS)[number]["items"][number]) => {
        if (!sidoarjoRole) return false;
        const allowed = SIDOARJO_ROLE_ACCESS[sidoarjoRole];
        return allowed.includes("*") || allowed.includes(item.module);
    };
    const activeSidoarjoItem = SIDOARJO_NAV_ITEMS
        .flatMap((group) => group.items)
        .filter((item) => pathname === item.href || (item.href !== "/dashboard/sidoarjo" && pathname.startsWith(`${item.href}/`)))
        .sort((a, b) => b.href.length - a.href.length)[0];
    const hasSidoarjoPageAccess = activeWorkspace !== "sidoarjo"
        || Boolean(activeSidoarjoItem && canShowSidoarjoItem(activeSidoarjoItem));

    useEffect(() => {
        if (!user) router.replace("/login");
        else if (isFinishing && pathname !== "/dashboard/produksi" && pathname !== "/dashboard/status-barang") {
            router.replace("/dashboard/produksi");
        } else if (!workspaceLoading && memberships.length > 0 && !hasActiveWorkspace) {
            // URL tidak boleh dipakai untuk berpindah ke data unit lain.
            // Pengaman ini melengkapi RLS; apabila membership belum tersedia
            // (mis. saat migrasi awal), perilaku lama tetap tidak terputus.
            router.replace(nonPusatHome);
        } else if (!workspaceLoading && activeWorkspace === "sidoarjo" && !hasSidoarjoPageAccess) {
            // Menyembunyikan menu saja tidak cukup: URL yang ditempel langsung
            // juga harus kembali ke dashboard cabang bila role tidak berhak.
            router.replace("/dashboard/sidoarjo");
        } else if (restrictedToNonPusat && !pathname.startsWith("/dashboard/alucurv") && !pathname.startsWith("/dashboard/sidoarjo") && !pathname.startsWith("/dashboard/gabungan")) {
            router.replace(nonPusatHome);
        } else if (!isFinishing && !restrictedToNonPusat && license && !license.is_setup_completed) {
            setShowTrialModal(true);
        }
    }, [user, router, license, isFinishing, restrictedToNonPusat, nonPusatHome, pathname, workspaceLoading, memberships.length, hasActiveWorkspace, activeWorkspace, hasSidoarjoPageAccess]);

    if (!user) return null;
    // Tahan render sampai redirect selesai agar tidak crash di provider
    if (isFinishing && pathname !== "/dashboard/produksi" && pathname !== "/dashboard/status-barang") return null;

    /* ── Layout khusus Operator Finishing: tanpa sidebar, tanpa header lengkap ── */
    if (isFinishing) {
        const handleLogout = () => { logout(); router.replace("/login"); };
        return (
            <PesananProvider>
                <div style={{ display: "flex", flexDirection: "column", height: "100vh", background: "#F8F4EF" }}>
                    {/* Mini header */}
                    <div style={{
                        display: "flex", alignItems: "center", justifyContent: "space-between",
                        padding: "10px 20px", background: "white",
                        borderBottom: "1px solid #E8DDD0", flexShrink: 0,
                    }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                            <div style={{
                                width: 32, height: 32, borderRadius: 8,
                                background: "#6B4423", display: "flex", alignItems: "center", justifyContent: "center",
                            }}>
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2">
                                    <path d="M9 11l3 3L22 4" /><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" />
                                </svg>
                            </div>
                            <div>
                                <div style={{ fontSize: 13, fontWeight: 800, color: "#3C2F2F" }}>Finishing</div>
                                <div style={{ fontSize: 11, color: "#B89678" }}>{user.name} · Operator Finishing</div>
                            </div>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <Link href="/dashboard/produksi" style={{ padding: "6px 10px", borderRadius: 8, border: "1px solid #E8DDD0", background: pathname === "/dashboard/produksi" ? "#6B4423" : "white", color: pathname === "/dashboard/produksi" ? "white" : "#5C4033", fontSize: 12, fontWeight: 700, textDecoration: "none" }}>
                                Alur Pesanan
                            </Link>
                            <Link href="/dashboard/status-barang" style={{ padding: "6px 10px", borderRadius: 8, border: "1px solid #E8DDD0", background: pathname === "/dashboard/status-barang" ? "#6B4423" : "white", color: pathname === "/dashboard/status-barang" ? "white" : "#5C4033", fontSize: 12, fontWeight: 700, textDecoration: "none" }}>
                                Status Barang
                            </Link>
                            <button onClick={handleLogout} style={{
                                display: "flex", alignItems: "center", gap: 6,
                                padding: "6px 14px", borderRadius: 8,
                                border: "1.5px solid #E8DDD0", background: "white",
                                fontSize: 12, color: "#8A7B6E", fontWeight: 600, cursor: "pointer",
                            }}>
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                    <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4" />
                                    <polyline points="16 17 21 12 16 7" />
                                    <line x1="21" y1="12" x2="9" y2="12" />
                                </svg>
                                Logout
                            </button>
                        </div>
                    </div>
                    <main style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
                        {children}
                    </main>
                </div>
            </PesananProvider>
        );
    }

    const handleLogout = () => {
        logout();
        router.replace("/login");
    };

    const containerClass = [
        "flex h-screen",
        collapsed ? "sidebar-collapsed" : "",
        mobileOpen ? "sidebar-open" : "",
        activeWorkspace === "alucurv" ? "workspace-alucurv" : "",
    ].filter(Boolean).join(" ");

    const isCockpit = pathname === "/dashboard/cockpit";
    const canShowTotoItem = (item: (typeof NAV_ITEMS)[number]["items"][number]) => {
        if (item.href === "/dashboard/absensi") return true;
        if (item.module === "faisal-only") return user?.username === "faisal";
        if (item.module === "admin-only") return isAdmin;
        if (item.module === "any") return true;
        return hasAccess(item.module);
    };
    const searchableMenuItems: GlobalSearchMenuItem[] = (
        activeWorkspace === "toto"
            ? NAV_ITEMS.flatMap((group) => group.items.filter(canShowTotoItem).map((item) => ({ href: item.href, label: item.label, section: group.section })))
            : (activeWorkspace === "alucurv" ? ALUCURV_NAV_ITEMS : activeWorkspace === "sidoarjo" ? SIDOARJO_NAV_ITEMS.map((group) => ({ ...group, items: group.items.filter(canShowSidoarjoItem) })) : GABUNGAN_NAV_ITEMS)
                .flatMap((group) => group.items.map((item) => ({ href: item.href, label: item.label, section: group.section })))
    );

    return (
        <StoreProvider key={`store-${activeWorkspace}`} operatingUnit={activeWorkspace === "sidoarjo" ? "toto_sidoarjo" : "toto_pusat"}>
        <KaryawanProvider key={`karyawan-${activeWorkspace}`} operatingUnit={activeWorkspace === "sidoarjo" ? "toto_sidoarjo" : "toto_pusat"}>
        <AbsensiProvider key={`absensi-${activeWorkspace}`} operatingUnit={activeWorkspace === "sidoarjo" ? "toto_sidoarjo" : activeWorkspace === "alucurv" ? "alucurv" : "toto_pusat"}>
        <PesananProvider key={`pesanan-${activeWorkspace}`} operatingUnit={activeWorkspace === "sidoarjo" ? "toto_sidoarjo" : "toto_pusat"}>
            <SuratJalanProvider key={`surat-jalan-${activeWorkspace}`} operatingUnit={activeWorkspace === "sidoarjo" ? "toto_sidoarjo" : "toto_pusat"}>
                <SJBahanProvider key={`sj-bahan-${activeWorkspace}`} operatingUnit={activeWorkspace === "sidoarjo" ? "toto_sidoarjo" : "toto_pusat"}>
                    <TagihanBahanProvider key={`tagihan-bahan-${activeWorkspace}`} operatingUnit={activeWorkspace === "sidoarjo" ? "toto_sidoarjo" : "toto_pusat"}>
                        <QuotationProvider key={`quotation-${activeWorkspace}`} operatingUnit={activeWorkspace === "sidoarjo" ? "toto_sidoarjo" : "toto_pusat"}>
                        <CrmProvider key={`crm-${activeWorkspace}`} operatingUnit={activeWorkspace === "sidoarjo" ? "toto_sidoarjo" : "toto_pusat"}>
                <div id="app-container" className={containerClass} style={{ background: isCockpit ? "#F5EBDD" : "var(--bg)" }}>
                    {/* Mobile Backdrop */}
                    <div id="sidebar-backdrop" onClick={() => setMobileOpen(false)} />

                    {/* ============ SIDEBAR ============ */}
                    <div id="sidebar">
                        <div className="brand">
                            <div className="flex-shrink-0 w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: "var(--primary)" }}>
                                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2">
                                    <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z" />
                                    <polyline points="9 22 9 12 15 12 15 22" />
                                </svg>
                            </div>
                            <span className="brand-text" style={{ fontSize: "0.95rem" }}>
                                {activeWorkspace === "alucurv" ? "ERP ALUCURV" : activeWorkspace === "sidoarjo" ? "ERP TOTO SIDOARJO" : "ERP TOTO"}
                            </span>
                        </div>
                        <div className="sidebar-text" style={{ padding: "0 12px" }}>
                            <WorkspaceSwitcher />
                        </div>

                        <div className="sidebar-content">
                            {activeWorkspace === "toto" && NAV_ITEMS.map((group) => {
                                const visibleItems = group.items.filter(canShowTotoItem);
                                if (visibleItems.length === 0) return null;
                                return (
                                    <div key={group.section}>
                                        <div className="section-label">{group.section}</div>
                                        {visibleItems.map((item) => {
                                            const isActive = pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(item.href));
                                            const Icon = item.icon;
                                            return (
                                                <Link key={item.href} href={item.href} className={`sidebar-link ${isActive ? "active" : ""}`} onClick={() => setMobileOpen(false)}>
                                                    <Icon size={18} />
                                                    <span className="sidebar-text">{item.label}</span>
                                                </Link>
                                            );
                                        })}
                                    </div>
                                );
                            })}
                            {activeWorkspace !== "toto" && (activeWorkspace === "alucurv" ? ALUCURV_NAV_ITEMS : activeWorkspace === "sidoarjo" ? SIDOARJO_NAV_ITEMS.map((group) => ({ ...group, items: group.items.filter(canShowSidoarjoItem) })) : GABUNGAN_NAV_ITEMS).map((group) => (
                                group.items.length > 0 &&
                                <div key={group.section}>
                                    <div className="section-label">{group.section}</div>
                                    {group.items.map((item) => {
                                        const isActive = pathname === item.href || (item.href !== "/dashboard/alucurv" && item.href !== "/dashboard/gabungan" && pathname.startsWith(item.href));
                                        const Icon = item.icon;
                                        return (
                                            <Link key={item.href} href={item.href} className={`sidebar-link ${isActive ? "active" : ""}`} onClick={() => setMobileOpen(false)}>
                                                <Icon size={18} />
                                                <span className="sidebar-text">{item.label}</span>
                                            </Link>
                                        );
                                    })}
                                </div>
                            ))}
                        </div>

                        <div className="sidebar-footer">
                            {!collapsed && (
                                <div className="text-xs mb-2 px-1 truncate flex items-center gap-2" style={{ color: "var(--text-med)" }}>
                                    <div className="w-6 h-6 rounded-full overflow-hidden flex-shrink-0 bg-slate-200">
                                        {user?.avatar ? <img src={user.avatar} alt="P" className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center bg-primary text-white text-[10px]">{user?.name?.[0].toUpperCase()}</div>}
                                    </div>
                                    <div className="min-w-0">
                                        <div className="font-semibold truncate" style={{ color: "var(--text-dark)" }}>{user.name}</div>
                                        <div className="opacity-80 truncate">{getRoleDisplay(user)}</div>
                                    </div>
                                </div>
                            )}
                            <button onClick={handleLogout} title="Logout">
                                <svg className="w-4 h-4 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" /></svg>
                                <span className="sidebar-text">Logout</span>
                            </button>
                        </div>
                    </div>

                    {/* ============ MAIN CONTENT ============ */}
                    <div id="main-content-wrapper">
                        {/* Header — di Cockpit hanya tampil pada layar sempit
                            (tanpa ini, mobile tidak punya tombol buka sidebar). */}
                        <header className={isCockpit ? "cockpit-header-mobile-only" : undefined}>
                                <div className="header-content">
                                    <div className="flex items-center gap-3">
                                        <button
                                            className="sidebar-toggle"
                                            onClick={() => {
                                                if (window.innerWidth < 1025) {
                                                    setMobileOpen(!mobileOpen);
                                                } else {
                                                    setCollapsed(!collapsed);
                                                }
                                            }}
                                            title="Toggle Sidebar"
                                        >
                                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                <line x1="3" y1="6" x2="21" y2="6" />
                                                <line x1="3" y1="12" x2="21" y2="12" />
                                                <line x1="3" y1="18" x2="21" y2="18" />
                                            </svg>
                                        </button>
                                        <span className="page-title">
                                            {(activeWorkspace === "toto" ? NAV_ITEMS : activeWorkspace === "alucurv" ? ALUCURV_NAV_ITEMS : activeWorkspace === "sidoarjo" ? SIDOARJO_NAV_ITEMS : GABUNGAN_NAV_ITEMS)
                                                .flatMap((g) => g.items)
                                                .find((it) => pathname === it.href || (it.href !== "/dashboard" && it.href !== "/dashboard/alucurv" && it.href !== "/dashboard/gabungan" && pathname.startsWith(it.href)))
                                                ?.label ?? "Dashboard"}
                                        </span>
                                    </div>

                                    <div className="flex items-center gap-3">
                                        <GlobalSearch menuItems={searchableMenuItems} workspace={activeWorkspace} />

                                        {/* Notification Bell */}
                                        <button
                                            onClick={() => setNotifPanelOpen(true)}
                                            className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-slate-100 transition-colors text-primary relative"
                                            title="Notifikasi"
                                        >
                                            <BellIcon size={20} />
                                            {unreadCount > 0 && (
                                                <span style={{
                                                    position: "absolute", top: 4, right: 4,
                                                    background: "#EF4444", color: "white",
                                                    borderRadius: 99, fontSize: 9, fontWeight: 700,
                                                    minWidth: 16, height: 16, lineHeight: "16px",
                                                    textAlign: "center", padding: "0 3px",
                                                    border: "1.5px solid white",
                                                }}>
                                                    {unreadCount > 99 ? "99+" : unreadCount}
                                                </span>
                                            )}
                                        </button>

                                        <div className="text-right hidden sm:block">
                                            <div className="text-sm font-semibold">{user.name}</div>
                                            <div className="text-xs opacity-80">{getRoleDisplay(user)}</div>
                                        </div>
                                        <div
                                            className="w-9 h-9 rounded-full overflow-hidden flex items-center justify-center font-bold text-sm bg-slate-200 border-2 border-white/20"
                                        >
                                            {user?.avatar ? (
                                                <img src={user.avatar} alt="P" className="w-full h-full object-cover" />
                                            ) : (
                                                <div className="w-full h-full flex items-center justify-center bg-primary text-white">
                                                    {user.name[0].toUpperCase()}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                        </header>

                        {/* Page content */}
                        <main style={{ flex: 1, display: "flex", flexDirection: "column", overflowX: "hidden", background: isCockpit ? "#F5EBDD" : "var(--bg)" }}>
                            {/* Trial Banner */}
                            {!restrictedToNonPusat && license && !license.is_setup_completed && !isCockpit && (
                                <div style={{ background: "linear-gradient(90deg, #FFFBEB 0%, #FEF3C7 100%)", borderBottom: "1px solid #FDE68A", padding: "10px 20px", display: "flex", alignItems: "center", justifyContent: "center", gap: "10px", fontSize: "13px", color: "#92400E", fontWeight: 500 }}>
                                    <span style={{ fontSize: "16px" }}>✨</span><span>Aplikasi dalam masa <strong>Free Trial</strong> sampai <strong>25 April 2026</strong>. Silakan lakukan aktivasi untuk akses penuh.</span>
                                    <Link href="/dashboard/admin/billing" style={{ marginLeft: "10px", padding: "4px 12px", background: "#B45309", color: "white", borderRadius: "6px", textDecoration: "none", fontSize: "11px", fontWeight: 700 }}>AKTIVASI</Link>
                                </div>
                            )}
                            {children}
                        </main>
                    </div>

                    {showTrialModal && license && !license.is_setup_completed && (
                        <div className="modal-overlay z-[9999]" style={{ position:'fixed', top:0, left:0, right:0, bottom:0, display:'flex', alignItems:'center', justifyContent:'center', padding:'2rem', backgroundColor:'rgba(0,0,0,0.6)', backdropFilter:'blur(4px)', fontFamily:'system-ui,-apple-system,sans-serif' }}>
                            <div style={{ display:'flex', flexDirection:'row', borderRadius:'16px', overflow:'hidden', width:'680px', maxWidth:'100%', boxShadow:'0 8px 32px rgba(0,0,0,0.18)', backgroundColor:'#FFFFFF' }}>
                                <div style={{ width:'42%', backgroundColor:'#3B1F0F', padding:'32px', color:'white', display:'flex', flexDirection:'column', justifyContent:'space-between', minHeight:'320px', boxSizing:'border-box' }}>
                                    <div><div style={{ fontSize:'10px', fontWeight:600, letterSpacing:'0.12em', background:'rgba(255,255,255,0.15)', borderRadius:'4px', padding:'4px 10px', display:'inline-block', marginBottom:'20px' }}>MASA TRIAL</div><div style={{ fontSize:'26px', fontWeight:700, lineHeight:1.25, margin:0, padding:0, marginBottom:'6px' }}>Sistem ERP<br/>Toto Official</div><div style={{ fontSize:'10px', fontWeight:500, letterSpacing:'0.1em', color:'rgba(255,255,255,0.5)', marginBottom:'32px' }}>ENTERPRISE EDITION V2.4</div><div style={{ borderTop:'1px solid rgba(255,255,255,0.15)', paddingTop:'20px' }}><div style={{ fontSize:'10px', color:'rgba(255,255,255,0.5)', letterSpacing:'0.08em', marginBottom:'4px' }}>BERAKHIR PADA</div><div style={{ fontSize:'28px', fontWeight:700, letterSpacing:'-0.5px', margin:0, padding:0 }}>25 April 2026</div></div></div>
                                    <div style={{ background:'#D97B2A', borderRadius:'20px', padding:'6px 14px', fontSize:'12px', fontWeight:600, marginTop:'20px', display:'inline-flex', alignItems:'center', gap:'6px', width:'fit-content' }}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg><span>{(() => { const targetDate = new Date(2026, 3, 25); targetDate.setHours(0, 0, 0, 0); const today = new Date(); today.setHours(0, 0, 0, 0); const diffTime = targetDate.getTime() - today.getTime(); const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24)); if (diffDays > 0) return `${diffDays} Hari Tersisa`; if (diffDays === 0) return 'Berakhir Hari Ini'; return 'Masa Trial Berakhir'; })()}</span></div>
                                </div>
                                <div style={{ width:'58%', background:'#FFFFFF', padding:'28px 28px 24px 28px', display:'flex', flexDirection:'column', justifyContent:'space-between', boxSizing:'border-box' }}>
                                    <div><div style={{ fontSize:'18px', fontWeight:700, color:'#1A1A1A', marginBottom:'6px', lineHeight:1.3 }}>Buka Potensi Penuh Bisnis Anda</div><div style={{ fontSize:'12.5px', color:'#666', lineHeight:1.6, marginBottom:'18px' }}>Jangan biarkan operasional Anda terhenti. Tingkatkan ke <strong style={{ color:'#3B1F0F' }}>Enterprise</strong> untuk terus menikmati kemudahan pengelolaan sistem.</div><div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'14px' }}><div style={{ display:'flex', gap:'10px', alignItems:'flex-start' }}><div style={{ width:'34px', height:'34px', borderRadius:'50%', background:'#F5EFE8', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8B5E3C" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg></div><div><div style={{ fontSize:'12.5px', fontWeight:600, color:'#1A1A1A', lineHeight:1.4 }}>Akses Tak Terbatas</div><div style={{ fontSize:'11.5px', color:'#888', lineHeight:1.4 }}>Kolaborasi seluruh tim tanpa batas.</div></div></div><div style={{ display:'flex', gap:'10px', alignItems:'flex-start' }}><div style={{ width:'34px', height:'34px', borderRadius:'50%', background:'#F5EFE8', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8B5E3C" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M12 12v9"/><path d="m16 16-4-4-4 4"/></svg></div><div><div style={{ fontSize:'12.5px', fontWeight:600, color:'#1A1A1A', lineHeight:1.4 }}>Backup Cloud</div><div style={{ fontSize:'11.5px', color:'#888', lineHeight:1.4 }}>Data aman otomatis.</div></div></div><div style={{ display:'flex', gap:'10px', alignItems:'flex-start' }}><div style={{ width:'34px', height:'34px', borderRadius:'50%', background:'#F5EFE8', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8B5E3C" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg></div><div><div style={{ fontSize:'12.5px', fontWeight:600, color:'#1A1A1A', lineHeight:1.4 }}>Prioritas Support</div><div style={{ fontSize:'11.5px', color:'#888', lineHeight:1.4 }}>Bantuan teknis 24/7.</div></div></div><div style={{ display:'flex', gap:'10px', alignItems:'flex-start' }}><div style={{ width:'34px', height:'34px', borderRadius:'50%', background:'#F5EFE8', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8B5E3C" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg></div><div><div style={{ fontSize:'12.5px', fontWeight:600, color:'#1A1A1A', lineHeight:1.4 }}>Audit Log & Security</div><div style={{ fontSize:'11.5px', color:'#888', lineHeight:1.4 }}>Keamanan tingkat tinggi.</div></div></div></div></div>
                                    <div style={{ marginTop:'22px', display:'flex', gap:'12px', alignItems:'center' }}>{isAdmin ? (<><button onClick={() => { setShowTrialModal(false); router.push("/dashboard/admin/billing"); }} style={{ background:'#3B1F0F', color:'white', borderRadius:'8px', padding:'10px 22px', fontSize:'12.5px', fontWeight:600, letterSpacing:'0.05em', border:'none', cursor:'pointer', fontFamily:'inherit' }}>AKTIVASI SEKARANG</button><button onClick={() => setShowTrialModal(false)} style={{ background:'transparent', color:'#888', fontSize:'12.5px', border:'none', cursor:'pointer', padding:'10px 8px', fontFamily:'inherit' }}>TUTUP (SAYA PAHAM)</button></>) : (<button onClick={() => setShowTrialModal(false)} style={{ background:'#3B1F0F', color:'white', borderRadius:'8px', padding:'10px 22px', fontSize:'12.5px', fontWeight:600, letterSpacing:'0.05em', border:'none', cursor:'pointer', fontFamily:'inherit', width:'100%' }}>SAYA MENGERTI</button>)}</div>
                                </div>
                            </div>
                        </div>
                    )}
                    <NotificationPanel
                        isOpen={notifPanelOpen}
                        onClose={() => setNotifPanelOpen(false)}
                        onOpenSettings={() => { setNotifPanelOpen(false); setNotifOpen(true); }}
                        notifications={notifications}
                        loading={notifLoading}
                        markAsRead={markAsRead}
                        markAllRead={markAllRead}
                    />
                    <NotificationSettings isOpen={notifOpen} onClose={() => setNotifOpen(false)} />

                </div>
                        </CrmProvider>
                        </QuotationProvider>
                    </TagihanBahanProvider>
                </SJBahanProvider>
            </SuratJalanProvider>
        </PesananProvider>
        </AbsensiProvider>
        </KaryawanProvider>
        </StoreProvider>
    );
}

function HomeIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z" /><polyline points="9 22 9 12 15 12 15 22" /></svg> ); }
function ClipboardIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 4h2a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h2" /><rect x="8" y="2" width="8" height="4" rx="1" ry="1" /></svg> ); }
function PackageIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="16.5" y1="9.4" x2="7.5" y2="4.21" /><path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 002 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z" /><polyline points="3.27 6.96 12 12.01 20.73 6.96" /><line x1="12" y1="22.08" x2="12" y2="12" /></svg> ); }
function WalletIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 12V8H6a2 2 0 01-2-2c0-1.1.9-2 2-2h12v4" /><path d="M4 6v12c0 1.1.9 2 2 2h14v-4" /><path d="M18 12a2 2 0 000 4h4v-4z" /></svg> ); }
function BoxIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 002 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z" /></svg> ); }
function FactoryIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 20a2 2 0 002 2h16a2 2 0 002-2V8l-7 5V8l-7 5V4a2 2 0 00-2-2H4a2 2 0 00-2 2z" /></svg> ); }
function PrinterIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 6 2 18 2 18 9" /><path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2" /><rect x="6" y="14" width="12" height="8" /></svg> ); }
function InvoiceIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" /><polyline points="10 9 9 9 8 9" /></svg> ); }
function TruckIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="3" width="15" height="13" /><polygon points="16 8 20 8 23 11 23 16 16 16 16 8" /><circle cx="5.5" cy="18.5" r="2.5" /><circle cx="18.5" cy="18.5" r="2.5" /></svg> ); }
function TagihanIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg> ); }
function KaryawanIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 00-3-3.87" /><path d="M16 3.13a4 4 0 010 7.75" /></svg> ); }
function AbsensiIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /><polyline points="9 16 11 18 15 14" /></svg> ); }
function CalendarIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="17" rx="2" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /><path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01" /></svg> ); }
function EditAbsenIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg> ); }
function ColorPaletteIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor" /><circle cx="17.5" cy="10.5" r=".5" fill="currentColor" /><circle cx="8.5" cy="7.5" r=".5" fill="currentColor" /><circle cx="6.5" cy="12.5" r=".5" fill="currentColor" /><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 011.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" /></svg> ); }
function BillingIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="4" width="20" height="16" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /><line x1="7" y1="15" x2="7.01" y2="15" /><line x1="11" y1="15" x2="11.01" y2="15" /></svg> ); }
function UserCircleIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 21v-2a4 4 0 00-4-4H9a4 4 0 00-4 4v2" /><circle cx="12" cy="7" r="4" /></svg> ); }
function BellIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 01-3.46 0" /></svg> ); }
function CustomerIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 00-3-3.87" /><path d="M16 3.13a4 4 0 010 7.75" /></svg> ); }
function PenawaranIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" /><polyline points="14 2 14 8 20 8" /><path d="M16 13H8" /><path d="M16 17H8" /><path d="M10 9H9H8" /><path d="M12 2v6" /></svg> ); }
function BarChartIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="20" x2="18" y2="10" /><line x1="12" y1="20" x2="12" y2="4" /><line x1="6" y1="20" x2="6" y2="14" /><line x1="3" y1="20" x2="21" y2="20" /></svg> ); }
function GabunganIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="8" cy="12" r="5" /><circle cx="16" cy="12" r="5" /></svg> ); }
function CartIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="21" r="1" /><circle cx="20" cy="21" r="1" /><path d="M1 1h4l2.68 13.39a2 2 0 002 1.61h9.72a2 2 0 002-1.61L23 6H6" /></svg> ); }
function CalculatorIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="2" width="16" height="20" rx="2" /><line x1="8" y1="6" x2="16" y2="6" /><line x1="8" y1="11" x2="8" y2="11.01" /><line x1="12" y1="11" x2="12" y2="11.01" /><line x1="16" y1="11" x2="16" y2="11.01" /><line x1="8" y1="15" x2="8" y2="15.01" /><line x1="12" y1="15" x2="12" y2="15.01" /><line x1="16" y1="15" x2="16" y2="17" /><line x1="8" y1="19" x2="12" y2="19" /></svg> ); }
function ShoppingBagIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z" /><line x1="3" y1="6" x2="21" y2="6" /><path d="M16 10a4 4 0 01-8 0" /></svg> ); }
function WrenchIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14.7 6.3a4 4 0 10-5.4 5.4L2 19l3 3 7.3-7.3a4 4 0 005.4-5.4l-2.8 2.8-2-2z" /></svg> ); }
function SettingsIcon({ size = 18 }: { size?: number }) { return ( <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06A1.65 1.65 0 004.6 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06A1.65 1.65 0 009 4.6a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09A1.65 1.65 0 0015 4.6a1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z" /></svg> ); }
