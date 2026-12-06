import { FormEvent, useMemo, useState } from "react";
import { loadHardwareSettings, printBrowserZReport } from "./hardware";
import {
  supabaseRequest,
  type AccountGroupType,
  type ChartAccount,
  type JournalVoucher,
  type Role,
  type StaffPermissions,
  type ZReport,
} from "./api";

export type ReportProduct = {
  id: string;
  barcode: string;
  name: string;
  category: string;
  type: "variant" | "quantity";
  size?: string;
  color?: string;
  unit?: string;
  supplierItemcode?: string;
  quantity: number;
  lowAt: number;
  cost?: number;
  price: number;
  merchantId?: string;
};

export type ReportSale = {
  id: string;
  at: string;
  cashier: string;
  method: string;
  emirate?: string;
  subtotal: number;
  discount: number;
  total: number;
  profit?: number;
  vatAmount?: number;
  customerName?: string;
  customerAddress?: string;
  customerTrn?: string;
  customerPhone?: string;
  paymentStatus?: string;
  items: { productId: string; name: string; quantity: number; price: number }[];
};

export type ReportMerchant = {
  id: string;
  name: string;
  contact: string;
  phone: string;
  trn?: string;
  address?: string;
  paymentTerms?: string;
  balance: number;
  paid: number;
};

export type ReportHistory = {
  id: string;
  at: string;
  type: string;
  title: string;
  detail: string;
  actor?: string;
  amount?: number;
};

export type ReportExpense = {
  id: string;
  date: string;
  dueDate?: string;
  description: string;
  category: string;
  merchant: string;
  amount: number;
  vatAmount?: number;
  method: "Cash" | "Card" | "Bank transfer";
  classification: "operating" | "asset";
  expenseType?: "direct" | "indirect" | "rent_hold" | "asset";
  receiptNumber?: string;
  notes?: string;
  status: "approved" | "pending";
  createdBy: string;
  createdAt: string;
};

export type ReportState = {
  products: ReportProduct[];
  sales: ReportSale[];
  merchants: ReportMerchant[];
  history: ReportHistory[];
  expenses: ReportExpense[];
  zReports?: ZReport[];
  accounts?: ChartAccount[];
  journalVouchers?: JournalVoucher[];
};

type ReportId =
  | "pnl"
  | "pnl_compare"
  | "balance_sheet"
  | "trial_balance"
  | "coa_vouchers"
  | "purchase_report"
  | "sales_gp_report"
  | "stock_summary"
  | "vat_summary"
  | "z_reports"
  | "customer_sales"
  | "supplier_balances"
  | "cash_flow"
  | "audit_log";

type VatRateConfig = {
  code: string;
  label: string;
  emirate?: string;
  rate: number;
  enabled: boolean;
};

const VAT_STORAGE_KEY = "mewi-uae-vat-rates";
const FAV_STORAGE_KEY = "mewi-favorite-reports";

const DEFAULT_VAT_RATES: VatRateConfig[] = [
  { code: "EX", label: "EX Exempt", rate: 0, enabled: false },
  { code: "IG", label: "IG Intra GCC", rate: 0, enabled: false },
  {
    code: "SR-AJM",
    label: "SR Standard Rated (AJM)",
    emirate: "Ajman",
    rate: 5,
    enabled: false,
  },
  {
    code: "SR-AUH",
    label: "SR Standard Rated (AUH)",
    emirate: "Abu Dhabi",
    rate: 5,
    enabled: true,
  },
  {
    code: "SR-DXB",
    label: "SR Standard Rated (DXB)",
    emirate: "Dubai",
    rate: 5,
    enabled: true,
  },
  {
    code: "SR-FUJ",
    label: "SR Standard Rated (FUJ)",
    emirate: "Fujairah",
    rate: 5,
    enabled: false,
  },
  {
    code: "SR-RAK",
    label: "SR Standard Rated (RAK)",
    emirate: "Ras Al Khaimah",
    rate: 5,
    enabled: false,
  },
  {
    code: "SR-SHJ",
    label: "SR Standard Rated (SHJ)",
    emirate: "Sharjah",
    rate: 5,
    enabled: true,
  },
  {
    code: "SR-UAQ",
    label: "SR Standard Rated (UAQ)",
    emirate: "Umm Al Quwain",
    rate: 5,
    enabled: false,
  },
  { code: "ZR", label: "ZR Zero Rated", rate: 0, enabled: true },
];

const DEFAULT_FAVORITES: ReportId[] = [
  "pnl",
  "balance_sheet",
  "vat_summary",
  "purchase_report",
  "sales_gp_report",
];

type ReportMeta = {
  id: ReportId;
  title: string;
  section: string;
  keywords: string;
};

const ALL_REPORTS: ReportMeta[] = [
  {
    id: "pnl",
    title: "Profit and Loss",
    section: "Business overview",
    keywords:
      "income statement trading direct indirect expenses gross net profit",
  },
  {
    id: "pnl_compare",
    title: "Profit and Loss Comparison",
    section: "Business overview",
    keywords: "comparative prior period variance percentage",
  },
  {
    id: "balance_sheet",
    title: "Balance Sheet (Assets = Liabilities + Capital)",
    section: "Business overview",
    keywords: "assets cash bank stock rent hold capital liabilities tally",
  },
  {
    id: "trial_balance",
    title: "Trial Balance",
    section: "For my accountant",
    keywords: "debit credit ledger balances tally",
  },
  {
    id: "coa_vouchers",
    title: "Chart of Accounts & Vouchers (Capital / Rent / Payments)",
    section: "For my accountant",
    keywords:
      "accounts ledger journal voucher initial capital rent hold drawings",
  },
  {
    id: "cash_flow",
    title: "Statement of Cash Flows",
    section: "Business overview",
    keywords: "operating investing financing cash bank movement",
  },
  {
    id: "purchase_report",
    title: "Purchase Report (Itemized Receiving)",
    section: "Inventory & Trading",
    keywords: "barcode name qty unit rate amt buying stock in",
  },
  {
    id: "sales_gp_report",
    title: "Sales Report (Itemized Margin & GP %)",
    section: "Inventory & Trading",
    keywords:
      "barcode supplier itemcode rate amount cost margin gp on sales cost",
  },
  {
    id: "stock_summary",
    title: "Stock Summary & Physical Inventory Worksheet",
    section: "Inventory & Trading",
    keywords: "ias 2 valuation closing stock low dead count sheet",
  },
  {
    id: "vat_summary",
    title: "UAE VAT Summary & Detail by Emirate",
    section: "Sales tax (UAE FTA)",
    keywords:
      "dubai abu dhabi sharjah ajman uaq rak fujairah output input vat return",
  },
  {
    id: "z_reports",
    title: "Z-Reports & Daily Cash/Card Settlements",
    section: "Sales tax (UAE FTA)",
    keywords: "end of day shift closeout drawer variance register",
  },
  {
    id: "customer_sales",
    title: "Sales by Customer & Open Invoices",
    section: "Sales and customers",
    keywords: "b2b trn customer balance receivable",
  },
  {
    id: "supplier_balances",
    title: "Supplier Balance Summary & Unpaid Bills",
    section: "Expenses and suppliers",
    keywords: "merchants accounts payable sundry creditors",
  },
  {
    id: "audit_log",
    title: "Audit Log (Transaction List by Date)",
    section: "Business overview",
    keywords: "history compliance staff login price change",
  },
];

function loadVatRates(): VatRateConfig[] {
  try {
    const saved = JSON.parse(localStorage.getItem(VAT_STORAGE_KEY) || "null");
    if (Array.isArray(saved) && saved.length) return saved;
  } catch {
    // ignore
  }
  return DEFAULT_VAT_RATES;
}

function loadFavorites(): ReportId[] {
  try {
    const saved = JSON.parse(localStorage.getItem(FAV_STORAGE_KEY) || "null");
    if (Array.isArray(saved)) return saved;
  } catch {
    // ignore
  }
  return DEFAULT_FAVORITES;
}

const fmt = (n: number) =>
  `${n < 0 ? "-" : ""}${new Intl.NumberFormat("en-AE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(n))}`;

const aed = (n: number) => `${n < 0 ? "-" : ""}AED ${fmt(Math.abs(n))}`;

const pct = (part: number, whole: number) =>
  whole > 0 ? `${((part / whole) * 100).toFixed(2)}%` : "0.00%";

const localDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;

function shiftDate(dateStr: string, days: number) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return localDate(dt);
}

function formatDisplayDate(dateStr: string) {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  })
    .format(new Date(y, m - 1, d))
    .replace(/ /g, "-");
}

