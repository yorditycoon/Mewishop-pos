import { useMemo, useState } from "react";
import { loadHardwareSettings, printBrowserZReport } from "./hardware";
import type { StaffPermissions, ZReport } from "./api";

export type ReportProduct = {
  id: string;
  barcode: string;
  name: string;
  category: string;
  type: "variant" | "quantity";
  size?: string;
  color?: string;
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
  subtotal: number;
  discount: number;
  total: number;
  profit?: number;
  items: { productId: string; name: string; quantity: number; price: number }[];
};

export type ReportMerchant = {
  id: string;
  name: string;
  contact: string;
  phone: string;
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
  description: string;
  category: string;
  merchant: string;
  amount: number;
  method: "Cash" | "Card" | "Bank transfer";
  classification: "operating" | "asset";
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
};

type ReportTab = "mis" | "inventory" | "vat" | "audit" | "exports";

const aed = (n: number) =>
  `${n < 0 ? "-" : ""}AED ${new Intl.NumberFormat("en-AE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(n))}`;

const pct = (part: number, whole: number) =>
  whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "0.0%";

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

function summarizePeriod(
  sales: ReportSale[],
  expenses: ReportExpense[],
  from: string,
  to: string,
  canViewFinancials: boolean,
) {
  const periodSales = sales.filter((s) => {
    const key = localDate(new Date(s.at));
    return key >= from && key <= to;
  });
  const periodExpenses = expenses.filter(
    (e) => e.status === "approved" && e.date >= from && e.date <= to,
  );

  const grossSales = periodSales.reduce((s, x) => s + x.subtotal, 0);
  const netRevenue = periodSales.reduce((s, x) => s + x.total, 0);
  const discounts = Math.max(0, grossSales - netRevenue);
  const grossProfit = canViewFinancials
    ? periodSales.reduce((s, x) => s + (x.profit || 0), 0)
    : 0;
  const cogs = canViewFinancials ? Math.max(0, netRevenue - grossProfit) : 0;

  const operatingExpenses = periodExpenses.filter(
    (e) => e.classification === "operating",
  );
  const assetPurchases = periodExpenses.filter(
    (e) => e.classification === "asset",
  );
  const totalOpEx = operatingExpenses.reduce((s, e) => s + e.amount, 0);
  const totalCapEx = assetPurchases.reduce((s, e) => s + e.amount, 0);
  const netOperatingProfit = canViewFinancials ? grossProfit - totalOpEx : 0;

  return {
    periodSales,
    periodExpenses,
    operatingExpenses,
    assetPurchases,
    grossSales,
    netRevenue,
    discounts,
    cogs,
    grossProfit,
    totalOpEx,
    totalCapEx,
    netOperatingProfit,
  };
}