function downloadCsv(
  filename: string,
  headers: string[],
  rows: (string | number)[][],
) {
  const esc = (v: string | number) =>
    `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv =
    "\uFEFF" +
    [headers.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))].join(
      "\r\n",
    );
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function Reports({
  data,
  role = "owner",
  permissions,
  onData,
  notify,
}: {
  data: ReportState;
  role?: Role;
  permissions: StaffPermissions;
  onData?: (next: any) => void;
  notify: (msg: string) => void;
}) {
  const now = new Date();
  const [activeReport, setActiveReport] = useState<ReportId | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [favorites, setFavorites] = useState<ReportId[]>(() => loadFavorites());
  const [collapsedSections, setCollapsedSections] = useState<
    Record<string, boolean>
  >(() => {
    try {
      return JSON.parse(
        localStorage.getItem("mewi-collapsed-report-sections") || "{}",
      );
    } catch {
      return {};
    }
  });
  const [showParked, setShowParked] = useState(false);

  function toggleSection(sectionKey: string) {
    setCollapsedSections((prev) => {
      const next = { ...prev, [sectionKey]: !prev[sectionKey] };
      localStorage.setItem(
        "mewi-collapsed-report-sections",
        JSON.stringify(next),
      );
      return next;
    });
  }
  // Period & Accounting Mode
  const [periodPreset, setPeriodPreset] = useState<
    "this_month" | "last_month" | "this_year" | "today" | "custom"
  >("this_month");
  const [fromDate, setFromDate] = useState(
    localDate(new Date(now.getFullYear(), now.getMonth(), 1)),
  );
  const [toDate, setToDate] = useState(localDate(now));
  const [accountingMethod, setAccountingMethod] = useState<"Accrual" | "Cash">(
    "Accrual",
  );

  // UAE VAT Rates Manager
  const [vatRates, setVatRates] = useState<VatRateConfig[]>(() =>
    loadVatRates(),
  );
  const [showVatModal, setShowVatModal] = useState(false);

  // Voucher & Account Forms (for Chart of Accounts & Vouchers view)
  const [voucherForm, setVoucherForm] = useState({
    voucherDate: localDate(now),
    voucherType: "Capital" as JournalVoucher["voucherType"],
    debitAccountId: "acc-bank",
    creditAccountId: "acc-capital",
    amount: "",
    merchantId: "",
    narration: "",
  });
  const [accountForm, setAccountForm] = useState({
    code: "",
    name: "",
    groupType: "Indirect Expense" as AccountGroupType,
    openingBalance: "0",
    notes: "",
  });
  const [submittingBook, setSubmittingBook] = useState(false);

  const hw = loadHardwareSettings();
  const vatRate = hw.vatRate || 5;

  function applyPreset(
    preset: "this_month" | "last_month" | "this_year" | "today" | "custom",
  ) {
    setPeriodPreset(preset);
    const d = new Date();
    if (preset === "today") {
      const k = localDate(d);
      setFromDate(k);
      setToDate(k);
    } else if (preset === "this_month") {
      setFromDate(localDate(new Date(d.getFullYear(), d.getMonth(), 1)));
      setToDate(localDate(d));
    } else if (preset === "last_month") {
      setFromDate(localDate(new Date(d.getFullYear(), d.getMonth() - 1, 1)));
      setToDate(localDate(new Date(d.getFullYear(), d.getMonth(), 0)));
    } else if (preset === "this_year") {
      setFromDate(localDate(new Date(d.getFullYear(), 0, 1)));
      setToDate(localDate(d));
    }
  }

  function toggleFavorite(id: ReportId) {
    setFavorites((prev) => {
      const next = prev.includes(id)
        ? prev.filter((x) => x !== id)
        : [...prev, id];
      localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }

  function toggleVatCode(code: string) {
    setVatRates((prev) => {
      const next = prev.map((v) =>
        v.code === code ? { ...v, enabled: !v.enabled } : v,
      );
      localStorage.setItem(VAT_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }

  const productMap = useMemo(() => {
    const map = new Map<string, ReportProduct>();
    data.products.forEach((p) => map.set(p.id, p));
    return map;
  }, [data.products]);

  // --- PERIOD FILTERED DATA ---
  const periodSales = useMemo(
    () =>
      data.sales.filter((s) => {
        if (accountingMethod === "Cash" && s.paymentStatus === "open") {
          return false;
        }
        const key = localDate(new Date(s.at));
        return key >= fromDate && key <= toDate;
      }),
    [data.sales, fromDate, toDate, accountingMethod],
  );

  const periodExpenses = useMemo(
    () =>
      data.expenses.filter(
        (e) =>
          e.status === "approved" && e.date >= fromDate && e.date <= toDate,
      ),
    [data.expenses, fromDate, toDate],
  );

  const periodVouchers = useMemo(
    () =>
      (data.journalVouchers || []).filter(
        (v) => v.voucherDate >= fromDate && v.voucherDate <= toDate,
      ),
    [data.journalVouchers, fromDate, toDate],
  );

  // --- CORE ACCOUNTING CALCULATIONS (TALLY / IAS 1) ---
  const financials = useMemo(() => {
    const grossSales = periodSales.reduce((s, x) => s + x.subtotal, 0);
    const totalCollected = periodSales.reduce((s, x) => s + x.total, 0);
    const discounts = Math.max(0, grossSales - totalCollected);
    const outputVat = periodSales.reduce((s, x) => {
      if (x.vatAmount && x.vatAmount > 0) return s + x.vatAmount;
      if (hw.showVat && vatRate > 0) {
        return s + (x.total - x.total / (1 + vatRate / 100));
      }
      return s;
    }, 0);
    const netSalesExVat = totalCollected - outputVat;

    // COGS from items sold
    const cogs = permissions.viewFinancials
      ? periodSales.reduce((sum, sale) => {
          const itemCost = sale.items.reduce((c, item) => {
            const p = productMap.get(item.productId);
            return c + item.quantity * (p?.cost || 0);
          }, 0);
          return sum + itemCost;
        }, 0)
      : 0;

    // Direct vs Indirect vs Rent Hold vs Fixed Assets
    const directExpensesList = periodExpenses.filter(
      (e) => e.expenseType === "direct",
    );
    const indirectExpensesList = periodExpenses.filter(
      (e) =>
        e.classification === "operating" &&
        e.expenseType !== "direct" &&
        e.expenseType !== "rent_hold",
    );
    const rentHoldList = periodExpenses.filter(
      (e) => e.expenseType === "rent_hold",
    );
    const fixedAssetsList = periodExpenses.filter(
      (e) => e.classification === "asset" || e.expenseType === "asset",
    );

    const directExpenses = directExpensesList.reduce((s, e) => s + e.amount, 0);
    const indirectExpenses = indirectExpensesList.reduce(
      (s, e) => s + e.amount,
      0,
    );
    const rentHoldAdditions = rentHoldList.reduce((s, e) => s + e.amount, 0);
    const fixedAssetAdditions = fixedAssetsList.reduce(
      (s, e) => s + e.amount,
      0,
    );
    const inputVatExpenses = periodExpenses.reduce(
      (s, e) => s + (e.vatAmount || 0),
      0,
    );

    const grossProfit = netSalesExVat - cogs - directExpenses;
    const netProfit = grossProfit - indirectExpenses;

    // Group indirect expenses by category
    const indirectByCategory: Record<string, number> = {};
    indirectExpensesList.forEach((e) => {
      indirectByCategory[e.category] =
        (indirectByCategory[e.category] || 0) + e.amount;
    });

    return {
      grossSales,
      totalCollected,
      discounts,
      outputVat,
      netSalesExVat,
      cogs,
      directExpenses,
      indirectExpenses,
      rentHoldAdditions,
      fixedAssetAdditions,
      inputVatExpenses,
      grossProfit,
      netProfit,
      indirectByCategory: Object.entries(indirectByCategory).sort(
        (a, b) => b[1] - a[1],
      ),
    };
  }, [
    periodSales,
    periodExpenses,
    permissions.viewFinancials,
    productMap,
    hw.showVat,
    vatRate,
  ]);

  // --- COMPARATIVE PERIOD ---
  const { prevFrom, prevTo } = useMemo(() => {
    const start = new Date(`${fromDate}T00:00:00`);
    const end = new Date(`${toDate}T00:00:00`);
    const spanDays = Math.max(
      1,
      Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1,
    );
    return {
      prevTo: shiftDate(fromDate, -1),
      prevFrom: shiftDate(fromDate, -spanDays),
    };
  }, [fromDate, toDate]);

  const prevFinancials = useMemo(() => {
    const pSales = data.sales.filter((s) => {
      const k = localDate(new Date(s.at));
      return k >= prevFrom && k <= prevTo;
    });
    const pExp = data.expenses.filter(
      (e) => e.status === "approved" && e.date >= prevFrom && e.date <= prevTo,
    );
    const total = pSales.reduce((s, x) => s + x.total, 0);
    const vat = pSales.reduce(
      (s, x) =>
        s +
        (x.vatAmount ||
          (hw.showVat && vatRate > 0
            ? x.total - x.total / (1 + vatRate / 100)
            : 0)),
      0,
    );
    const net = total - vat;
    const cogs = pSales.reduce(
      (s, sale) =>
        s +
        sale.items.reduce(
          (c, i) => c + i.quantity * (productMap.get(i.productId)?.cost || 0),
          0,
        ),
      0,
    );
    const direct = pExp
      .filter((e) => e.expenseType === "direct")
      .reduce((s, e) => s + e.amount, 0);
    const indirect = pExp
      .filter(
        (e) =>
          e.classification === "operating" &&
          e.expenseType !== "direct" &&
          e.expenseType !== "rent_hold",
      )
      .reduce((s, e) => s + e.amount, 0);
    const gp = net - cogs - direct;
    return {
      netSalesExVat: net,
      cogs,
      directExpenses: direct,
      grossProfit: gp,
      indirectExpenses: indirect,
      netProfit: gp - indirect,
    };
  }, [
    data.sales,
    data.expenses,
    prevFrom,
    prevTo,
    productMap,
    hw.showVat,
    vatRate,
  ]);

  // --- CUMULATIVE BALANCE SHEET & TRIAL BALANCE (UP TO `toDate`) ---
  const ledgerSummary = useMemo(() => {
    const accounts = data.accounts || [];
    const vouchersUpTo = (data.journalVouchers || []).filter(
      (v) => v.voucherDate <= toDate,
    );
    const salesUpTo = data.sales.filter(
      (s) => localDate(new Date(s.at)) <= toDate,
    );
    const expensesUpTo = data.expenses.filter(
      (e) => e.status === "approved" && e.date <= toDate,
    );

    const openMap: Record<string, number> = {};
    accounts.forEach((a) => {
      openMap[a.id] = Number(a.openingBalance || 0);
    });

    // Voucher debits & credits per account
    const vDebit: Record<string, number> = {};
    const vCredit: Record<string, number> = {};
    vouchersUpTo.forEach((v) => {
      vDebit[v.debitAccountId] = (vDebit[v.debitAccountId] || 0) + v.amount;
      vCredit[v.creditAccountId] = (vCredit[v.creditAccountId] || 0) + v.amount;
    });

    const cashSales = salesUpTo
      .filter((s) => s.method === "Cash" && s.paymentStatus !== "open")
      .reduce((s, x) => s + x.total, 0);
    const cardSales = salesUpTo
      .filter((s) => s.method !== "Cash" && s.paymentStatus !== "open")
      .reduce((s, x) => s + x.total, 0);
    const openReceivables = salesUpTo
      .filter((s) => s.paymentStatus === "open")
      .reduce((s, x) => s + x.total, 0);

    const cashExpenses = expensesUpTo
      .filter((e) => e.method === "Cash")
      .reduce((s, e) => s + e.amount, 0);
    const bankExpenses = expensesUpTo
      .filter((e) => e.method !== "Cash")
      .reduce((s, e) => s + e.amount, 0);

    const rentHoldPaid = expensesUpTo
      .filter((e) => e.expenseType === "rent_hold")
      .reduce((s, e) => s + e.amount, 0);
    const rentReleased = vouchersUpTo
      .filter((v) => v.voucherType === "Rent Release")
      .reduce((s, v) => s + v.amount, 0);

    const fixedAssets =
      (openMap["acc-fixed"] || 0) +
      expensesUpTo
        .filter(
          (e) => e.classification === "asset" || e.expenseType === "asset",
        )
        .reduce((s, e) => s + e.amount, 0) +
      (vDebit["acc-fixed"] || 0) -
      (vCredit["acc-fixed"] || 0);

    const closingStock = data.products.reduce(
      (s, p) => s + (p.cost || 0) * p.quantity,
      0,
    );

    const cashBalance =
      (openMap["acc-cash"] || 0) +
      cashSales -
      cashExpenses +
      (vDebit["acc-cash"] || 0) -
      (vCredit["acc-cash"] || 0);

    const bankBalance =
      (openMap["acc-bank"] || 0) +
      cardSales -
      bankExpenses +
      (vDebit["acc-bank"] || 0) -
      (vCredit["acc-bank"] || 0);

    const rentHoldBalance =
      (openMap["acc-rent-hold"] || 0) + rentHoldPaid - rentReleased;

    const inputVatBalance =
      (openMap["acc-vat-in"] || 0) +
      expensesUpTo.reduce((s, e) => s + (e.vatAmount || 0), 0) +
      (vDebit["acc-vat-in"] || 0) -
      (vCredit["acc-vat-in"] || 0);

    const outputVatBalance =
      (openMap["acc-vat-out"] || 0) +
      salesUpTo.reduce(
        (s, x) =>
          s +
          (x.vatAmount ||
            (hw.showVat && vatRate > 0
              ? x.total - x.total / (1 + vatRate / 100)
              : 0)),
        0,
      ) +
      (vCredit["acc-vat-out"] || 0) -
      (vDebit["acc-vat-out"] || 0);

    const supplierPayables =
      (openMap["acc-ap"] || 0) +
      data.merchants.reduce((s, m) => s + m.balance, 0);

    const initialCapital =
      (openMap["acc-capital"] || 0) +
      (vCredit["acc-capital"] || 0) -
      (vDebit["acc-capital"] || 0);

    const ownerDrawings =
      (openMap["acc-drawings"] || 0) +
      (vDebit["acc-drawings"] || 0) -
      (vCredit["acc-drawings"] || 0);

    const totalAssets =
      cashBalance +
      bankBalance +
      openReceivables +
      closingStock +
      rentHoldBalance +
      fixedAssets +
      inputVatBalance;

    const totalLiabilities = supplierPayables + outputVatBalance;

    // Retained / Current Surplus balancing figure so Assets = Liabilities + Capital
    const netSurplus =
      totalAssets - totalLiabilities - (initialCapital - ownerDrawings);

    return {
      cashBalance,
      bankBalance,
      openReceivables,
      closingStock,
      rentHoldBalance,
      fixedAssets,
      inputVatBalance,
      outputVatBalance,
      supplierPayables,
      initialCapital,
      ownerDrawings,
      netSurplus,
      totalAssets,
      totalLiabilitiesAndCapital:
        totalLiabilities + initialCapital - ownerDrawings + netSurplus,
    };
  }, [
    data.accounts,
    data.journalVouchers,
    data.sales,
    data.expenses,
    data.products,
    data.merchants,
    toDate,
    hw.showVat,
    vatRate,
  ]);

  // --- PDF-MATCHING ITEMIZED PURCHASE REPORT ---
  const purchaseRows = useMemo(() => {
    // Extract from Receiving history events + products catalog
    const receivingEvents = data.history.filter((h) => {
      if (h.type !== "Receiving") return false;
      const k = localDate(new Date(h.at));
      return k >= fromDate && k <= toDate;
    });

    const rows: {
      barcode: string;
      name: string;
      qty: number;
      unit: string;
      rate: number;
      amt: number;
    }[] = [];

    receivingEvents.forEach((ev) => {
      // Parse "{qty} {unit} × {name} added..."
      const match = /^(\d+(?:\.\d+)?)\s+([^\s×]+)\s+×\s+(.+?)\s+added/i.exec(
        ev.detail || "",
      );
      if (match) {
        const qty = Number(match[1]) || 1;
        const unit = match[2] || "pcs";
        const name = match[3].trim();
        const prod = data.products.find(
          (p) => p.name.toLowerCase() === name.toLowerCase(),
        );
        const amt = ev.amount || qty * (prod?.cost || 0);
        const rate = qty > 0 ? amt / qty : prod?.cost || 0;
        rows.push({
          barcode: prod?.barcode || "—",
          name,
          qty,
          unit: prod?.unit || unit,
          rate,
          amt,
        });
      }
    });

    // If no historical receiving events in range, show current stock valuation in the exact same columns
    if (!rows.length) {
      data.products.forEach((p) => {
        const rate = p.cost || 0;
        rows.push({
          barcode: p.barcode,
          name: p.name,
          qty: p.quantity,
          unit: p.unit || "pcs",
          rate,
          amt: p.quantity * rate,
        });
      });
    }

    return rows;
  }, [data.history, data.products, fromDate, toDate]);

  // --- PDF-MATCHING ITEMIZED SALES & GP REPORT ---
  const salesGpRows = useMemo(() => {
    const map: Record<
      string,
      {
        barcode: string;
        supplierItemcode: string;
        name: string;
        qty: number;
        amount: number;
        cost: number;
      }
    > = {};

    periodSales.forEach((sale) => {
      const discountFactor = sale.subtotal > 0 ? sale.total / sale.subtotal : 1;
      sale.items.forEach((item) => {
        const prod = productMap.get(item.productId);
        const key = item.productId || item.name;
        if (!map[key]) {
          map[key] = {
            barcode: prod?.barcode || "—",
            supplierItemcode: prod?.supplierItemcode || "",
            name: item.name,
            qty: 0,
            amount: 0,
            cost: 0,
          };
        }
        map[key].qty += item.quantity;
        map[key].amount += item.quantity * item.price * discountFactor;
        map[key].cost += item.quantity * (prod?.cost || 0);
      });
    });

    return Object.values(map)
      .map((r) => {
        const rate = r.qty > 0 ? r.amount / r.qty : 0;
        const margin = r.amount - r.cost;
        const gpOnSales = r.amount > 0 ? (margin / r.amount) * 100 : 0;
        const gpOnCost = r.cost > 0 ? (margin / r.cost) * 100 : 0;
        return {
          ...r,
          rate,
          margin,
          gpOnSales,
          gpOnCost,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [periodSales, productMap]);

  // --- UAE VAT BY EMIRATE ---
  const vatByEmirate = useMemo(() => {
    const activeEmirateRates = vatRates.filter((v) => v.enabled && v.emirate);
    const emirateNames = Array.from(
      new Set([
        ...activeEmirateRates.map((v) => v.emirate as string),
        ...periodSales.map((s) => s.emirate || "Dubai"),
      ]),
    );

    return emirateNames.map((em) => {
      const emSales = periodSales.filter((s) => (s.emirate || "Dubai") === em);
      const gross = emSales.reduce((s, x) => s + x.total, 0);
      const vat = emSales.reduce(
        (s, x) =>
          s +
          (x.vatAmount ||
            (hw.showVat && vatRate > 0
              ? x.total - x.total / (1 + vatRate / 100)
              : 0)),
        0,
      );
      return {
        emirate: em,
        receipts: emSales.length,
        taxableExVat: gross - vat,
        vatAmount: vat,
        totalInclVat: gross,
      };
    });
  }, [vatRates, periodSales, hw.showVat, vatRate]);

  // --- SEARCH MATCHES ---
  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return ALL_REPORTS;
    return ALL_REPORTS.filter((r) =>
      `${r.title} ${r.section} ${r.keywords}`.toLowerCase().includes(q),
    );
  }, [searchQuery]);

  async function handlePostVoucher(e: FormEvent) {
    e.preventDefault();
    setSubmittingBook(true);
    try {
      const next = await supabaseRequest("/vouchers", role, "Accountant", {
        method: "POST",
        body: JSON.stringify(voucherForm),
      });
      onData?.(next);
      setVoucherForm({ ...voucherForm, amount: "", narration: "" });
      notify("Voucher posted to ledger");
    } catch (err) {
      notify((err as Error).message);
    } finally {
      setSubmittingBook(false);
    }
  }

  async function handleAddAccount(e: FormEvent) {
    e.preventDefault();
    setSubmittingBook(true);
    try {
      const next = await supabaseRequest("/accounts", role, "Accountant", {
        method: "POST",
        body: JSON.stringify(accountForm),
      });
      onData?.(next);
      setAccountForm({
        code: "",
        name: "",
        groupType: "Indirect Expense",
        openingBalance: "0",
        notes: "",
      });
      notify("Ledger account created");
    } catch (err) {
      notify((err as Error).message);
    } finally {
      setSubmittingBook(false);
    }
  }

  // ============================================================================
  // VIEW A: REPORT DIRECTORY (QUICKBOOKS SEARCH + STARRED FAVOURITES + VAT MODAL)
  // ============================================================================
  if (!activeReport) {
    const favoriteReports = ALL_REPORTS.filter((r) => favorites.includes(r.id));
    const sections = Array.from(new Set(ALL_REPORTS.map((r) => r.section)));

    return (
      <div className="mx-auto max-w-[1150px]">
        {/* Top Search & Accounting Controls */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full max-w-md">
            <input
              value={searchQuery}
              onFocus={() => setSearchOpen(true)}
              onBlur={() => setTimeout(() => setSearchOpen(false), 180)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchOpen(true);
              }}
              placeholder="Type report name here (e.g. VAT, Profit, Balance Sheet, Purchase)…"
              className="w-full rounded-lg border border-[#cbd5e1] bg-white px-3.5 py-2.5 text-sm text-[#0f172a] shadow-xs focus:border-[#16a34a] focus:outline-none"
            />
            {searchOpen && (
              <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-lg border border-[#cbd5e1] bg-white shadow-xl">
                {searchMatches.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onMouseDown={() => {
                      setActiveReport(r.id);
                      setSearchOpen(false);
                    }}
                    className="flex w-full items-center justify-between border-b border-[#f1f5f9] px-4 py-2.5 text-left text-sm hover:bg-[#f0fdf4]"
                  >
                    <span className="font-medium text-[#0f172a]">
                      {r.title}
                    </span>
                    <span className="text-[11px] text-[#64748b]">
                      {r.section}
                    </span>
                  </button>
                ))}
                {!searchMatches.length && (
                  <div className="p-4 text-xs text-[#64748b]">
                    No matching report
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowVatModal(true)}
              className="secondary-button"
            >
              Manage UAE VAT Rates
            </button>
            <button
              type="button"
              onClick={() => setActiveReport("coa_vouchers")}
              className="primary-button"
            >
              Chart of Accounts &amp; Vouchers
            </button>
          </div>
        </div>

        {/* Collapsible Favourites Section */}
        <div className="mb-5 rounded-xl border border-[#e2e8f0] bg-white">
          <button
            type="button"
            onClick={() => toggleSection("Favourites")}
            className="flex w-full items-center justify-between border-b border-[#e2e8f0] px-5 py-3.5 text-left text-sm font-bold text-[#0f172a] hover:bg-[#f8fafc]"
          >
            <span>
              {collapsedSections["Favourites"] ? "▸" : "▾"} Favourites
            </span>
            <span className="text-xs font-normal text-[#64748b]">
              {favoriteReports.length} pinned
            </span>
          </button>
          {!collapsedSections["Favourites"] && (
            <div className="divide-y divide-[#f1f5f9]">
              {favoriteReports.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between px-5 py-3 hover:bg-[#f8fafc]"
                >
                  <button
                    type="button"
                    onClick={() => setActiveReport(r.id)}
                    className="flex-1 text-left text-sm font-medium text-[#0f172a] hover:text-[#15803d]"
                  >
                    {r.title}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleFavorite(r.id)}
                    className="px-2 text-base text-[#15803d]"
                    title="Remove from favourites"
                  >
                    ★
                  </button>
                </div>
              ))}
              {!favoriteReports.length && (
                <div className="px-5 py-4 text-xs text-[#94a3b8]">
                  Click ☆ next to any report below to pin it here.
                </div>
              )}
            </div>
          )}
        </div>

        {/* All Report Sections */}
        <div className="space-y-4">
          {sections.map((section) => {
            const items = ALL_REPORTS.filter((r) => r.section === section);
            const isCollapsed = Boolean(collapsedSections[section]);
            return (
              <div
                key={section}
                className="rounded-xl border border-[#e2e8f0] bg-white"
              >
                <button
                  type="button"
                  onClick={() => toggleSection(section)}
                  className="flex w-full items-center justify-between border-b border-[#e2e8f0] px-5 py-3.5 text-left text-sm font-bold text-[#0f172a] hover:bg-[#f8fafc]"
                >
                  <span>
                    {isCollapsed ? "▸" : "▾"} {section}
                  </span>
                  <span className="text-xs font-normal text-[#64748b]">
                    {items.length} reports
                  </span>
                </button>
                {!isCollapsed && (
                  <div className="grid divide-y divide-[#f1f5f9] md:grid-cols-2 md:divide-y-0">
                    {items.map((r) => {
                      const isFav = favorites.includes(r.id);
                      return (
                        <div
                          key={r.id}
                          className="flex items-center justify-between border-b border-[#f1f5f9] px-5 py-3 hover:bg-[#f8fafc]"
                        >
                          <button
                            type="button"
                            onClick={() => setActiveReport(r.id)}
                            className="flex-1 text-left text-sm text-[#1e293b] hover:text-[#15803d]"
                          >
                            {r.title}
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleFavorite(r.id)}
                            className={`px-2 text-base ${isFav ? "text-[#15803d]" : "text-[#94a3b8] hover:text-[#15803d]"}`}
                            title={isFav ? "Unpin" : "Pin to favourites"}
                          >
                            {isFav ? "★" : "☆"}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Manage VAT Rates Modal */}
        {showVatModal && (
          <div className="fixed inset-0 z-50 grid place-items-center bg-[#0f172a]/60 p-4 backdrop-blur-sm">
            <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-base font-bold text-[#0f172a]">
                  Manage VAT rates
                </h3>
                <button
                  type="button"
                  onClick={() => setShowVatModal(false)}
                  className="text-lg text-[#64748b] hover:text-[#0f172a]"
                >
                  ×
                </button>
              </div>
              <p className="mb-4 text-xs text-[#64748b]">
                Switch on UAE FTA VAT rates &amp; Emirates you use. Switch off
                those you don&apos;t need.
              </p>

              <div className="max-h-[380px] divide-y divide-[#f1f5f9] overflow-y-auto border-y border-[#e2e8f0]">
                {vatRates.map((vr) => (
                  <label
                    key={vr.code}
                    className="flex cursor-pointer items-center justify-between py-2.5 text-sm"
                  >
                    <span className="text-[#1e293b]">{vr.label}</span>
                    <input
                      type="checkbox"
                      checked={vr.enabled}
                      onChange={() => toggleVatCode(vr.code)}
                      className="h-4 w-4 accent-[#15803d]"
                    />
                  </label>
                ))}
              </div>

              <div className="mt-5 flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setShowVatModal(false);
                    notify("UAE VAT rates updated");
                  }}
                  className="primary-button"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }
  // ============================================================================
  // VIEW B: FOCUSED STATEMENT VIEW (TOP CONTROLS + CENTERED LEDGER SHEET)
  // ============================================================================
  const currentMeta = ALL_REPORTS.find((r) => r.id === activeReport);

  return (
    <div className="mx-auto max-w-[1250px]">
      {/* QuickBooks-Style Top Control Ribbon */}
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3 rounded-xl border border-[#e2e8f0] bg-white p-4">
        <div className="flex flex-wrap items-end gap-3">
          <button
            type="button"
            onClick={() => setActiveReport(null)}
            className="secondary-button"
          >
            ← Back to standard reports
          </button>

          <label className="field-label w-36">
            Report period
            <select
              value={periodPreset}
              onChange={(e) => applyPreset(e.target.value as any)}
            >
              <option value="today">Today</option>
              <option value="this_month">This month</option>
              <option value="last_month">Last month</option>
              <option value="this_year">This year</option>
              <option value="custom">Custom</option>
            </select>
          </label>

          <label className="field-label w-36">
            From
            <input
              type="date"
              value={fromDate}
              onChange={(e) => {
                setPeriodPreset("custom");
                if (e.target.value) setFromDate(e.target.value);
              }}
            />
          </label>

          <label className="field-label w-36">
            To
            <input
              type="date"
              value={toDate}
              onChange={(e) => {
                setPeriodPreset("custom");
                if (e.target.value) setToDate(e.target.value);
              }}
            />
          </label>

          <div className="flex rounded-lg border border-[#cbd5e1] p-0.5 text-xs">
            {(["Cash", "Accrual"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setAccountingMethod(m)}
                className={`rounded-md px-3 py-1.5 font-semibold ${
                  accountingMethod === m
                    ? "bg-[#1e293b] text-white"
                    : "text-[#64748b]"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="secondary-button"
          >
            Print / PDF
          </button>
        </div>
      </div>

      {/* Centered Statement Sheet */}
      <div className="rounded-xl border border-[#cbd5e1] bg-white p-6 shadow-xs md:p-8">
        <div className="mb-6 border-b border-[#e2e8f0] pb-4 text-center">
          <div className="text-lg font-bold uppercase tracking-wide text-[#0f172a]">
            {hw.shopName || "MEWI GENERAL TRADING LLC"}
          </div>
          {hw.trn && (
            <div className="text-xs text-[#475569]">TRN: {hw.trn}</div>
          )}
          <div className="mt-1 text-base font-semibold text-[#1e293b]">
            {currentMeta?.title}
          </div>
          <div className="mt-0.5 text-xs text-[#64748b]">
            From {formatDisplayDate(fromDate)} To {formatDisplayDate(toDate)} ·{" "}
            {accountingMethod} Basis
          </div>
        </div>

        {/* 1. PROFIT AND LOSS (TALLY + QUICKBOOKS STATEMENT) */}
        {activeReport === "pnl" && (
          <div className="mx-auto max-w-3xl">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b-2 border-[#0f172a] bg-[#f8fafc] text-xs uppercase text-[#475569]">
                  <th className="py-2.5 pl-2 text-left">Particulars</th>
                  <th className="py-2.5 pr-2 text-right">Total (AED)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f1f5f9]">
                <tr className="bg-[#f8fafc] font-bold">
                  <td className="py-2 pl-2">Income</td>
                  <td />
                </tr>
                <tr>
                  <td className="py-2 pl-6">Gross Sales</td>
                  <td className="py-2 pr-2 text-right">
                    {fmt(financials.grossSales)}
                  </td>
                </tr>
                <tr>
                  <td className="py-2 pl-6">Less: Sales Discounts</td>
                  <td className="py-2 pr-2 text-right text-[#dc2626]">
                    -{fmt(financials.discounts)}
                  </td>
                </tr>
                {hw.showVat && (
                  <tr>
                    <td className="py-2 pl-6">
                      Less: Output VAT ({vatRate}% excluded from income)
                    </td>
                    <td className="py-2 pr-2 text-right text-[#64748b]">
                      -{fmt(financials.outputVat)}
                    </td>
                  </tr>
                )}
                <tr className="border-t border-[#94a3b8] font-bold">
                  <td className="py-2 pl-2">Total Income (Net Ex-VAT)</td>
                  <td className="py-2 pr-2 text-right">
                    {aed(financials.netSalesExVat)}
                  </td>
                </tr>

                <tr className="bg-[#f8fafc] font-bold">
                  <td className="py-2 pl-2">Cost of Sales & Direct Expenses</td>
                  <td />
                </tr>
                <tr>
                  <td className="py-2 pl-6">Cost of Goods Sold (COGS)</td>
                  <td className="py-2 pr-2 text-right">
                    {permissions.viewFinancials ? fmt(financials.cogs) : "—"}
                  </td>
                </tr>
                <tr>
                  <td className="py-2 pl-6">
                    Direct Purchase & Freight Expenses
                  </td>
                  <td className="py-2 pr-2 text-right">
                    {fmt(financials.directExpenses)}
                  </td>
                </tr>
                <tr className="border-t border-[#94a3b8] font-bold">
                  <td className="py-2 pl-2">Total Cost of Sales</td>
                  <td className="py-2 pr-2 text-right">
                    {aed(financials.cogs + financials.directExpenses)}
                  </td>
                </tr>

                <tr className="border-y-2 border-[#0f172a] bg-[#f0fdf4] font-bold text-[#166534]">
                  <td className="py-2.5 pl-2">
                    Gross Profit (
                    {pct(financials.grossProfit, financials.netSalesExVat)})
                  </td>
                  <td className="py-2.5 pr-2 text-right">
                    {aed(financials.grossProfit)}
                  </td>
                </tr>

                <tr className="bg-[#f8fafc] font-bold">
                  <td className="py-2 pl-2">Indirect / Operating Expenses</td>
                  <td />
                </tr>
                {financials.indirectByCategory.map(([cat, amt]) => (
                  <tr key={cat}>
                    <td className="py-2 pl-6">{cat}</td>
                    <td className="py-2 pr-2 text-right">{fmt(amt)}</td>
                  </tr>
                ))}
                <tr className="border-t border-[#94a3b8] font-bold">
                  <td className="py-2 pl-2">Total Indirect Expenses</td>
                  <td className="py-2 pr-2 text-right">
                    {aed(financials.indirectExpenses)}
                  </td>
                </tr>

                <tr className="border-y-2 border-[#0f172a] text-base font-bold">
                  <td className="py-3 pl-2">Net Profit / (Loss)</td>
                  <td
                    className={`py-3 pr-2 text-right ${financials.netProfit < 0 ? "text-[#dc2626]" : "text-[#0f172a]"}`}
                  >
                    {aed(financials.netProfit)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}

        {/* 2. PROFIT AND LOSS COMPARISON */}
        {activeReport === "pnl_compare" && (
          <div className="mx-auto max-w-4xl">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b-2 border-[#0f172a] bg-[#f8fafc] text-xs uppercase text-[#475569]">
                  <th className="py-2.5 pl-2 text-left">Particulars</th>
                  <th className="py-2.5 text-right">
                    Current ({fromDate} → {toDate})
                  </th>
                  <th className="py-2.5 text-right">
                    Prior ({prevFrom} → {prevTo})
                  </th>
                  <th className="py-2.5 pr-2 text-right">Change</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f1f5f9]">
                {[
                  {
                    label: "Net Sales (Ex-VAT)",
                    cur: financials.netSalesExVat,
                    prev: prevFinancials.netSalesExVat,
                  },
                  {
                    label: "Cost of Goods Sold",
                    cur: financials.cogs,
                    prev: prevFinancials.cogs,
                  },
                  {
                    label: "Direct Expenses",
                    cur: financials.directExpenses,
                    prev: prevFinancials.directExpenses,
                  },
                  {
                    label: "Gross Profit",
                    cur: financials.grossProfit,
                    prev: prevFinancials.grossProfit,
                    bold: true,
                  },
                  {
                    label: "Indirect Expenses",
                    cur: financials.indirectExpenses,
                    prev: prevFinancials.indirectExpenses,
                  },
                  {
                    label: "Net Profit",
                    cur: financials.netProfit,
                    prev: prevFinancials.netProfit,
                    bold: true,
                  },
                ].map((r) => {
                  const diff = r.cur - r.prev;
                  return (
                    <tr
                      key={r.label}
                      className={r.bold ? "bg-[#f8fafc] font-bold" : ""}
                    >
                      <td className="py-2.5 pl-2">{r.label}</td>
                      <td className="py-2.5 text-right">{aed(r.cur)}</td>
                      <td className="py-2.5 text-right text-[#64748b]">
                        {aed(r.prev)}
                      </td>
                      <td
                        className={`py-2.5 pr-2 text-right font-semibold ${diff >= 0 ? "text-[#15803d]" : "text-[#dc2626]"}`}
                      >
                        {diff >= 0 ? "+" : ""}
                        {aed(diff)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* 3. TALLY BALANCE SHEET (ASSETS = LIABILITIES + CAPITAL) */}
        {activeReport === "balance_sheet" && (
          <div className="grid gap-6 md:grid-cols-2">
            {/* Left Side: Capital & Liabilities */}
            <div className="border border-[#cbd5e1]">
              <div className="border-b border-[#cbd5e1] bg-[#f1f5f9] px-4 py-2.5 text-xs font-bold uppercase">
                Capital & Liabilities
              </div>
              <table className="w-full text-sm">
                <tbody className="divide-y divide-[#f1f5f9]">
                  <tr>
                    <td className="px-4 py-2.5 font-medium">
                      Initial Capital Account
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {fmt(ledgerSummary.initialCapital)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 font-medium">
                      Less: Owner Drawings
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#dc2626]">
                      -{fmt(ledgerSummary.ownerDrawings)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 font-medium">
                      Net Profit / Retained Surplus
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {fmt(ledgerSummary.netSurplus)}
                    </td>
                  </tr>
                  <tr className="bg-[#f8fafc] font-semibold">
                    <td className="px-4 py-2.5">
                      Sundry Creditors (Supplier Payables)
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {fmt(ledgerSummary.supplierPayables)}
                    </td>
                  </tr>
                  <tr className="bg-[#f8fafc] font-semibold">
                    <td className="px-4 py-2.5">UAE Output VAT Payable</td>
                    <td className="px-4 py-2.5 text-right">
                      {fmt(ledgerSummary.outputVatBalance)}
                    </td>
                  </tr>
                  <tr className="border-t-2 border-[#0f172a] bg-[#f0fdf4] font-bold">
                    <td className="px-4 py-3">Total Capital & Liabilities</td>
                    <td className="px-4 py-3 text-right">
                      {aed(ledgerSummary.totalLiabilitiesAndCapital)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Right Side: Assets */}
            <div className="border border-[#cbd5e1]">
              <div className="border-b border-[#cbd5e1] bg-[#f1f5f9] px-4 py-2.5 text-xs font-bold uppercase">
                Assets
              </div>
              <table className="w-full text-sm">
                <tbody className="divide-y divide-[#f1f5f9]">
                  <tr>
                    <td className="px-4 py-2.5 font-medium">Cash in Hand</td>
                    <td className="px-4 py-2.5 text-right">
                      {fmt(ledgerSummary.cashBalance)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 font-medium">
                      Bank / Card Settlement Account
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {fmt(ledgerSummary.bankBalance)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 font-medium">
                      Closing Stock-in-Hand (Inventory)
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {fmt(ledgerSummary.closingStock)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 font-medium">
                      Rent Hold / Prepaid Rent
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {fmt(ledgerSummary.rentHoldBalance)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 font-medium">
                      Fixed Assets & Equipment
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {fmt(ledgerSummary.fixedAssets)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 font-medium">
                      UAE Input VAT Recoverable
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {fmt(ledgerSummary.inputVatBalance)}
                    </td>
                  </tr>
                  {ledgerSummary.openReceivables > 0 && (
                    <tr>
                      <td className="px-4 py-2.5 font-medium">
                        Accounts Receivable (Open Invoices)
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {fmt(ledgerSummary.openReceivables)}
                      </td>
                    </tr>
                  )}
                  <tr className="border-t-2 border-[#0f172a] bg-[#f0fdf4] font-bold">
                    <td className="px-4 py-3">Total Assets</td>
                    <td className="px-4 py-3 text-right">
                      {aed(ledgerSummary.totalAssets)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 4. TRIAL BALANCE */}
        {activeReport === "trial_balance" &&
          (() => {
            const rows = [
              {
                code: "1001",
                name: "Cash in Hand",
                debit: Math.max(0, ledgerSummary.cashBalance),
                credit: Math.max(0, -ledgerSummary.cashBalance),
              },
              {
                code: "1002",
                name: "Bank / Card Settlement Account",
                debit: Math.max(0, ledgerSummary.bankBalance),
                credit: Math.max(0, -ledgerSummary.bankBalance),
              },
              {
                code: "1100",
                name: "Stock-in-Hand",
                debit: ledgerSummary.closingStock,
                credit: 0,
              },
              {
                code: "1200",
                name: "Rent Hold / Prepaid Rent",
                debit: Math.max(0, ledgerSummary.rentHoldBalance),
                credit: 0,
              },
              {
                code: "1500",
                name: "Fixed Assets & Equipment",
                debit: ledgerSummary.fixedAssets,
                credit: 0,
              },
              {
                code: "2102",
                name: "UAE Input VAT Recoverable",
                debit: ledgerSummary.inputVatBalance,
                credit: 0,
              },
              {
                code: "2001",
                name: "Sundry Creditors (Suppliers)",
                debit: 0,
                credit: ledgerSummary.supplierPayables,
              },
              {
                code: "2101",
                name: "UAE Output VAT Payable",
                debit: 0,
                credit: ledgerSummary.outputVatBalance,
              },
              {
                code: "3001",
                name: "Initial Capital Account",
                debit: 0,
                credit: ledgerSummary.initialCapital,
              },
              {
                code: "3002",
                name: "Owner Drawings",
                debit: ledgerSummary.ownerDrawings,
                credit: 0,
              },
              {
                code: "3999",
                name: "Profit & Loss Surplus / (Deficit)",
                debit: Math.max(0, -ledgerSummary.netSurplus),
                credit: Math.max(0, ledgerSummary.netSurplus),
              },
            ];
            const totDr = rows.reduce((s, r) => s + r.debit, 0);
            const totCr = rows.reduce((s, r) => s + r.credit, 0);
            return (
              <div className="mx-auto max-w-3xl">
                <table className="w-full border-collapse border border-[#cbd5e1] text-sm">
                  <thead>
                    <tr className="bg-[#f1f5f9] text-xs uppercase">
                      <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                        Code
                      </th>
                      <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                        Ledger Account
                      </th>
                      <th className="border border-[#cbd5e1] px-3 py-2 text-right">
                        Debit (AED)
                      </th>
                      <th className="border border-[#cbd5e1] px-3 py-2 text-right">
                        Credit (AED)
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.code}>
                        <td className="border border-[#e2e8f0] px-3 py-2 font-mono text-xs">
                          {r.code}
                        </td>
                        <td className="border border-[#e2e8f0] px-3 py-2 font-medium">
                          {r.name}
                        </td>
                        <td className="border border-[#e2e8f0] px-3 py-2 text-right">
                          {r.debit ? fmt(r.debit) : ""}
                        </td>
                        <td className="border border-[#e2e8f0] px-3 py-2 text-right">
                          {r.credit ? fmt(r.credit) : ""}
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-[#f0fdf4] font-bold">
                      <td
                        colSpan={2}
                        className="border border-[#cbd5e1] px-3 py-2.5"
                      >
                        Grand Total
                      </td>
                      <td className="border border-[#cbd5e1] px-3 py-2.5 text-right">
                        {aed(totDr)}
                      </td>
                      <td className="border border-[#cbd5e1] px-3 py-2.5 text-right">
                        {aed(totCr)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            );
          })()}

        {/* 5. CHART OF ACCOUNTS & VOUCHERS (CAPITAL, RENT RELEASE, SUPPLIER PAYMENT) */}
        {activeReport === "coa_vouchers" && (
          <div className="space-y-8">
            <div className="grid gap-6 lg:grid-cols-2">
              {/* Post Voucher (Capital / Drawings / Supplier Payment / Rent Hold Release) */}
              <form
                onSubmit={handlePostVoucher}
                className="rounded-xl border border-[#cbd5e1] bg-[#f8fafc] p-5"
              >
                <h4 className="mb-3 text-sm font-bold uppercase text-[#0f172a]">
                  Post Accounting Voucher (Tally Entry)
                </h4>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="field-label">
                    Voucher Type
                    <select
                      value={voucherForm.voucherType}
                      onChange={(e) => {
                        const vt = e.target
                          .value as JournalVoucher["voucherType"];
                        if (vt === "Capital") {
                          setVoucherForm({
                            ...voucherForm,
                            voucherType: vt,
                            debitAccountId: "acc-bank",
                            creditAccountId: "acc-capital",
                          });
                        } else if (vt === "Drawings") {
                          setVoucherForm({
                            ...voucherForm,
                            voucherType: vt,
                            debitAccountId: "acc-drawings",
                            creditAccountId: "acc-cash",
                          });
                        } else if (vt === "Payment") {
                          setVoucherForm({
                            ...voucherForm,
                            voucherType: vt,
                            debitAccountId: "acc-ap",
                            creditAccountId: "acc-bank",
                          });
                        } else if (vt === "Rent Release") {
                          setVoucherForm({
                            ...voucherForm,
                            voucherType: vt,
                            debitAccountId: "acc-rent-exp",
                            creditAccountId: "acc-rent-hold",
                          });
                        } else {
                          setVoucherForm({ ...voucherForm, voucherType: vt });
                        }
                      }}
                    >
                      <option value="Capital">Initial Capital Injection</option>
                      <option value="Payment">
                        Supplier Payment (Pay Merchant)
                      </option>
                      <option value="Rent Release">
                        Rent Hold → Rent Expense
                      </option>
                      <option value="Drawings">Owner Drawings</option>
                      <option value="Journal">General Journal Voucher</option>
                    </select>
                  </label>
                  <label className="field-label">
                    Date
                    <input
                      type="date"
                      value={voucherForm.voucherDate}
                      onChange={(e) =>
                        setVoucherForm({
                          ...voucherForm,
                          voucherDate: e.target.value,
                        })
                      }
                    />
                  </label>
                  <label className="field-label">
                    Debit Account (Dr)
                    <select
                      value={voucherForm.debitAccountId}
                      onChange={(e) =>
                        setVoucherForm({
                          ...voucherForm,
                          debitAccountId: e.target.value,
                        })
                      }
                    >
                      {(data.accounts || []).map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.code} · {a.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field-label">
                    Credit Account (Cr)
                    <select
                      value={voucherForm.creditAccountId}
                      onChange={(e) =>
                        setVoucherForm({
                          ...voucherForm,
                          creditAccountId: e.target.value,
                        })
                      }
                    >
                      {(data.accounts || []).map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.code} · {a.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {voucherForm.voucherType === "Payment" && (
                    <label className="field-label sm:col-span-2">
                      Supplier / Merchant (Updates Balance)
                      <select
                        value={voucherForm.merchantId}
                        onChange={(e) =>
                          setVoucherForm({
                            ...voucherForm,
                            merchantId: e.target.value,
                          })
                        }
                      >
                        <option value="">Select merchant…</option>
                        {data.merchants.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} (Due: AED {m.balance.toFixed(2)})
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className="field-label">
                    Amount (AED)
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      required
                      value={voucherForm.amount}
                      onChange={(e) =>
                        setVoucherForm({
                          ...voucherForm,
                          amount: e.target.value,
                        })
                      }
                      placeholder="0.00"
                    />
                  </label>
                  <label className="field-label">
                    Narration
                    <input
                      value={voucherForm.narration}
                      onChange={(e) =>
                        setVoucherForm({
                          ...voucherForm,
                          narration: e.target.value,
                        })
                      }
                      placeholder="e.g. Initial capital deposit / Rent Q1"
                    />
                  </label>
                </div>
                <button
                  disabled={submittingBook}
                  className="primary-button mt-4 w-full justify-center"
                >
                  {submittingBook ? "Posting…" : "Post Voucher"}
                </button>
              </form>

              {/* Add Custom Ledger to Chart of Accounts */}
              <form
                onSubmit={handleAddAccount}
                className="rounded-xl border border-[#cbd5e1] bg-[#f8fafc] p-5"
              >
                <h4 className="mb-3 text-sm font-bold uppercase text-[#0f172a]">
                  Add Ledger to Chart of Accounts
                </h4>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="field-label">
                    Account Code
                    <input
                      required
                      value={accountForm.code}
                      onChange={(e) =>
                        setAccountForm({ ...accountForm, code: e.target.value })
                      }
                      placeholder="e.g. 6005"
                    />
                  </label>
                  <label className="field-label">
                    Under Group
                    <select
                      value={accountForm.groupType}
                      onChange={(e) =>
                        setAccountForm({
                          ...accountForm,
                          groupType: e.target.value as AccountGroupType,
                        })
                      }
                    >
                      <option value="Asset">Asset</option>
                      <option value="Liability">Liability</option>
                      <option value="Capital">Capital</option>
                      <option value="Income">Income</option>
                      <option value="Direct Expense">Direct Expense</option>
                      <option value="Indirect Expense">Indirect Expense</option>
                    </select>
                  </label>
                  <label className="field-label sm:col-span-2">
                    Ledger Name
                    <input
                      required
                      value={accountForm.name}
                      onChange={(e) =>
                        setAccountForm({ ...accountForm, name: e.target.value })
                      }
                      placeholder="e.g. DEWA Electricity & Water"
                    />
                  </label>
                  <label className="field-label">
                    Opening Balance (AED)
                    <input
                      type="number"
                      step="0.01"
                      value={accountForm.openingBalance}
                      onChange={(e) =>
                        setAccountForm({
                          ...accountForm,
                          openingBalance: e.target.value,
                        })
                      }
                    />
                  </label>
                  <label className="field-label">
                    Notes
                    <input
                      value={accountForm.notes}
                      onChange={(e) =>
                        setAccountForm({
                          ...accountForm,
                          notes: e.target.value,
                        })
                      }
                      placeholder="Optional"
                    />
                  </label>
                </div>
                <button
                  disabled={submittingBook}
                  className="secondary-button mt-4 w-full justify-center"
                >
                  Create Ledger Account
                </button>
              </form>
            </div>

            {/* Chart of Accounts Table */}
            <div>
              <h4 className="mb-2 text-xs font-bold uppercase text-[#475569]">
                Master Chart of Accounts ({(data.accounts || []).length}{" "}
                ledgers)
              </h4>
              <div className="table-wrap">
                <table className="w-full border-collapse border border-[#cbd5e1] text-xs">
                  <thead>
                    <tr className="bg-[#f1f5f9]">
                      <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                        Code
                      </th>
                      <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                        Ledger Name
                      </th>
                      <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                        Group
                      </th>
                      <th className="border border-[#cbd5e1] px-3 py-2 text-right">
                        Opening Balance
                      </th>
                      <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                        Description
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data.accounts || []).map((a) => (
                      <tr key={a.id}>
                        <td className="border border-[#e2e8f0] px-3 py-2 font-mono">
                          {a.code}
                        </td>
                        <td className="border border-[#e2e8f0] px-3 py-2 font-semibold">
                          {a.name}
                        </td>
                        <td className="border border-[#e2e8f0] px-3 py-2">
                          {a.groupType}
                        </td>
                        <td className="border border-[#e2e8f0] px-3 py-2 text-right">
                          {fmt(a.openingBalance)}
                        </td>
                        <td className="border border-[#e2e8f0] px-3 py-2 text-[#64748b]">
                          {a.notes || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Posted Vouchers Day Book */}
            <div>
              <h4 className="mb-2 text-xs font-bold uppercase text-[#475569]">
                Posted Journal Vouchers ({periodVouchers.length})
              </h4>
              <div className="table-wrap">
                <table className="w-full border-collapse border border-[#cbd5e1] text-xs">
                  <thead>
                    <tr className="bg-[#f1f5f9]">
                      <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                        Voucher #
                      </th>
                      <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                        Date
                      </th>
                      <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                        Type
                      </th>
                      <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                        Narration
                      </th>
                      <th className="border border-[#cbd5e1] px-3 py-2 text-right">
                        Amount
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {periodVouchers.map((v) => (
                      <tr key={v.id}>
                        <td className="border border-[#e2e8f0] px-3 py-2 font-mono font-semibold">
                          {v.voucherNo}
                        </td>
                        <td className="border border-[#e2e8f0] px-3 py-2">
                          {v.voucherDate}
                        </td>
                        <td className="border border-[#e2e8f0] px-3 py-2">
                          {v.voucherType}
                        </td>
                        <td className="border border-[#e2e8f0] px-3 py-2">
                          {v.narration || "—"}
                        </td>
                        <td className="border border-[#e2e8f0] px-3 py-2 text-right font-semibold">
                          {aed(v.amount)}
                        </td>
                      </tr>
                    ))}
                    {!periodVouchers.length && (
                      <tr>
                        <td
                          colSpan={5}
                          className="p-6 text-center text-[#94a3b8]"
                        >
                          No vouchers posted in this period.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* 6. EXACT PDF PURCHASE REPORT (Barcode | Name | Qty | Unit | Rate | Amt) */}
        {activeReport === "purchase_report" &&
          (() => {
            const totalQty = purchaseRows.reduce((s, r) => s + r.qty, 0);
            const totalAmt = purchaseRows.reduce((s, r) => s + r.amt, 0);
            return (
              <div>
                <div className="mb-3 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      downloadCsv(
                        `purchase-report-${fromDate}-to-${toDate}.csv`,
                        ["Barcode", "Name", "Qty", "Unit", "Rate", "Amt"],
                        purchaseRows.map((r) => [
                          r.barcode,
                          r.name,
                          r.qty.toFixed(2),
                          r.unit,
                          r.rate.toFixed(2),
                          r.amt.toFixed(2),
                        ]),
                      );
                      notify("Purchase Report CSV downloaded");
                    }}
                    className="secondary-button"
                  >
                    Export Purchase Report (.csv)
                  </button>
                </div>
                <div className="table-wrap">
                  <table className="w-full border-collapse border border-[#0f172a] text-xs">
                    <thead>
                      <tr className="bg-[#e2e8f0] font-bold text-[#0f172a]">
                        <th className="border border-[#0f172a] px-2.5 py-2 text-left">
                          Barcode
                        </th>
                        <th className="border border-[#0f172a] px-2.5 py-2 text-left">
                          Name
                        </th>
                        <th className="border border-[#0f172a] px-2.5 py-2 text-right">
                          Qty
                        </th>
                        <th className="border border-[#0f172a] px-2.5 py-2 text-left">
                          Unit
                        </th>
                        <th className="border border-[#0f172a] px-2.5 py-2 text-right">
                          Rate
                        </th>
                        <th className="border border-[#0f172a] px-2.5 py-2 text-right">
                          Amt
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {purchaseRows.map((r, idx) => (
                        <tr key={`${r.barcode}-${idx}`}>
                          <td className="border border-[#94a3b8] px-2.5 py-1.5 font-mono">
                            {r.barcode}
                          </td>
                          <td className="border border-[#94a3b8] px-2.5 py-1.5 font-medium uppercase">
                            {r.name}
                          </td>
                          <td className="border border-[#94a3b8] px-2.5 py-1.5 text-right">
                            {r.qty.toFixed(2)}
                          </td>
                          <td className="border border-[#94a3b8] px-2.5 py-1.5">
                            {r.unit}
                          </td>
                          <td className="border border-[#94a3b8] px-2.5 py-1.5 text-right">
                            {fmt(r.rate)}
                          </td>
                          <td className="border border-[#94a3b8] px-2.5 py-1.5 text-right font-semibold">
                            {fmt(r.amt)}
                          </td>
                        </tr>
                      ))}
                      <tr className="bg-[#f1f5f9] font-bold">
                        <td
                          colSpan={2}
                          className="border border-[#0f172a] px-2.5 py-2"
                        >
                          TOTAL
                        </td>
                        <td className="border border-[#0f172a] px-2.5 py-2 text-right">
                          {totalQty.toFixed(2)}
                        </td>
                        <td className="border border-[#0f172a] px-2.5 py-2" />
                        <td className="border border-[#0f172a] px-2.5 py-2" />
                        <td className="border border-[#0f172a] px-2.5 py-2 text-right">
                          {fmt(totalAmt)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

        {/* 7. EXACT PDF SALES REPORT (Barcode | Supplier Itemcode | Name | Qty | Rate | Amount | Cost | Margin | GP On Sales | GP On Cost) */}
        {activeReport === "sales_gp_report" &&
          (() => {
            const totQty = salesGpRows.reduce((s, r) => s + r.qty, 0);
            const totAmt = salesGpRows.reduce((s, r) => s + r.amount, 0);
            const totCost = salesGpRows.reduce((s, r) => s + r.cost, 0);
            const totMargin = totAmt - totCost;
            return (
              <div>
                <div className="mb-3 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      downloadCsv(
                        `sales-gp-report-${fromDate}-to-${toDate}.csv`,
                        [
                          "Barcode",
                          "Supplier Itemcode",
                          "Name",
                          "Qty",
                          "Rate",
                          "Amount",
                          "Cost",
                          "Margin",
                          "GP On Sales (%)",
                          "GP On Cost (%)",
                        ],
                        salesGpRows.map((r) => [
                          r.barcode,
                          r.supplierItemcode,
                          r.name,
                          r.qty.toFixed(2),
                          r.rate.toFixed(2),
                          r.amount.toFixed(2),
                          r.cost.toFixed(2),
                          r.margin.toFixed(2),
                          r.gpOnSales.toFixed(2),
                          r.gpOnCost.toFixed(2),
                        ]),
                      );
                      notify("Sales & GP Report CSV downloaded");
                    }}
                    className="secondary-button"
                  >
                    Export Sales & GP Report (.csv)
                  </button>
                </div>
                <div className="table-wrap">
                  <table className="w-full border-collapse border border-[#0f172a] text-xs">
                    <thead>
                      <tr className="bg-[#e2e8f0] font-bold text-[#0f172a]">
                        <th className="border border-[#0f172a] px-2 py-2 text-left">
                          Barcode
                        </th>
                        <th className="border border-[#0f172a] px-2 py-2 text-left">
                          Supplier Itemcode
                        </th>
                        <th className="border border-[#0f172a] px-2 py-2 text-left">
                          Name
                        </th>
                        <th className="border border-[#0f172a] px-2 py-2 text-right">
                          Qty
                        </th>
                        <th className="border border-[#0f172a] px-2 py-2 text-right">
                          Rate
                        </th>
                        <th className="border border-[#0f172a] px-2 py-2 text-right">
                          Amount
                        </th>
                        <th className="border border-[#0f172a] px-2 py-2 text-right">
                          Cost
                        </th>
                        <th className="border border-[#0f172a] px-2 py-2 text-right">
                          Margin
                        </th>
                        <th className="border border-[#0f172a] px-2 py-2 text-right">
                          GP On Sales
                        </th>
                        <th className="border border-[#0f172a] px-2 py-2 text-right">
                          GP On Cost
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {salesGpRows.map((r) => (
                        <tr key={`${r.barcode}-${r.name}`}>
                          <td className="border border-[#94a3b8] px-2 py-1.5 font-mono">
                            {r.barcode}
                          </td>
                          <td className="border border-[#94a3b8] px-2 py-1.5">
                            {r.supplierItemcode}
                          </td>
                          <td className="border border-[#94a3b8] px-2 py-1.5 font-medium uppercase">
                            {r.name}
                          </td>
                          <td className="border border-[#94a3b8] px-2 py-1.5 text-right">
                            {r.qty.toFixed(2)}
                          </td>
                          <td className="border border-[#94a3b8] px-2 py-1.5 text-right">
                            {fmt(r.rate)}
                          </td>
                          <td className="border border-[#94a3b8] px-2 py-1.5 text-right font-semibold">
                            {fmt(r.amount)}
                          </td>
                          <td className="border border-[#94a3b8] px-2 py-1.5 text-right">
                            {fmt(r.cost)}
                          </td>
                          <td className="border border-[#94a3b8] px-2 py-1.5 text-right text-[#15803d]">
                            {fmt(r.margin)}
                          </td>
                          <td className="border border-[#94a3b8] px-2 py-1.5 text-right">
                            {r.gpOnSales.toFixed(2)}
                          </td>
                          <td className="border border-[#94a3b8] px-2 py-1.5 text-right">
                            {r.gpOnCost.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                      <tr className="bg-[#f1f5f9] font-bold">
                        <td
                          colSpan={3}
                          className="border border-[#0f172a] px-2 py-2"
                        >
                          TOTAL
                        </td>
                        <td className="border border-[#0f172a] px-2 py-2 text-right">
                          {totQty.toFixed(2)}
                        </td>
                        <td className="border border-[#0f172a] px-2 py-2" />
                        <td className="border border-[#0f172a] px-2 py-2 text-right">
                          {fmt(totAmt)}
                        </td>
                        <td className="border border-[#0f172a] px-2 py-2 text-right">
                          {fmt(totCost)}
                        </td>
                        <td className="border border-[#0f172a] px-2 py-2 text-right">
                          {fmt(totMargin)}
                        </td>
                        <td className="border border-[#0f172a] px-2 py-2 text-right">
                          {totAmt > 0
                            ? ((totMargin / totAmt) * 100).toFixed(2)
                            : "0.00"}
                        </td>
                        <td className="border border-[#0f172a] px-2 py-2 text-right">
                          {totCost > 0
                            ? ((totMargin / totCost) * 100).toFixed(2)
                            : "0.00"}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

        {/* 8. UAE VAT SUMMARY & DETAIL BY EMIRATE */}
        {activeReport === "vat_summary" &&
          (() => {
            const totalOutputVat = vatByEmirate.reduce(
              (s, r) => s + r.vatAmount,
              0,
            );
            const totalTaxable = vatByEmirate.reduce(
              (s, r) => s + r.taxableExVat,
              0,
            );
            const netVatPayable = totalOutputVat - financials.inputVatExpenses;
            return (
              <div className="space-y-6">
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowVatModal(true)}
                    className="secondary-button"
                  >
                    Manage Emirates / VAT Rates
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      downloadCsv(
                        `uae-vat-return-${fromDate}-to-${toDate}.csv`,
                        [
                          "Emirate",
                          "Receipts",
                          "Taxable Sales Ex-VAT (AED)",
                          "Output VAT 5% (AED)",
                          "Total Incl. VAT (AED)",
                        ],
                        vatByEmirate.map((r) => [
                          r.emirate,
                          r.receipts,
                          r.taxableExVat.toFixed(2),
                          r.vatAmount.toFixed(2),
                          r.totalInclVat.toFixed(2),
                        ]),
                      );
                      notify("UAE VAT Emirate report exported");
                    }}
                    className="primary-button"
                  >
                    Export UAE VAT Return (.csv)
                  </button>
                </div>

                <div className="table-wrap">
                  <table className="w-full border-collapse border border-[#cbd5e1] text-sm">
                    <thead>
                      <tr className="bg-[#f1f5f9] text-xs uppercase">
                        <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                          UAE FTA Box 1 — Standard Rated Supplies by Emirate
                        </th>
                        <th className="border border-[#cbd5e1] px-3 py-2 text-right">
                          Receipts
                        </th>
                        <th className="border border-[#cbd5e1] px-3 py-2 text-right">
                          Amount Ex-VAT (AED)
                        </th>
                        <th className="border border-[#cbd5e1] px-3 py-2 text-right">
                          VAT Amount 5% (AED)
                        </th>
                        <th className="border border-[#cbd5e1] px-3 py-2 text-right">
                          Total Incl. VAT (AED)
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {vatByEmirate.map((r) => (
                        <tr key={r.emirate}>
                          <td className="border border-[#e2e8f0] px-3 py-2 font-semibold">
                            {r.emirate}
                          </td>
                          <td className="border border-[#e2e8f0] px-3 py-2 text-right">
                            {r.receipts}
                          </td>
                          <td className="border border-[#e2e8f0] px-3 py-2 text-right">
                            {fmt(r.taxableExVat)}
                          </td>
                          <td className="border border-[#e2e8f0] px-3 py-2 text-right font-semibold">
                            {fmt(r.vatAmount)}
                          </td>
                          <td className="border border-[#e2e8f0] px-3 py-2 text-right">
                            {fmt(r.totalInclVat)}
                          </td>
                        </tr>
                      ))}
                      <tr className="bg-[#f8fafc] font-bold">
                        <td
                          colSpan={2}
                          className="border border-[#cbd5e1] px-3 py-2.5"
                        >
                          Total Output VAT (Sales)
                        </td>
                        <td className="border border-[#cbd5e1] px-3 py-2.5 text-right">
                          {fmt(totalTaxable)}
                        </td>
                        <td className="border border-[#cbd5e1] px-3 py-2.5 text-right">
                          {fmt(totalOutputVat)}
                        </td>
                        <td className="border border-[#cbd5e1] px-3 py-2.5 text-right">
                          {fmt(totalTaxable + totalOutputVat)}
                        </td>
                      </tr>
                      <tr>
                        <td
                          colSpan={3}
                          className="border border-[#e2e8f0] px-3 py-2 font-medium"
                        >
                          Less: Recoverable Input VAT (Purchases & Approved
                          Expenses)
                        </td>
                        <td className="border border-[#e2e8f0] px-3 py-2 text-right text-[#15803d]">
                          -{fmt(financials.inputVatExpenses)}
                        </td>
                        <td className="border border-[#e2e8f0] px-3 py-2" />
                      </tr>
                      <tr className="bg-[#f0fdf4] text-base font-bold">
                        <td
                          colSpan={3}
                          className="border border-[#cbd5e1] px-3 py-3"
                        >
                          Net UAE VAT Payable / (Refundable)
                        </td>
                        <td className="border border-[#cbd5e1] px-3 py-3 text-right">
                          {aed(netVatPayable)}
                        </td>
                        <td className="border border-[#cbd5e1] px-3 py-3" />
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

        {/* 9. Z-REPORTS HISTORY */}
        {activeReport === "z_reports" &&
          (() => {
            const list = (data.zReports || []).filter(
              (z) => z.reportDate >= fromDate && z.reportDate <= toDate,
            );
            return (
              <div className="table-wrap">
                <table className="w-full border-collapse border border-[#cbd5e1] text-xs">
                  <thead>
                    <tr className="bg-[#f1f5f9]">
                      <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                        Z-Number
                      </th>
                      <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                        Date
                      </th>
                      <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                        Closed By
                      </th>
                      <th className="border border-[#cbd5e1] px-3 py-2 text-right">
                        Receipts
                      </th>
                      <th className="border border-[#cbd5e1] px-3 py-2 text-right">
                        Total Sales
                      </th>
                      <th className="border border-[#cbd5e1] px-3 py-2 text-right">
                        VAT
                      </th>
                      <th className="border border-[#cbd5e1] px-3 py-2 text-right">
                        Counted Cash
                      </th>
                      <th className="border border-[#cbd5e1] px-3 py-2 text-right">
                        Variance
                      </th>
                      <th className="border border-[#cbd5e1] px-3 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((z) => (
                      <tr key={z.id}>
                        <td className="border border-[#e2e8f0] px-3 py-2 font-mono font-bold">
                          {z.zNumber}
                        </td>
                        <td className="border border-[#e2e8f0] px-3 py-2">
                          {z.reportDate}
                        </td>
                        <td className="border border-[#e2e8f0] px-3 py-2">
                          {z.closedBy}
                        </td>
                        <td className="border border-[#e2e8f0] px-3 py-2 text-right">
                          {z.receiptCount}
                        </td>
                        <td className="border border-[#e2e8f0] px-3 py-2 text-right font-semibold">
                          {aed(z.totalSales)}
                        </td>
                        <td className="border border-[#e2e8f0] px-3 py-2 text-right">
                          {aed(z.vatCollected)}
                        </td>
                        <td className="border border-[#e2e8f0] px-3 py-2 text-right">
                          {aed(z.countedCash)}
                        </td>
                        <td className="border border-[#e2e8f0] px-3 py-2 text-right font-semibold">
                          {aed(z.cashVariance)}
                        </td>
                        <td className="border border-[#e2e8f0] px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => printBrowserZReport(z)}
                            className="rounded border border-[#cbd5e1] px-2 py-0.5 text-[11px] font-semibold"
                          >
                            Print
                          </button>
                        </td>
                      </tr>
                    ))}
                    {!list.length && (
                      <tr>
                        <td
                          colSpan={9}
                          className="p-8 text-center text-[#94a3b8]"
                        >
                          No Z-Reports closed in this date range.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            );
          })()}

        {/* 10. STOCK SUMMARY & PHYSICAL INVENTORY WORKSHEET */}
        {activeReport === "stock_summary" && (
          <div className="table-wrap">
            <table className="w-full border-collapse border border-[#cbd5e1] text-xs">
              <thead>
                <tr className="bg-[#f1f5f9]">
                  <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                    Barcode
                  </th>
                  <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                    Item Name
                  </th>
                  <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                    Category
                  </th>
                  <th className="border border-[#cbd5e1] px-3 py-2 text-right">
                    System Qty
                  </th>
                  <th className="border border-[#cbd5e1] px-3 py-2 text-right">
                    Cost Rate
                  </th>
                  <th className="border border-[#cbd5e1] px-3 py-2 text-right">
                    Stock Value
                  </th>
                  <th className="border border-[#cbd5e1] px-3 py-2 text-right">
                    Physical Count
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.products.map((p) => (
                  <tr key={p.id}>
                    <td className="border border-[#e2e8f0] px-3 py-2 font-mono">
                      {p.barcode}
                    </td>
                    <td className="border border-[#e2e8f0] px-3 py-2 font-semibold">
                      {p.name}
                    </td>
                    <td className="border border-[#e2e8f0] px-3 py-2">
                      {p.category}
                    </td>
                    <td className="border border-[#e2e8f0] px-3 py-2 text-right">
                      {p.quantity}
                    </td>
                    <td className="border border-[#e2e8f0] px-3 py-2 text-right">
                      {fmt(p.cost || 0)}
                    </td>
                    <td className="border border-[#e2e8f0] px-3 py-2 text-right font-semibold">
                      {fmt((p.cost || 0) * p.quantity)}
                    </td>
                    <td className="border border-[#e2e8f0] px-3 py-2" />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* 11. PARKED QUICKBOOKS VIEWS (CUSTOMER SALES, SUPPLIER BALANCES, CASH FLOW, AUDIT LOG) */}
        {activeReport === "customer_sales" && (
          <div className="table-wrap">
            <table className="w-full border-collapse border border-[#cbd5e1] text-xs">
              <thead>
                <tr className="bg-[#f1f5f9]">
                  <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                    Invoice #
                  </th>
                  <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                    Date
                  </th>
                  <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                    Customer
                  </th>
                  <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                    TRN
                  </th>
                  <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                    Emirate
                  </th>
                  <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                    Status
                  </th>
                  <th className="border border-[#cbd5e1] px-3 py-2 text-right">
                    Total
                  </th>
                </tr>
              </thead>
              <tbody>
                {periodSales.map((s) => (
                  <tr key={s.id}>
                    <td className="border border-[#e2e8f0] px-3 py-2 font-mono font-semibold">
                      {s.id}
                    </td>
                    <td className="border border-[#e2e8f0] px-3 py-2">
                      {localDate(new Date(s.at))}
                    </td>
                    <td className="border border-[#e2e8f0] px-3 py-2">
                      {s.customerName || "Walk-in Customer"}
                    </td>
                    <td className="border border-[#e2e8f0] px-3 py-2 font-mono">
                      {s.customerTrn || "—"}
                    </td>
                    <td className="border border-[#e2e8f0] px-3 py-2">
                      {s.emirate || "Dubai"}
                    </td>
                    <td className="border border-[#e2e8f0] px-3 py-2 capitalize">
                      {s.paymentStatus || "paid"}
                    </td>
                    <td className="border border-[#e2e8f0] px-3 py-2 text-right font-semibold">
                      {aed(s.total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {activeReport === "supplier_balances" && (
          <div className="table-wrap">
            <table className="w-full border-collapse border border-[#cbd5e1] text-xs">
              <thead>
                <tr className="bg-[#f1f5f9]">
                  <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                    Supplier / Merchant
                  </th>
                  <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                    TRN
                  </th>
                  <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                    Terms
                  </th>
                  <th className="border border-[#cbd5e1] px-3 py-2 text-right">
                    Total Paid
                  </th>
                  <th className="border border-[#cbd5e1] px-3 py-2 text-right">
                    Unpaid Balance
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.merchants.map((m) => (
                  <tr key={m.id}>
                    <td className="border border-[#e2e8f0] px-3 py-2 font-semibold">
                      {m.name}
                    </td>
                    <td className="border border-[#e2e8f0] px-3 py-2 font-mono">
                      {m.trn || "—"}
                    </td>
                    <td className="border border-[#e2e8f0] px-3 py-2">
                      {m.paymentTerms || "Due on receipt"}
                    </td>
                    <td className="border border-[#e2e8f0] px-3 py-2 text-right">
                      {aed(m.paid)}
                    </td>
                    <td className="border border-[#e2e8f0] px-3 py-2 text-right font-bold text-[#dc2626]">
                      {aed(m.balance)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {activeReport === "cash_flow" && (
          <div className="mx-auto max-w-2xl">
            <table className="w-full border-collapse border border-[#cbd5e1] text-sm">
              <tbody>
                <tr className="bg-[#f1f5f9] font-bold">
                  <td className="border border-[#cbd5e1] px-3 py-2">
                    Cash & Bank Inflows / Outflows
                  </td>
                  <td className="border border-[#cbd5e1] px-3 py-2 text-right">
                    Amount (AED)
                  </td>
                </tr>
                <tr>
                  <td className="border border-[#e2e8f0] px-3 py-2">
                    Operating Cash & Card Sales Collected
                  </td>
                  <td className="border border-[#e2e8f0] px-3 py-2 text-right">
                    {fmt(financials.totalCollected)}
                  </td>
                </tr>
                <tr>
                  <td className="border border-[#e2e8f0] px-3 py-2">
                    Operating & Direct Expenses Paid
                  </td>
                  <td className="border border-[#e2e8f0] px-3 py-2 text-right text-[#dc2626]">
                    -
                    {fmt(
                      financials.directExpenses + financials.indirectExpenses,
                    )}
                  </td>
                </tr>
                <tr>
                  <td className="border border-[#e2e8f0] px-3 py-2">
                    Rent Hold & Fixed Asset Outflows
                  </td>
                  <td className="border border-[#e2e8f0] px-3 py-2 text-right text-[#dc2626]">
                    -
                    {fmt(
                      financials.rentHoldAdditions +
                        financials.fixedAssetAdditions,
                    )}
                  </td>
                </tr>
                <tr className="bg-[#f0fdf4] font-bold">
                  <td className="border border-[#cbd5e1] px-3 py-2.5">
                    Closing Cash & Bank Position
                  </td>
                  <td className="border border-[#cbd5e1] px-3 py-2.5 text-right">
                    {aed(ledgerSummary.cashBalance + ledgerSummary.bankBalance)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}

        {activeReport === "audit_log" && (
          <div className="table-wrap">
            <table className="w-full border-collapse border border-[#cbd5e1] text-xs">
              <thead>
                <tr className="bg-[#f1f5f9]">
                  <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                    Timestamp
                  </th>
                  <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                    Type
                  </th>
                  <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                    Title & Detail
                  </th>
                  <th className="border border-[#cbd5e1] px-3 py-2 text-left">
                    User
                  </th>
                  <th className="border border-[#cbd5e1] px-3 py-2 text-right">
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.history
                  .filter((h) => {
                    const k = localDate(new Date(h.at));
                    return k >= fromDate && k <= toDate;
                  })
                  .map((h) => (
                    <tr key={h.id}>
                      <td className="border border-[#e2e8f0] px-3 py-2">
                        {new Date(h.at).toLocaleString("en-GB")}
                      </td>
                      <td className="border border-[#e2e8f0] px-3 py-2 font-semibold">
                        {h.type}
                      </td>
                      <td className="border border-[#e2e8f0] px-3 py-2">
                        {h.title} — {h.detail}
                      </td>
                      <td className="border border-[#e2e8f0] px-3 py-2">
                        {h.actor || "System"}
                      </td>
                      <td className="border border-[#e2e8f0] px-3 py-2 text-right">
                        {h.amount != null ? aed(h.amount) : "—"}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