export default function Reports({
  data,
  permissions,
  notify,
}: {
  data: ReportState;
  permissions: StaffPermissions;
  notify: (msg: string) => void;
}) {
  const now = new Date();
  const [tab, setTab] = useState<ReportTab>("mis");
  const [fromDate, setFromDate] = useState(
    localDate(new Date(now.getFullYear(), now.getMonth(), 1)),
  );
  const [toDate, setToDate] = useState(localDate(now));
  const [breakdownView, setBreakdownView] = useState<
    "product" | "category" | "cashier" | "payment"
  >("product");
  const [inventoryView, setInventoryView] = useState<
    "valuation" | "low" | "dead"
  >("valuation");
  const [auditType, setAuditType] = useState("All");
  const [auditActor, setAuditActor] = useState("All");
  const [auditSearch, setAuditSearch] = useState("");

  const hw = loadHardwareSettings();
  const vatRate = hw.vatRate || 5;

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

  const current = useMemo(
    () =>
      summarizePeriod(
        data.sales,
        data.expenses,
        fromDate,
        toDate,
        permissions.viewFinancials,
      ),
    [data.sales, data.expenses, fromDate, toDate, permissions.viewFinancials],
  );

  const previous = useMemo(
    () =>
      summarizePeriod(
        data.sales,
        data.expenses,
        prevFrom,
        prevTo,
        permissions.viewFinancials,
      ),
    [data.sales, data.expenses, prevFrom, prevTo, permissions.viewFinancials],
  );

  const opExByCategory = useMemo(() => {
    const map: Record<string, number> = {};
    current.operatingExpenses.forEach((e) => {
      map[e.category] = (map[e.category] || 0) + e.amount;
    });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [current.operatingExpenses]);

  const productMap = useMemo(() => {
    const map = new Map<string, ReportProduct>();
    data.products.forEach((p) => map.set(p.id, p));
    return map;
  }, [data.products]);

  const salesByProduct = useMemo(() => {
    const map: Record<
      string,
      {
        name: string;
        category: string;
        units: number;
        revenue: number;
        cost: number;
      }
    > = {};
    current.periodSales.forEach((sale) => {
      const discountFactor = sale.subtotal > 0 ? sale.total / sale.subtotal : 1;
      sale.items.forEach((item) => {
        const prod = productMap.get(item.productId);
        const key = item.productId || item.name;
        if (!map[key]) {
          map[key] = {
            name: item.name,
            category: prod?.category || "Other",
            units: 0,
            revenue: 0,
            cost: 0,
          };
        }
        map[key].units += item.quantity;
        map[key].revenue += item.quantity * item.price * discountFactor;
        map[key].cost += item.quantity * (prod?.cost || 0);
      });
    });
    return Object.values(map).sort((a, b) => b.revenue - a.revenue);
  }, [current.periodSales, productMap]);

  const salesByCategory = useMemo(() => {
    const map: Record<
      string,
      { units: number; revenue: number; cost: number }
    > = {};
    salesByProduct.forEach((p) => {
      if (!map[p.category]) {
        map[p.category] = { units: 0, revenue: 0, cost: 0 };
      }
      map[p.category].units += p.units;
      map[p.category].revenue += p.revenue;
      map[p.category].cost += p.cost;
    });
    return Object.entries(map).sort((a, b) => b[1].revenue - a[1].revenue);
  }, [salesByProduct]);

  const salesByCashier = useMemo(() => {
    const map: Record<
      string,
      { receipts: number; units: number; revenue: number }
    > = {};
    current.periodSales.forEach((s) => {
      if (!map[s.cashier]) {
        map[s.cashier] = { receipts: 0, units: 0, revenue: 0 };
      }
      map[s.cashier].receipts += 1;
      map[s.cashier].units += s.items.reduce((n, i) => n + i.quantity, 0);
      map[s.cashier].revenue += s.total;
    });
    return Object.entries(map).sort((a, b) => b[1].revenue - a[1].revenue);
  }, [current.periodSales]);

  const salesByPayment = useMemo(() => {
    const map: Record<string, { receipts: number; revenue: number }> = {};
    current.periodSales.forEach((s) => {
      const m = s.method || "Other";
      if (!map[m]) map[m] = { receipts: 0, revenue: 0 };
      map[m].receipts += 1;
      map[m].revenue += s.total;
    });
    return Object.entries(map).sort((a, b) => b[1].revenue - a[1].revenue);
  }, [current.periodSales]);

  const totalPayables = data.merchants.reduce((s, m) => s + m.balance, 0);
  const totalPaidMerchants = data.merchants.reduce((s, m) => s + m.paid, 0);

  // --- TAB 2: INVENTORY (IAS 2) ---
  const totalUnitsInStock = data.products.reduce((s, p) => s + p.quantity, 0);
  const totalStockCost = data.products.reduce(
    (s, p) => s + (p.cost || 0) * p.quantity,
    0,
  );
  const totalStockRetail = data.products.reduce(
    (s, p) => s + p.price * p.quantity,
    0,
  );

  const soldProductIds = useMemo(() => {
    const set = new Set<string>();
    current.periodSales.forEach((s) =>
      s.items.forEach((i) => set.add(i.productId)),
    );
    return set;
  }, [current.periodSales]);

  const lowOrOutStock = useMemo(
    () =>
      data.products
        .filter((p) => p.quantity <= p.lowAt)
        .sort((a, b) => a.quantity - b.quantity),
    [data.products],
  );

  const deadStock = useMemo(
    () =>
      data.products
        .filter((p) => p.quantity > 0 && !soldProductIds.has(p.id))
        .sort(
          (a, b) =>
            (b.cost || b.price) * b.quantity - (a.cost || a.price) * a.quantity,
        ),
    [data.products, soldProductIds],
  );

  const inventoryByCategory = useMemo(() => {
    const map: Record<
      string,
      { skus: number; units: number; costValue: number; retailValue: number }
    > = {};
    data.products.forEach((p) => {
      if (!map[p.category]) {
        map[p.category] = { skus: 0, units: 0, costValue: 0, retailValue: 0 };
      }
      map[p.category].skus += 1;
      map[p.category].units += p.quantity;
      map[p.category].costValue += (p.cost || 0) * p.quantity;
      map[p.category].retailValue += p.price * p.quantity;
    });
    return Object.entries(map).sort((a, b) => b[1].costValue - a[1].costValue);
  }, [data.products]);

  // --- TAB 3: UAE VAT & DAILY SETTLEMENTS ---
  const vatCollected =
    hw.showVat && vatRate > 0
      ? current.netRevenue - current.netRevenue / (1 + vatRate / 100)
      : 0;
  const netSalesExVat = current.netRevenue - vatCollected;

  const dailySettlements = useMemo(() => {
    const map: Record<
      string,
      { receipts: number; cash: number; card: number; total: number }
    > = {};
    current.periodSales.forEach((s) => {
      const key = localDate(new Date(s.at));
      if (!map[key]) map[key] = { receipts: 0, cash: 0, card: 0, total: 0 };
      map[key].receipts += 1;
      if (s.method === "Cash") map[key].cash += s.total;
      else map[key].card += s.total;
      map[key].total += s.total;
    });
    return Object.entries(map).sort((a, b) => b[0].localeCompare(a[0]));
  }, [current.periodSales]);

  const zReportsInRange = useMemo(
    () =>
      (data.zReports || []).filter(
        (z) => z.reportDate >= fromDate && z.reportDate <= toDate,
      ),
    [data.zReports, fromDate, toDate],
  );

  // --- TAB 4: AUDIT LOG ---
  const historyInRange = useMemo(
    () =>
      data.history.filter((h) => {
        const key = localDate(new Date(h.at));
        return key >= fromDate && key <= toDate;
      }),
    [data.history, fromDate, toDate],
  );

  const auditTypes = useMemo(
    () => ["All", ...Array.from(new Set(historyInRange.map((h) => h.type)))],
    [historyInRange],
  );

  const auditActors = useMemo(
    () => [
      "All",
      ...Array.from(new Set(historyInRange.map((h) => h.actor || "System"))),
    ],
    [historyInRange],
  );

  const filteredAudit = useMemo(
    () =>
      historyInRange.filter(
        (h) =>
          (auditType === "All" || h.type === auditType) &&
          (auditActor === "All" || (h.actor || "System") === auditActor) &&
          `${h.title} ${h.detail} ${h.actor || ""} ${h.type}`
            .toLowerCase()
            .includes(auditSearch.toLowerCase()),
      ),
    [historyInRange, auditType, auditActor, auditSearch],
  );

  // --- EXPORT & PRINT HANDLERS ---
  function exportSalesJournal() {
    const rows = dailySettlements.map(([date, d]) => {
      const daySales = current.periodSales.filter(
        (s) => localDate(new Date(s.at)) === date,
      );
      const dayGross = daySales.reduce((s, x) => s + x.subtotal, 0);
      const dayDisc = Math.max(0, dayGross - d.total);
      const dayVat =
        hw.showVat && vatRate > 0 ? d.total - d.total / (1 + vatRate / 100) : 0;
      const dayProfit = daySales.reduce((s, x) => s + (x.profit || 0), 0);
      const dayCogs = permissions.viewFinancials
        ? Math.max(0, d.total - dayProfit)
        : 0;
      return [
        date,
        d.receipts,
        d.cash.toFixed(2),
        d.card.toFixed(2),
        dayGross.toFixed(2),
        dayDisc.toFixed(2),
        (d.total - dayVat).toFixed(2),
        dayVat.toFixed(2),
        d.total.toFixed(2),
        ...(permissions.viewFinancials ? [dayCogs.toFixed(2)] : []),
      ];
    });
    downloadCsv(
      `sales-cogs-journal-${fromDate}-to-${toDate}.csv`,
      [
        "Date",
        "Receipts",
        "Cash (AED)",
        "Card / Bank Settlement (AED)",
        "Gross Sales (AED)",
        "Discounts (AED)",
        "Net Sales Ex-VAT (AED)",
        "VAT Collected (AED)",
        "Total Collected (AED)",
        ...(permissions.viewFinancials ? ["COGS (AED)"] : []),
      ],
      rows,
    );
    notify("Sales & COGS Summary Journal exported");
  }

  function exportExpensesLedger() {
    downloadCsv(
      `expenses-assets-ledger-${fromDate}-to-${toDate}.csv`,
      [
        "Date",
        "Classification",
        "Category",
        "Description",
        "Merchant",
        "Payment Method",
        "Receipt #",
        "Amount (AED)",
        "Recorded By",
        "Status",
      ],
      current.periodExpenses.map((e) => [
        e.date,
        e.classification === "asset"
          ? "Fixed Asset (CapEx)"
          : "Operating Expense",
        e.category,
        e.description,
        e.merchant,
        e.method,
        e.receiptNumber || "",
        e.amount.toFixed(2),
        e.createdBy,
        e.status,
      ]),
    );
    notify("Expenses & Assets Ledger exported");
  }

  function exportInventoryValuation() {
    downloadCsv(
      `inventory-valuation-IAS2-${toDate}.csv`,
      [
        "Barcode",
        "Product Name",
        "Category",
        "Size",
        "Color",
        "Qty On Hand",
        ...(permissions.viewFinancials
          ? ["Unit Cost (AED)", "Total Cost Value (AED)"]
          : []),
        "Selling Price (AED)",
        "Total Retail Value (AED)",
        "Physical Count",
        "Variance",
      ],
      data.products.map((p) => [
        p.barcode,
        p.name,
        p.category,
        p.size || "",
        p.color || "",
        p.quantity,
        ...(permissions.viewFinancials
          ? [(p.cost || 0).toFixed(2), ((p.cost || 0) * p.quantity).toFixed(2)]
          : []),
        p.price.toFixed(2),
        (p.price * p.quantity).toFixed(2),
        "",
        "",
      ]),
    );
    notify("IAS 2 Inventory Valuation exported");
  }

  function exportSupplierPayables() {
    downloadCsv(
      `supplier-payables-${toDate}.csv`,
      [
        "Merchant",
        "Contact",
        "Phone",
        "Payment Terms",
        "Total Paid (AED)",
        "Outstanding Payable (AED)",
      ],
      data.merchants.map((m) => [
        m.name,
        m.contact,
        m.phone,
        m.paymentTerms || "Due on receipt",
        m.paid.toFixed(2),
        m.balance.toFixed(2),
      ]),
    );
    notify("Supplier Payables exported");
  }

  function exportDailySettlements() {
    downloadCsv(
      `daily-settlements-${fromDate}-to-${toDate}.csv`,
      [
        "Date",
        "Receipts",
        "Cash (AED)",
        "Card / Bank Settlement (AED)",
        "Total (AED)",
      ],
      dailySettlements.map(([date, d]) => [
        date,
        d.receipts,
        d.cash.toFixed(2),
        d.card.toFixed(2),
        d.total.toFixed(2),
      ]),
    );
    notify("Daily Settlements exported");
  }

  function exportZReports() {
    downloadCsv(
      `z-reports-${fromDate}-to-${toDate}.csv`,
      [
        "Z-Number",
        "Date",
        "Closed By",
        "First Receipt",
        "Last Receipt",
        "Receipts",
        "Gross Sales (AED)",
        "Discounts (AED)",
        "Net Taxable (AED)",
        "VAT Collected (AED)",
        "Total Sales (AED)",
        "Cash Sales (AED)",
        "Card Sales (AED)",
        "Opening Float (AED)",
        "Cash Paid Out (AED)",
        "Expected Cash (AED)",
        "Counted Cash (AED)",
        "Variance (AED)",
        "Notes",
      ],
      zReportsInRange.map((z) => [
        z.zNumber,
        z.reportDate,
        z.closedBy,
        z.firstReceipt || "",
        z.lastReceipt || "",
        z.receiptCount,
        z.grossSales.toFixed(2),
        z.discounts.toFixed(2),
        z.netTaxable.toFixed(2),
        z.vatCollected.toFixed(2),
        z.totalSales.toFixed(2),
        z.cashSales.toFixed(2),
        z.cardSales.toFixed(2),
        z.openingFloat.toFixed(2),
        z.cashPaidOut.toFixed(2),
        z.expectedCash.toFixed(2),
        z.countedCash.toFixed(2),
        z.cashVariance.toFixed(2),
        z.notes || "",
      ]),
    );
    notify("Z-Reports exported");
  }

  function exportAuditLog() {
    downloadCsv(
      `audit-log-${fromDate}-to-${toDate}.csv`,
      [
        "Timestamp",
        "Event Type",
        "Title",
        "Details",
        "Staff Member",
        "Amount (AED)",
      ],
      filteredAudit.map((h) => [
        h.at,
        h.type,
        h.title,
        h.detail,
        h.actor || "System",
        h.amount != null ? h.amount.toFixed(2) : "",
      ]),
    );
    notify("Audit Log exported");
  }

  function printPhysicalWorksheet() {
    const win = window.open("", "_blank", "width=900,height=700");
    if (!win) return;
    const rows = data.products
      .map(
        (p) => `
      <tr>
        <td>${p.barcode}</td>
        <td><strong>${p.name}</strong><br/><small>${[p.size, p.color].filter(Boolean).join(" / ")}</small></td>
        <td>${p.category}</td>
        <td style="text-align:right">${p.quantity}</td>
        <td style="border-bottom:1px solid #999"></td>
        <td style="border-bottom:1px solid #999"></td>
      </tr>`,
      )
      .join("");
    win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Physical Inventory Worksheet - ${toDate}</title>
  <style>
    body { font-family: Arial, sans-serif; padding: 24px; color: #111; }
    h1 { margin: 0 0 4px; font-size: 20px; }
    p { margin: 0 0 16px; color: #555; font-size: 12px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #ddd; padding: 8px; text-align: left; }
    th { background: #f3f4f6; }
  </style>
</head>
<body>
  <h1>${hw.shopName || "Mewi General Trading LLC"} — Physical Inventory Count Sheet</h1>
  <p>As of ${toDate} · IAS 2 Stock Verification · Total SKUs: ${data.products.length} · System Units: ${totalUnitsInStock}</p>
  <table>
    <thead>
      <tr>
        <th>Barcode</th>
        <th>Product / Variant</th>
        <th>Category</th>
        <th style="text-align:right">System Qty</th>
        <th style="width:110px">Physical Count</th>
        <th style="width:110px">Variance</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
  <script>window.onload = function(){ window.print(); };</script>
</body>
</html>`);
    win.document.close();
  }

  function printAuditLogPdf() {
    const win = window.open("", "_blank", "width=950,height=700");
    if (!win) return;
    const rows = filteredAudit
      .map(
        (h) => `
      <tr>
        <td style="white-space:nowrap">${new Date(h.at).toLocaleString("en-GB")}</td>
        <td>${h.type}</td>
        <td><strong>${h.title}</strong><br/><small>${h.detail}</small></td>
        <td>${h.actor || "System"}</td>
        <td style="text-align:right">${h.amount != null ? aed(h.amount) : "—"}</td>
      </tr>`,
      )
      .join("");
    win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Audit Log - ${fromDate} to ${toDate}</title>
  <style>
    body { font-family: Arial, sans-serif; padding: 24px; color: #111; }
    h1 { margin: 0 0 4px; font-size: 20px; }
    p { margin: 0 0 16px; color: #555; font-size: 12px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { border: 1px solid #ddd; padding: 7px; text-align: left; }
    th { background: #f3f4f6; }
  </style>
</head>
<body>
  <h1>${hw.shopName || "Mewi General Trading LLC"} — Compliance Audit Log</h1>
  <p>Period: ${fromDate} to ${toDate} · Events: ${filteredAudit.length} · Generated: ${new Date().toLocaleString("en-GB")}</p>
  <table>
    <thead>
      <tr>
        <th>Timestamp</th>
        <th>Event</th>
        <th>Action & Details</th>
        <th>Staff</th>
        <th style="text-align:right">Amount</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
  <script>window.onload = function(){ window.print(); };</script>
</body>
</html>`);
    win.document.close();
  }

  return (
    <div className="mx-auto max-w-[1400px]">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">IFRS & Management</p>
          <h2 className="font-display text-3xl">Reports & Accountant Pack</h2>
          <p className="mt-2 text-sm text-[#687168]">
            IAS 1 Profit & Loss, IAS 2 Inventory Valuation, UAE VAT, Z-Reports,
            Audit Log, and QuickBooks/Zoho/Tally exports.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="field-label w-36">
            From
            <input
              type="date"
              value={fromDate}
              onChange={(e) => e.target.value && setFromDate(e.target.value)}
            />
          </label>
          <label className="field-label w-36">
            To
            <input
              type="date"
              value={toDate}
              onChange={(e) => e.target.value && setToDate(e.target.value)}
            />
          </label>
        </div>
      </div>

      <div className="mb-6 flex flex-wrap gap-1 rounded-xl bg-[#e8ebe4] p-1">
        {(
          [
            { id: "mis", label: "Management & MIS (IAS 1)" },
            { id: "inventory", label: "Inventory (IAS 2)" },
            { id: "vat", label: "UAE VAT & Z-Reports" },
            { id: "audit", label: "Audit Log" },
            { id: "exports", label: "Accountant Exports" },
          ] as { id: ReportTab; label: string }[]
        ).map((item) => (
          <button
            key={item.id}
            onClick={() => setTab(item.id)}
            className={`tab-button ${tab === item.id ? "active" : ""}`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* TAB 1: MANAGEMENT & MIS REPORTS (IAS 1) */}
      {tab === "mis" && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="card bg-[#166534] p-5 text-white">
              <p className="text-xs text-white/65">Net Revenue</p>
              <div className="mt-1 font-display text-2xl">
                {aed(current.netRevenue)}
              </div>
              <p className="mt-1 text-[11px] text-[#86efac]">
                {current.periodSales.length} receipts · {aed(current.discounts)}{" "}
                discounts
              </p>
            </div>
            <div className="card p-5">
              <p className="text-xs text-[#64748b]">Gross Profit (IAS 1)</p>
              <div className="mt-1 font-display text-2xl">
                {permissions.viewFinancials
                  ? aed(current.grossProfit)
                  : "Restricted"}
              </div>
              <p className="mt-1 text-[11px] text-[#15803d]">
                {permissions.viewFinancials
                  ? `${pct(current.grossProfit, current.netRevenue)} margin · COGS ${aed(current.cogs)}`
                  : "Enable financials permission"}
              </p>
            </div>
            <div className="card p-5">
              <p className="text-xs text-[#64748b]">Operating Expenses</p>
              <div className="mt-1 font-display text-2xl">
                {aed(current.totalOpEx)}
              </div>
              <p className="mt-1 text-[11px] text-[#64748b]">
                {pct(current.totalOpEx, current.netRevenue)} of net revenue
              </p>
            </div>
            <div className="card p-5">
              <p className="text-xs text-[#64748b]">Net Operating Profit</p>
              <div
                className={`mt-1 font-display text-2xl ${current.netOperatingProfit < 0 ? "text-[#dc2626]" : "text-[#0f172a]"}`}
              >
                {permissions.viewFinancials
                  ? aed(current.netOperatingProfit)
                  : "Restricted"}
              </div>
              <p className="mt-1 text-[11px] text-[#64748b]">
                Asset purchases (CapEx): {aed(current.totalCapEx)}
              </p>
            </div>
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <section className="card p-5 md:p-6">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h3 className="section-title">
                    Profit & Loss Statement (IAS 1)
                  </h3>
                  <p className="mt-0.5 text-xs text-[#64748b]">
                    {fromDate} to {toDate}
                  </p>
                </div>
                <span className="badge success">% of Income</span>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Line Item</th>
                      <th className="text-right">Amount</th>
                      <th className="text-right">% Income</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>Gross Sales Revenue</td>
                      <td className="text-right">{aed(current.grossSales)}</td>
                      <td className="text-right text-xs text-[#64748b]">
                        {pct(current.grossSales, current.netRevenue)}
                      </td>
                    </tr>
                    <tr>
                      <td>Less: Sales Discounts</td>
                      <td className="text-right text-[#dc2626]">
                        -{aed(current.discounts)}
                      </td>
                      <td className="text-right text-xs text-[#64748b]">
                        {pct(current.discounts, current.netRevenue)}
                      </td>
                    </tr>
                    <tr className="bg-[#f8fafc] font-semibold">
                      <td>Net Revenue</td>
                      <td className="text-right">{aed(current.netRevenue)}</td>
                      <td className="text-right text-xs">100.0%</td>
                    </tr>
                    {permissions.viewFinancials && (
                      <>
                        <tr>
                          <td>Less: Cost of Goods Sold (COGS)</td>
                          <td className="text-right">-{aed(current.cogs)}</td>
                          <td className="text-right text-xs text-[#64748b]">
                            {pct(current.cogs, current.netRevenue)}
                          </td>
                        </tr>
                        <tr className="bg-[#f0fdf4] font-semibold text-[#166534]">
                          <td>Gross Profit</td>
                          <td className="text-right">
                            {aed(current.grossProfit)}
                          </td>
                          <td className="text-right text-xs">
                            {pct(current.grossProfit, current.netRevenue)}
                          </td>
                        </tr>
                      </>
                    )}
                    {opExByCategory.map(([cat, amt]) => (
                      <tr key={cat}>
                        <td className="pl-4 text-xs text-[#475569]">
                          Expense · {cat}
                        </td>
                        <td className="text-right text-xs">{aed(amt)}</td>
                        <td className="text-right text-xs text-[#64748b]">
                          {pct(amt, current.netRevenue)}
                        </td>
                      </tr>
                    ))}
                    <tr className="font-semibold">
                      <td>Total Operating Expenses</td>
                      <td className="text-right">-{aed(current.totalOpEx)}</td>
                      <td className="text-right text-xs text-[#64748b]">
                        {pct(current.totalOpEx, current.netRevenue)}
                      </td>
                    </tr>
                    {permissions.viewFinancials && (
                      <tr className="border-t-2 border-[#0f172a] text-base font-bold">
                        <td>Net Operating Profit</td>
                        <td className="text-right">
                          {aed(current.netOperatingProfit)}
                        </td>
                        <td className="text-right text-xs">
                          {pct(current.netOperatingProfit, current.netRevenue)}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="mt-4 rounded-xl bg-[#f8fafc] p-3 text-xs text-[#64748b]">
                <strong>IAS 16 Capital Expenditure Note:</strong> Fixed Asset
                purchases ({aed(current.totalCapEx)}) are excluded from
                operating profit above.
              </div>
            </section>

            <section className="card p-5 md:p-6">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h3 className="section-title">Comparative P&L</h3>
                  <p className="mt-0.5 text-xs text-[#64748b]">
                    Current ({fromDate} → {toDate}) vs. Prior ({prevFrom} →{" "}
                    {prevTo})
                  </p>
                </div>
                <span className="badge">Period vs. Prior</span>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Metric</th>
                      <th className="text-right">Current</th>
                      <th className="text-right">Prior Period</th>
                      <th className="text-right">Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      {
                        label: "Net Revenue",
                        cur: current.netRevenue,
                        prev: previous.netRevenue,
                      },
                      ...(permissions.viewFinancials
                        ? [
                            {
                              label: "COGS",
                              cur: current.cogs,
                              prev: previous.cogs,
                            },
                            {
                              label: "Gross Profit",
                              cur: current.grossProfit,
                              prev: previous.grossProfit,
                            },
                          ]
                        : []),
                      {
                        label: "Operating Expenses",
                        cur: current.totalOpEx,
                        prev: previous.totalOpEx,
                      },
                      ...(permissions.viewFinancials
                        ? [
                            {
                              label: "Net Operating Profit",
                              cur: current.netOperatingProfit,
                              prev: previous.netOperatingProfit,
                            },
                          ]
                        : []),
                      {
                        label: "Asset Purchases (CapEx)",
                        cur: current.totalCapEx,
                        prev: previous.totalCapEx,
                      },
                    ].map((row) => {
                      const diff = row.cur - row.prev;
                      const diffPct =
                        row.prev !== 0
                          ? `${diff >= 0 ? "+" : ""}${((diff / Math.abs(row.prev)) * 100).toFixed(1)}%`
                          : row.cur > 0
                            ? "New"
                            : "0.0%";
                      return (
                        <tr key={row.label}>
                          <td className="font-medium">{row.label}</td>
                          <td className="text-right font-semibold">
                            {aed(row.cur)}
                          </td>
                          <td className="text-right text-[#64748b]">
                            {aed(row.prev)}
                          </td>
                          <td
                            className={`text-right text-xs font-semibold ${
                              diff > 0
                                ? "text-[#15803d]"
                                : diff < 0
                                  ? "text-[#dc2626]"
                                  : "text-[#64748b]"
                            }`}
                          >
                            {diff >= 0 ? "+" : ""}
                            {aed(diff)} ({diffPct})
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          <section className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e8f0] p-5">
              <div>
                <h3 className="section-title">Sales & Margin Breakdown</h3>
                <p className="mt-0.5 text-xs text-[#64748b]">
                  Analyze performance by product, category, cashier, or payment
                  method.
                </p>
              </div>
              <div className="flex flex-wrap gap-1 rounded-xl bg-[#f1f5f9] p-1">
                {(
                  [
                    { id: "product", label: "By Product" },
                    { id: "category", label: "By Category" },
                    { id: "cashier", label: "By Cashier" },
                    { id: "payment", label: "By Payment" },
                  ] as const
                ).map((b) => (
                  <button
                    key={b.id}
                    onClick={() => setBreakdownView(b.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      breakdownView === b.id
                        ? "bg-white text-[#0f172a] shadow-sm"
                        : "text-[#64748b]"
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="table-wrap">
              {breakdownView === "product" && (
                <table>
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Category</th>
                      <th className="text-right">Units</th>
                      <th className="text-right">Net Revenue</th>
                      {permissions.viewFinancials && (
                        <>
                          <th className="text-right">Est. Profit</th>
                          <th className="text-right">Margin</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {salesByProduct.slice(0, 25).map((p) => {
                      const prof = p.revenue - p.cost;
                      return (
                        <tr key={`${p.name}-${p.category}`}>
                          <td className="font-semibold">{p.name}</td>
                          <td className="text-xs text-[#64748b]">
                            {p.category}
                          </td>
                          <td className="text-right">{p.units}</td>
                          <td className="text-right font-semibold">
                            {aed(p.revenue)}
                          </td>
                          {permissions.viewFinancials && (
                            <>
                              <td className="text-right text-[#15803d]">
                                {aed(prof)}
                              </td>
                              <td className="text-right text-xs">
                                {pct(prof, p.revenue)}
                              </td>
                            </>
                          )}
                        </tr>
                      );
                    })}
                    {!salesByProduct.length && (
                      <tr>
                        <td
                          colSpan={6}
                          className="p-8 text-center text-xs text-[#94a3b8]"
                        >
                          No product sales in this period.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}

              {breakdownView === "category" && (
                <table>
                  <thead>
                    <tr>
                      <th>Category</th>
                      <th className="text-right">Units</th>
                      <th className="text-right">Net Revenue</th>
                      <th className="text-right">% of Sales</th>
                      {permissions.viewFinancials && (
                        <th className="text-right">Est. Margin</th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {salesByCategory.map(([cat, s]) => (
                      <tr key={cat}>
                        <td className="font-semibold">{cat}</td>
                        <td className="text-right">{s.units}</td>
                        <td className="text-right font-semibold">
                          {aed(s.revenue)}
                        </td>
                        <td className="text-right text-xs text-[#64748b]">
                          {pct(s.revenue, current.netRevenue)}
                        </td>
                        {permissions.viewFinancials && (
                          <td className="text-right text-xs text-[#15803d]">
                            {pct(s.revenue - s.cost, s.revenue)}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {breakdownView === "cashier" && (
                <table>
                  <thead>
                    <tr>
                      <th>Cashier</th>
                      <th className="text-right">Receipts</th>
                      <th className="text-right">Units Sold</th>
                      <th className="text-right">Avg Ticket</th>
                      <th className="text-right">Total Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {salesByCashier.map(([name, s]) => (
                      <tr key={name}>
                        <td className="font-semibold">{name}</td>
                        <td className="text-right">{s.receipts}</td>
                        <td className="text-right">{s.units}</td>
                        <td className="text-right text-xs text-[#64748b]">
                          {aed(s.receipts ? s.revenue / s.receipts : 0)}
                        </td>
                        <td className="text-right font-semibold">
                          {aed(s.revenue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {breakdownView === "payment" && (
                <table>
                  <thead>
                    <tr>
                      <th>Payment Method</th>
                      <th className="text-right">Receipts</th>
                      <th className="text-right">Total Collected</th>
                      <th className="text-right">Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {salesByPayment.map(([method, s]) => (
                      <tr key={method}>
                        <td className="font-semibold">{method}</td>
                        <td className="text-right">{s.receipts}</td>
                        <td className="text-right font-semibold">
                          {aed(s.revenue)}
                        </td>
                        <td className="text-right text-xs text-[#64748b]">
                          {pct(s.revenue, current.netRevenue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>

          <section className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e8f0] p-5">
              <div>
                <h3 className="section-title">
                  Supplier & Accounts Payable Summary
                </h3>
                <p className="mt-0.5 text-xs text-[#64748b]">
                  Total Paid: {aed(totalPaidMerchants)} · Outstanding Payables:{" "}
                  <strong className="text-[#dc2626]">
                    {aed(totalPayables)}
                  </strong>
                </p>
              </div>
              <span className="badge">{data.merchants.length} suppliers</span>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Merchant</th>
                    <th>Contact</th>
                    <th>Payment Terms</th>
                    <th className="text-right">Total Paid</th>
                    <th className="text-right">Outstanding Payable</th>
                  </tr>
                </thead>
                <tbody>
                  {data.merchants.map((m) => (
                    <tr key={m.id}>
                      <td className="font-semibold">{m.name}</td>
                      <td className="text-xs text-[#64748b]">
                        {m.contact} · {m.phone}
                      </td>
                      <td className="text-xs">
                        {m.paymentTerms || "Due on receipt"}
                      </td>
                      <td className="text-right">{aed(m.paid)}</td>
                      <td
                        className={`text-right font-semibold ${m.balance > 0 ? "text-[#dc2626]" : "text-[#15803d]"}`}
                      >
                        {aed(m.balance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: INVENTORY REPORT (IAS 2) */}
      {tab === "inventory" && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="card p-5">
              <p className="text-xs text-[#64748b]">
                Inventory at Cost (IAS 2)
              </p>
              <div className="mt-1 font-display text-2xl">
                {permissions.viewFinancials
                  ? aed(totalStockCost)
                  : "Restricted"}
              </div>
              <p className="mt-1 text-[11px] text-[#64748b]">
                {totalUnitsInStock} units across {data.products.length} SKUs
              </p>
            </div>
            <div className="card p-5">
              <p className="text-xs text-[#64748b]">Total Retail Value</p>
              <div className="mt-1 font-display text-2xl">
                {aed(totalStockRetail)}
              </div>
              <p className="mt-1 text-[11px] text-[#15803d]">
                Potential profit:{" "}
                {permissions.viewFinancials
                  ? aed(totalStockRetail - totalStockCost)
                  : "—"}
              </p>
            </div>
            <div className="card p-5">
              <p className="text-xs text-[#64748b]">Low / Out of Stock</p>
              <div className="mt-1 font-display text-2xl text-[#dc2626]">
                {lowOrOutStock.length}
              </div>
              <p className="mt-1 text-[11px] text-[#64748b]">
                SKUs at or below reorder level
              </p>
            </div>
            <div className="card p-5">
              <p className="text-xs text-[#64748b]">Slow / Dead Stock</p>
              <div className="mt-1 font-display text-2xl">
                {deadStock.length}
              </div>
              <p className="mt-1 text-[11px] text-[#64748b]">
                In-stock items with 0 sales ({fromDate} → {toDate})
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1 rounded-xl bg-[#f1f5f9] p-1">
              {(
                [
                  { id: "valuation", label: "Valuation by Category" },
                  {
                    id: "low",
                    label: `Low / Out of Stock (${lowOrOutStock.length})`,
                  },
                  {
                    id: "dead",
                    label: `Slow / Dead Stock (${deadStock.length})`,
                  },
                ] as const
              ).map((v) => (
                <button
                  key={v.id}
                  onClick={() => setInventoryView(v.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    inventoryView === v.id
                      ? "bg-white text-[#0f172a] shadow-sm"
                      : "text-[#64748b]"
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={printPhysicalWorksheet}
                className="secondary-button"
              >
                Print Physical Count Worksheet
              </button>
              <button
                onClick={exportInventoryValuation}
                className="primary-button"
              >
                Export IAS 2 Valuation (.csv)
              </button>
            </div>
          </div>

          <section className="card overflow-hidden">
            <div className="table-wrap">
              {inventoryView === "valuation" && (
                <table>
                  <thead>
                    <tr>
                      <th>Category / Subcategory</th>
                      <th className="text-right">SKUs</th>
                      <th className="text-right">Units</th>
                      {permissions.viewFinancials && (
                        <th className="text-right">Cost Value (IAS 2)</th>
                      )}
                      <th className="text-right">Retail Value</th>
                      {permissions.viewFinancials && (
                        <th className="text-right">Potential Profit</th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {inventoryByCategory.map(([cat, s]) => (
                      <tr key={cat}>
                        <td className="font-semibold">{cat}</td>
                        <td className="text-right">{s.skus}</td>
                        <td className="text-right">{s.units}</td>
                        {permissions.viewFinancials && (
                          <td className="text-right font-semibold">
                            {aed(s.costValue)}
                          </td>
                        )}
                        <td className="text-right">{aed(s.retailValue)}</td>
                        {permissions.viewFinancials && (
                          <td className="text-right text-[#15803d]">
                            {aed(s.retailValue - s.costValue)}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {inventoryView === "low" && (
                <table>
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Barcode</th>
                      <th>Category</th>
                      <th className="text-right">In Stock</th>
                      <th className="text-right">Reorder At</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lowOrOutStock.map((p) => (
                      <tr key={p.id}>
                        <td className="font-semibold">
                          {p.name}
                          {(p.size || p.color) && (
                            <span className="ml-1.5 text-xs font-normal text-[#64748b]">
                              ({[p.size, p.color].filter(Boolean).join(" / ")})
                            </span>
                          )}
                        </td>
                        <td className="font-mono text-xs">{p.barcode}</td>
                        <td className="text-xs text-[#64748b]">{p.category}</td>
                        <td className="text-right font-semibold">
                          {p.quantity}
                        </td>
                        <td className="text-right text-xs text-[#64748b]">
                          {p.lowAt}
                        </td>
                        <td>
                          <span className="badge danger">
                            {p.quantity === 0 ? "Out of stock" : "Low stock"}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {!lowOrOutStock.length && (
                      <tr>
                        <td
                          colSpan={6}
                          className="p-8 text-center text-xs text-[#94a3b8]"
                        >
                          All products are above reorder levels.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}

              {inventoryView === "dead" && (
                <table>
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Category</th>
                      <th className="text-right">Units Tied Up</th>
                      {permissions.viewFinancials && (
                        <th className="text-right">Cost Tied Up</th>
                      )}
                      <th className="text-right">Retail Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deadStock.map((p) => (
                      <tr key={p.id}>
                        <td className="font-semibold">
                          {p.name}
                          {(p.size || p.color) && (
                            <span className="ml-1.5 text-xs font-normal text-[#64748b]">
                              ({[p.size, p.color].filter(Boolean).join(" / ")})
                            </span>
                          )}
                        </td>
                        <td className="text-xs text-[#64748b]">{p.category}</td>
                        <td className="text-right font-semibold">
                          {p.quantity}
                        </td>
                        {permissions.viewFinancials && (
                          <td className="text-right">
                            {aed((p.cost || 0) * p.quantity)}
                          </td>
                        )}
                        <td className="text-right font-semibold">
                          {aed(p.price * p.quantity)}
                        </td>
                      </tr>
                    ))}
                    {!deadStock.length && (
                      <tr>
                        <td
                          colSpan={5}
                          className="p-8 text-center text-xs text-[#94a3b8]"
                        >
                          Every in-stock item had sales in this period.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: UAE VAT, Z-REPORTS & DAILY SETTLEMENTS */}
      {tab === "vat" && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="card p-5">
              <p className="text-xs text-[#64748b]">Taxable Sales (Ex-VAT)</p>
              <div className="mt-1 font-display text-2xl">
                {aed(netSalesExVat)}
              </div>
              <p className="mt-1 text-[11px] text-[#64748b]">
                {hw.showVat
                  ? `UAE VAT ${vatRate}% enabled`
                  : "VAT display currently OFF in Hardware"}
              </p>
            </div>
            <div className="card p-5">
              <p className="text-xs text-[#64748b]">Output VAT Collected</p>
              <div className="mt-1 font-display text-2xl text-[#15803d]">
                {aed(vatCollected)}
              </div>
              <p className="mt-1 text-[11px] text-[#64748b]">
                TRN: {hw.trn || "Not set in Hardware"}
              </p>
            </div>
            <div className="card p-5">
              <p className="text-xs text-[#64748b]">
                Approved Expenses & CapEx
              </p>
              <div className="mt-1 font-display text-2xl">
                {aed(current.totalOpEx + current.totalCapEx)}
              </div>
              <p className="mt-1 text-[11px] text-[#64748b]">
                For input VAT review by accountant
              </p>
            </div>
          </div>

          <section className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e8f0] p-5">
              <div>
                <h3 className="section-title">Closed Z-Reports History</h3>
                <p className="mt-0.5 text-xs text-[#64748b]">
                  Locked end-of-day shift closeouts with cash drawer variance.
                </p>
              </div>
              <button
                onClick={exportZReports}
                disabled={!zReportsInRange.length}
                className="secondary-button"
              >
                Export Z-Reports (.csv)
              </button>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Z-Report</th>
                    <th>Date</th>
                    <th>Closed By</th>
                    <th className="text-right">Receipts</th>
                    <th className="text-right">Total Sales</th>
                    <th className="text-right">VAT</th>
                    <th className="text-right">Counted Cash</th>
                    <th className="text-right">Variance</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {zReportsInRange.map((z) => (
                    <tr key={z.id}>
                      <td className="font-mono font-semibold">{z.zNumber}</td>
                      <td>{z.reportDate}</td>
                      <td className="text-xs">{z.closedBy}</td>
                      <td className="text-right">{z.receiptCount}</td>
                      <td className="text-right font-semibold">
                        {aed(z.totalSales)}
                      </td>
                      <td className="text-right text-xs">
                        {aed(z.vatCollected)}
                      </td>
                      <td className="text-right">{aed(z.countedCash)}</td>
                      <td
                        className={`text-right text-xs font-semibold ${
                          z.cashVariance === 0
                            ? "text-[#15803d]"
                            : "text-[#dc2626]"
                        }`}
                      >
                        {aed(z.cashVariance)}
                      </td>
                      <td className="text-right">
                        <button
                          type="button"
                          onClick={() => printBrowserZReport(z)}
                          className="rounded-lg border border-[#e2e8f0] px-2.5 py-1 text-[11px] font-semibold hover:bg-[#f8fafc]"
                        >
                          Print
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!zReportsInRange.length && (
                    <tr>
                      <td
                        colSpan={9}
                        className="p-8 text-center text-xs text-[#94a3b8]"
                      >
                        No Z-Reports closed in this date range. Use Close day
                        (Z-Report) in Point of sale.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e8f0] p-5">
              <div>
                <h3 className="section-title">
                  Daily Cash vs. Card Settlement Summary
                </h3>
                <p className="mt-0.5 text-xs text-[#64748b]">
                  Match daily Card totals directly against bank POS settlement
                  deposits.
                </p>
              </div>
              <button
                onClick={exportDailySettlements}
                className="secondary-button"
              >
                Export Settlements (.csv)
              </button>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th className="text-right">Receipts</th>
                    <th className="text-right">Cash</th>
                    <th className="text-right">Card (Bank Settlement)</th>
                    <th className="text-right">Total Collected</th>
                  </tr>
                </thead>
                <tbody>
                  {dailySettlements.map(([date, d]) => (
                    <tr key={date}>
                      <td className="font-semibold">{date}</td>
                      <td className="text-right">{d.receipts}</td>
                      <td className="text-right">{aed(d.cash)}</td>
                      <td className="text-right font-semibold text-[#15803d]">
                        {aed(d.card)}
                      </td>
                      <td className="text-right font-semibold">
                        {aed(d.total)}
                      </td>
                    </tr>
                  ))}
                  {!dailySettlements.length && (
                    <tr>
                      <td
                        colSpan={5}
                        className="p-8 text-center text-xs text-[#94a3b8]"
                      >
                        No sales recorded in this date range.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: AUDIT LOG (COMPLIANCE & SECURITY) */}
      {tab === "audit" && (
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e8f0] p-5">
            <div className="flex flex-wrap items-center gap-2">
              <input
                className="rounded-xl border border-[#dce1d9] bg-[#fbfcfa] px-3 py-2 text-xs text-[#243229] focus:outline-2 focus:outline-[#22c55e]"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Search action, receipt, price…"
              />
              <select
                className="filter-select"
                value={auditType}
                onChange={(e) => setAuditType(e.target.value)}
              >
                {auditTypes.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <select
                className="filter-select"
                value={auditActor}
                onChange={(e) => setAuditActor(e.target.value)}
              >
                {auditActors.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={printAuditLogPdf} className="secondary-button">
                Print / Save PDF
              </button>
              <button onClick={exportAuditLog} className="primary-button">
                Export CSV ({filteredAudit.length})
              </button>
            </div>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Event</th>
                  <th>Action & Details</th>
                  <th>Staff Member</th>
                  <th className="text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {filteredAudit.map((h) => (
                  <tr key={h.id}>
                    <td className="whitespace-nowrap text-xs text-[#64748b]">
                      {new Date(h.at).toLocaleString("en-GB")}
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          h.type === "Receiving" || h.type === "Z-Report"
                            ? "success"
                            : h.type === "Price" || h.type === "Approval"
                              ? "purple"
                              : h.type === "Deleted" || h.type === "Drawer"
                                ? "danger"
                                : ""
                        }`}
                      >
                        {h.type}
                      </span>
                    </td>
                    <td>
                      <div className="font-semibold text-[#0f172a]">
                        {h.title}
                      </div>
                      <div className="text-xs text-[#64748b]">{h.detail}</div>
                    </td>
                    <td className="text-xs font-medium">
                      {h.actor || "System"}
                    </td>
                    <td className="text-right font-semibold">
                      {h.amount != null ? aed(h.amount) : "—"}
                    </td>
                  </tr>
                ))}
                {!filteredAudit.length && (
                  <tr>
                    <td
                      colSpan={5}
                      className="p-8 text-center text-xs text-[#94a3b8]"
                    >
                      No audit events match the selected filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 5: ACCOUNTANT EXPORT PACK */}
      {tab === "exports" && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-[#bbf7d0] bg-[#f0fdf4] p-4 text-xs leading-relaxed text-[#166534]">
            <strong>QuickBooks / Zoho / Tally Ready:</strong> All files below
            export clean UTF-8 CSVs for{" "}
            <strong>
              {fromDate} to {toDate}
            </strong>
            . Hand this pack to your accountant at month-end for Bank
            Reconciliation, Balance Sheet, Trial Balance, and UAE FTA VAT
            filing.
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {[
              {
                title: "1. Sales & COGS Summary Journal",
                desc: "Grouped by day and payment method: Cash, Card (bank settlement), Gross Sales, Discounts, Net Sales Ex-VAT, Output VAT, and COGS.",
                action: exportSalesJournal,
              },
              {
                title: "2. End-of-Day Z-Reports Register",
                desc: "All closed Z-Reports with sequential Z-numbers, invoice ranges, VAT collected, expected vs. counted cash, and variance.",
                action: exportZReports,
              },
              {
                title: "3. Itemized Expenses & Fixed Assets Ledger",
                desc: "All approved operating expenses and capitalized asset purchases (IAS 16) with date, category, merchant, payment method, and receipt number.",
                action: exportExpensesLedger,
              },
              {
                title: "4. Closing Inventory Valuation (IAS 2)",
                desc: "Complete SKU list with quantity on hand, unit cost, total cost value, retail value, and blank physical count/variance columns.",
                action: exportInventoryValuation,
              },
              {
                title: "5. Supplier Purchases & Payables List",
                desc: "Accounts Payable summary by merchant showing payment terms, total paid, and outstanding balances.",
                action: exportSupplierPayables,
              },
              {
                title: "6. Complete Compliance Audit Trail",
                desc: "Read-only audit log of every sale, Z-Report closeout, price change, stock delivery, expense approval/deletion, and staff login.",
                action: exportAuditLog,
              },
            ].map((pack) => (
              <div
                key={pack.title}
                className="card flex flex-col justify-between p-5"
              >
                <div>
                  <h3 className="section-title">{pack.title}</h3>
                  <p className="mt-2 text-xs leading-relaxed text-[#64748b]">
                    {pack.desc}
                  </p>
                </div>
                <button
                  onClick={pack.action}
                  className="secondary-button mt-5 w-fit"
                >
                  Download CSV
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
