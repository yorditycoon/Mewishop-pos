import { supabase, supabaseSignUpClient } from "./supabaseClient";

export type Role = "developer" | "owner" | "manager" | "cashier";

export type StaffPermissions = {
  screens: string[];
  viewFinancials: boolean;
  editPrices: boolean;
  manageExpenses: boolean;
  highDiscount: boolean;
};

export const ALL_SCREENS = [
  "dashboard",
  "receiving",
  "inventory",
  "categories",
  "cashier",
  "expenses",
  "merchants",
  "reports",
  "history",
  "staff",
  "sessions",
  "hardware",
];

export type AccountGroupType =
  | "Asset"
  | "Liability"
  | "Capital"
  | "Income"
  | "Direct Expense"
  | "Indirect Expense";

export type ChartAccount = {
  id: string;
  code: string;
  name: string;
  groupType: AccountGroupType;
  openingBalance: number;
  isSystem: boolean;
  notes?: string;
};

export type JournalVoucher = {
  id: string;
  voucherNo: string;
  voucherDate: string;
  voucherType:
    | "Capital"
    | "Drawings"
    | "Payment"
    | "Receipt"
    | "Rent Release"
    | "Journal";
  debitAccountId: string;
  creditAccountId: string;
  amount: number;
  merchantId?: string;
  narration?: string;
  createdBy: string;
  createdAt: string;
};

export type ZReport = {
  id: string;
  zNumber: string;
  reportDate: string;
  reportScope?: "shift" | "day";
  cashierName?: string;
  closedAt: string;
  closedBy: string;
  registerId: string;
  branchName?: string;
  firstReceipt?: string;
  lastReceipt?: string;
  receiptCount: number;
  grossSales: number;
  discounts: number;
  netTaxable: number;
  vatCollected: number;
  totalSales: number;
  cashSales: number;
  cardSales: number;
  openingFloat: number;
  cashPaidOut: number;
  expectedCash: number;
  countedCash: number;
  cashVariance: number;
  notes?: string;
};

export function defaultPermissionsForRole(role: Role): StaffPermissions {
  if (role === "developer" || role === "owner" || role === "manager") {
    return {
      screens: [...ALL_SCREENS],
      viewFinancials: true,
      editPrices: true,
      manageExpenses: true,
      highDiscount: true,
    };
  }
  return {
    screens: ["cashier", "sessions"],
    viewFinancials: false,
    editPrices: false,
    manageExpenses: false,
    highDiscount: false,
  };
}
export function normalizePermissions(
  role: Role,
  raw?: Partial<StaffPermissions> | null,
): StaffPermissions {
  const fallback = defaultPermissionsForRole(role);
  if (role === "developer" || role === "owner") return fallback;
  if (!raw) return fallback;
  const screens = Array.isArray(raw.screens)
    ? Array.from(new Set([...raw.screens, "sessions"]))
    : fallback.screens;
  return {
    screens,
    viewFinancials:
      typeof raw.viewFinancials === "boolean"
        ? raw.viewFinancials
        : fallback.viewFinancials,
    editPrices:
      typeof raw.editPrices === "boolean"
        ? raw.editPrices
        : fallback.editPrices,
    manageExpenses:
      typeof raw.manageExpenses === "boolean"
        ? raw.manageExpenses
        : fallback.manageExpenses,
    highDiscount:
      typeof raw.highDiscount === "boolean"
        ? raw.highDiscount
        : fallback.highDiscount,
  };
}

let activePermissions: StaffPermissions = defaultPermissionsForRole("cashier");

async function loadState(role: Role, permissions?: StaffPermissions) {
  const perms =
    permissions || activePermissions || defaultPermissionsForRole(role);

  const [
    productsRes,
    salesRes,
    merchantsRes,
    historyRes,
    staffRes,
    expensesRes,
    zReportsRes,
    accountsRes,
    vouchersRes,
  ] = await Promise.all([
    supabase.from("products").select("*"),
    supabase.from("sales").select("*").order("at", { ascending: false }),
    supabase.from("merchants").select("*"),
    supabase.from("history").select("*").order("at", { ascending: false }),
    supabase.from("staff").select("*"),
    supabase
      .from("expenses")
      .select("*")
      .order("created_at", { ascending: false }),
    supabase
      .from("z_reports")
      .select("*")
      .order("closed_at", { ascending: false }),
    supabase.from("accounts").select("*").order("code", { ascending: true }),
    supabase
      .from("journal_vouchers")
      .select("*")
      .order("created_at", { ascending: false }),
  ]);

  if (productsRes.error) throw new Error(productsRes.error.message);
  if (salesRes.error) throw new Error(salesRes.error.message);
  if (merchantsRes.error) throw new Error(merchantsRes.error.message);
  if (historyRes.error) throw new Error(historyRes.error.message);
  if (staffRes.error) throw new Error(staffRes.error.message);
  if (expensesRes.error) throw new Error(expensesRes.error.message);
  if (zReportsRes.error) throw new Error(zReportsRes.error.message);
  if (accountsRes.error) throw new Error(accountsRes.error.message);
  if (vouchersRes.error) throw new Error(vouchersRes.error.message);

  const accounts: ChartAccount[] = (accountsRes.data || []).map((a) => ({
    id: a.id,
    code: a.code,
    name: a.name,
    groupType: a.group_type as AccountGroupType,
    openingBalance: Number(a.opening_balance || 0),
    isSystem: Boolean(a.is_system),
    notes: a.notes || undefined,
  }));

  const journalVouchers: JournalVoucher[] = (vouchersRes.data || []).map(
    (v) => ({
      id: v.id,
      voucherNo: v.voucher_no,
      voucherDate: v.voucher_date,
      voucherType: v.voucher_type,
      debitAccountId: v.debit_account_id,
      creditAccountId: v.credit_account_id,
      amount: Number(v.amount || 0),
      merchantId: v.merchant_id || undefined,
      narration: v.narration || undefined,
      createdBy: v.created_by,
      createdAt: v.created_at,
    }),
  );

  const zReports: ZReport[] = (zReportsRes.data || []).map((z) => ({
    id: z.id,
    zNumber: z.z_number,
    reportDate: z.report_date,
    reportScope: z.report_scope === "shift" ? "shift" : "day",
    cashierName: z.cashier_name || undefined,
    closedAt: z.closed_at,
    closedBy: z.closed_by,
    registerId: z.register_id || "Register 01",
    branchName: z.branch_name || "Mussie Shop",
    firstReceipt: z.first_receipt || undefined,
    lastReceipt: z.last_receipt || undefined,
    receiptCount: Number(z.receipt_count || 0),
    grossSales: Number(z.gross_sales || 0),
    discounts: Number(z.discounts || 0),
    netTaxable: Number(z.net_taxable || 0),
    vatCollected: Number(z.vat_collected || 0),
    totalSales: Number(z.total_sales || 0),
    cashSales: Number(z.cash_sales || 0),
    cardSales: Number(z.card_sales || 0),
    openingFloat: Number(z.opening_float || 0),
    cashPaidOut: Number(z.cash_paid_out || 0),
    expectedCash: Number(z.expected_cash || 0),
    countedCash: Number(z.counted_cash || 0),
    cashVariance: Number(z.cash_variance || 0),
    notes: z.notes || undefined,
  }));

  const products = (productsRes.data || []).map((p) => ({
    id: p.id,
    barcode: p.barcode,
    name: p.name,
    category: p.category,
    type: p.type,
    size: p.size || undefined,
    color: p.color || undefined,
    unit: p.unit || "pcs",
    supplierItemcode: p.supplier_itemcode || undefined,
    quantity: Number(p.quantity),
    lowAt: Number(p.low_at),
    cost: perms.viewFinancials ? Number(p.cost) : undefined,
    price: Number(p.price),
    merchantId: p.merchant_id || undefined,
  }));

  const sales = (salesRes.data || []).map((s) => ({
    id: s.id,
    at: s.at,
    cashier: s.cashier,
    registerId: s.register_id || "Register 01",
    branchName: s.branch_name || "Mussie Shop",
    method: s.method,
    emirate: s.emirate || "Dubai",
    subtotal: Number(s.subtotal),
    discount: Number(s.discount),
    total: Number(s.total),
    profit: perms.viewFinancials ? Number(s.profit) : undefined,
    vatAmount: Number(s.vat_amount || 0),
    customerName: s.customer_name || undefined,
    customerAddress: s.customer_address || undefined,
    customerTrn: s.customer_trn || undefined,
    customerPhone: s.customer_phone || undefined,
    paymentStatus: s.payment_status || "paid",
    items: s.items || [],
  }));

  const merchants = (merchantsRes.data || []).map((m) => ({
    id: m.id,
    name: m.name,
    contact: m.contact,
    phone: m.phone,
    trn: m.trn || "",
    address: m.address || "",
    paymentTerms: m.payment_terms || "Due on receipt",
    notes: m.notes || "",
    balance: perms.viewFinancials ? Number(m.balance) : 0,
    paid: perms.viewFinancials ? Number(m.paid) : 0,
  }));

  const history = (historyRes.data || []).map((h) => ({
    id: h.id,
    at: h.at,
    type: h.type,
    title: h.title,
    detail: h.detail,
    actor: h.actor || undefined,
    amount: h.amount != null ? Number(h.amount) : undefined,
  }));

  const staff = (staffRes.data || []).map((st) => ({
    id: st.id,
    name: st.name,
    username: st.username,
    role: st.role as Role,
    status: st.status,
    createdAt: st.created_at,
    lastActive: st.last_active || undefined,
    permissions: normalizePermissions(st.role as Role, st.permissions),
  }));

  const expenses = (expensesRes.data || []).map((e) => ({
    id: e.id,
    date: e.date,
    dueDate: e.due_date || undefined,
    description: e.description,
    category: e.category,
    merchant: e.merchant || "",
    amount: Number(e.amount),
    vatAmount: Number(e.vat_amount || 0),
    method: e.method,
    classification: "operating" as const,
    expenseType:
      e.expense_type === "direct" || e.expense_type === "rent_hold"
        ? e.expense_type
        : ("indirect" as const),
    receiptNumber: e.receipt_number || undefined,
    notes: e.notes || undefined,
    status: e.status,
    createdBy: e.created_by,
    createdAt: e.created_at,
  }));

  const canBook =
    perms.screens.includes("reports") ||
    perms.screens.includes("expenses") ||
    perms.screens.includes("merchants");

  return {
    products,
    sales,
    merchants:
      perms.screens.includes("merchants") ||
      perms.screens.includes("receiving") ||
      perms.screens.includes("reports")
        ? merchants
        : [],
    history:
      perms.screens.includes("history") ||
      perms.screens.includes("sessions") ||
      perms.screens.includes("reports")
        ? history
        : history.filter((h) => h.type === "Sale"),
    staff: perms.screens.includes("staff") ? staff : [],
    expenses:
      perms.screens.includes("expenses") ||
      perms.screens.includes("dashboard") ||
      perms.screens.includes("reports")
        ? expenses
        : [],
    zReports:
      perms.screens.includes("cashier") || perms.screens.includes("reports")
        ? zReports
        : [],
    accounts: canBook ? accounts : [],
    journalVouchers: canBook ? journalVouchers : [],
  };
}

export async function restoreAuthSession() {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.user) return null;

  const { data: member, error } = await supabase
    .from("staff")
    .select("*")
    .eq("auth_user_id", session.user.id)
    .maybeSingle();

  if (error || !member) return null;

  const role = member.role as Role;
  const permissions = normalizePermissions(role, member.permissions);
  activePermissions = permissions;

  const user = {
    id: member.id,
    name: member.name,
    username: member.username,
    role,
    status: member.status,
    createdAt: member.created_at,
    lastActive: member.last_active || undefined,
    permissions,
  };
  return { user, state: await loadState(role, permissions) };
}

export async function signOutAuth() {
  activePermissions = defaultPermissionsForRole("cashier");
  await supabase.auth.signOut();
}

export type LoginStaffOption = {
  id: string;
  name: string;
  email: string;
  role: Role;
};

export async function fetchLoginStaffList(): Promise<LoginStaffOption[]> {
  const { data, error } = await supabase.rpc("get_login_staff_list");
  if (!error && Array.isArray(data)) {
    return data
      .filter((row: any) => row?.email)
      .map((row: any) => ({
        id: String(row.id),
        name: String(row.name),
        email: String(row.email),
        role: (row.role as Role) || "cashier",
      }));
  }

  // Fallback if RPC is not installed yet
  const fallback = await supabase
    .from("staff")
    .select("id, name, email, role")
    .order("name", { ascending: true });
  if (fallback.error || !fallback.data) return [];
  return fallback.data
    .filter((row) => row.email)
    .map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      role: (row.role as Role) || "cashier",
    }));
}

export async function supabaseRequest(
  path: string,
  role: Role,
  actorName: string,
  options?: RequestInit,
): Promise<any> {
  const method = (options?.method || "GET").toUpperCase();
  const body = options?.body ? JSON.parse(String(options.body)) : {};
  const perms = activePermissions || defaultPermissionsForRole(role);

  if (path === "/state" && method === "GET") {
    return loadState(role, perms);
  }

  if (path === "/login" && method === "POST") {
    const email = String(body.email || "")
      .trim()
      .toLowerCase();
    const password = String(body.password || "");

    const { data: authData, error: authError } =
      await supabase.auth.signInWithPassword({
        email,
        password,
      });
    if (authError || !authData.user) {
      throw new Error(authError?.message || "Invalid email or password");
    }

    const { data: member, error: staffError } = await supabase
      .from("staff")
      .select("*")
      .eq("auth_user_id", authData.user.id)
      .maybeSingle();

    if (staffError || !member) {
      await supabase.auth.signOut();
      throw new Error("No staff profile is linked to this account");
    }

    const now = new Date().toISOString();
    await supabase
      .from("staff")
      .update({ status: "active", last_active: now })
      .eq("id", member.id);

    await supabase.from("history").insert({
      id: `h${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      at: now,
      type: "Login",
      title: `${member.name} signed in`,
      detail: `${member.role} session started`,
      actor: member.name,
    });

    const userRole = member.role as Role;
    const permissions = normalizePermissions(userRole, member.permissions);
    activePermissions = permissions;

    const user = {
      id: member.id,
      name: member.name,
      username: member.username,
      role: userRole,
      status: "active" as const,
      createdAt: member.created_at,
      lastActive: now,
      permissions,
    };
    return { state: await loadState(userRole, permissions), user };
  }

  if (path === "/receiving" && method === "POST") {
    if (!perms.screens.includes("receiving")) {
      throw new Error("Receiving access required");
    }
    const quantity = Math.max(1, Number(body.quantity) || 1);
    const barcode = body.barcode || `${Date.now()}`.slice(-8);
    const unit = String(body.unit || "pcs").trim() || "pcs";
    const supplierItemcode = String(body.supplierItemcode || "").trim() || null;
    const branchName = String(body.branchName || "Mussie Shop").trim();

    const { data: existing } = await supabase
      .from("products")
      .select("*")
      .eq("barcode", barcode)
      .maybeSingle();

    if (existing) {
      const { error } = await supabase
        .from("products")
        .update({
          quantity: Number(existing.quantity) + quantity,
          cost: Number(body.cost),
          price: Number(body.price),
          unit,
          supplier_itemcode: supplierItemcode || existing.supplier_itemcode,
        })
        .eq("id", existing.id);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await supabase.from("products").insert({
        id: `p${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
        barcode,
        name: body.name,
        category: body.category,
        type: body.type === "variant" ? "variant" : "quantity",
        size: body.size || null,
        color: body.color || null,
        unit,
        supplier_itemcode: supplierItemcode,
        quantity,
        low_at: 3,
        cost: Number(body.cost),
        price: Number(body.price),
        merchant_id: body.merchantId || null,
      });
      if (error) throw new Error(error.message);
    }

    let merchantName = "Merchant";
    if (body.merchantId) {
      const { data: m } = await supabase
        .from("merchants")
        .select("name")
        .eq("id", body.merchantId)
        .maybeSingle();
      if (m?.name) merchantName = m.name;
    }

    const invoiceNumber = String(body.invoiceNumber || "").trim();
    const inputVatRate = Math.max(0, Number(body.vatRate) || 0);
    const netCost = quantity * Number(body.cost);
    const inputVatAmount =
      Math.round(netCost * (inputVatRate / 100) * 100) / 100;

    await supabase.from("history").insert({
      id: `h${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      at: new Date().toISOString(),
      type: "Receiving",
      title: `${merchantName} delivery${invoiceNumber ? ` · Inv ${invoiceNumber}` : ""}`,
      detail: `${quantity} ${unit} × ${body.name} added (${branchName})${inputVatRate > 0 ? ` (incl. ${inputVatRate}% VAT: AED ${inputVatAmount.toFixed(2)})` : ""}`,
      actor: actorName,
      amount: netCost + inputVatAmount,
    });

    return loadState(role, perms);
  }

  if (path === "/checkout" && method === "POST") {
    if (!perms.screens.includes("cashier")) {
      throw new Error("Point of sale access required");
    }

    const discount = Math.max(0, Number(body.discount) || 0);
    if (!perms.highDiscount && discount > 10) {
      throw new Error("Your account discount limit is 10%");
    }

    const registerId =
      String(body.registerId || "Register 01").trim() || "Register 01";
    const branchName =
      String(body.branchName || "Mussie Shop").trim() || "Mussie Shop";
    const customerName = String(body.customerName || "").trim() || null;
    const customerAddress = String(body.customerAddress || "").trim() || null;
    const customerPhone = String(body.customerPhone || "").trim() || null;
    const customerTrn =
      String(body.customerTrn || "").replace(/\D/g, "") || null;
    if (customerTrn && customerTrn.length !== 15) {
      throw new Error("UAE Customer TRN must be exactly 15 digits");
    }

    const items: {
      productId: string;
      name: string;
      quantity: number;
      price: number;
    }[] = [];
    let subtotal = 0;
    let cost = 0;

    for (const requested of body.items || []) {
      const { data: product } = await supabase
        .from("products")
        .select("*")
        .eq("id", requested.productId)
        .maybeSingle();

      const quantity = Math.max(1, Number(requested.quantity) || 1);
      if (!product || Number(product.quantity) < quantity) {
        throw new Error(`Not enough stock for ${product?.name || "item"}`);
      }

      await supabase
        .from("products")
        .update({ quantity: Number(product.quantity) - quantity })
        .eq("id", product.id);

      subtotal += Number(product.price) * quantity;
      cost += Number(product.cost) * quantity;
      items.push({
        productId: product.id,
        name: product.name,
        quantity,
        price: Number(product.price),
      });
    }

    const total = Math.round(subtotal * (1 - discount / 100) * 100) / 100;
    const vatAmount = Math.max(0, Number(body.vatAmount) || 0);
    const profit = Math.round((total - vatAmount - cost) * 100) / 100;
    const emirate = String(body.emirate || "Dubai").trim() || "Dubai";
    const saleMethod =
      body.method === "Cash"
        ? "Cash"
        : body.method === "Credit"
          ? "Credit"
          : body.method === "Split"
            ? "Split"
            : "Card";
    const paymentStatus =
      body.paymentStatus === "open" || saleMethod === "Credit"
        ? "open"
        : "paid";

    const regTag = registerId.replace(/[^A-Za-z0-9]/g, "").slice(-2) || "01";
    const receiptId = `R-${regTag}-${Date.now().toString().slice(-6)}${Math.floor(
      Math.random() * 90 + 10,
    )}`;

    const sale = {
      id: receiptId,
      at: new Date().toISOString(),
      cashier: actorName,
      register_id: registerId,
      branch_name: branchName,
      method: saleMethod,
      emirate,
      subtotal,
      discount,
      total,
      profit,
      vat_amount: vatAmount,
      customer_name: customerName,
      customer_address: customerAddress,
      customer_phone: customerPhone,
      customer_trn: customerTrn,
      payment_status: paymentStatus,
      items,
    };

    const { error } = await supabase.from("sales").insert(sale);
    if (error) throw new Error(error.message);

    await supabase.from("history").insert({
      id: `h${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      at: sale.at,
      type: "Sale",
      title: `Receipt ${sale.id} · ${branchName} (${registerId})`,
      detail: `${items.reduce((sum, i) => sum + i.quantity, 0)} items · ${sale.method}${paymentStatus === "open" ? " (Unpaid)" : ""}${customerName ? ` · ${customerName}` : ""}${customerTrn ? ` · TRN ${customerTrn}` : ""}`,
      actor: actorName,
      amount: total,
    });

    const receiptSale = {
      ...sale,
      registerId,
      branchName,
      vatAmount,
      customerName: customerName || undefined,
      customerAddress: customerAddress || undefined,
      customerPhone: customerPhone || undefined,
      customerTrn: customerTrn || undefined,
      paymentStatus,
    };

    return {
      state: await loadState(role, perms),
      receipt: perms.viewFinancials
        ? receiptSale
        : { ...receiptSale, profit: undefined },
    };
  }

  if (path === "/merchants" && method === "POST") {
    if (!perms.screens.includes("merchants")) {
      throw new Error("Merchant access required");
    }
    const name = String(body.name || "").trim();
    const contact = String(body.contact || "").trim();
    const phone = String(body.phone || "").trim();
    const trn = String(body.trn || "").replace(/\D/g, "");
    if (!name || !contact || !phone) {
      throw new Error("Business name, contact person, and phone are required");
    }
    if (trn && trn.length !== 15) {
      throw new Error("UAE Merchant TRN must be exactly 15 digits");
    }

    const merchant = {
      id: `m${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      name,
      contact,
      phone,
      trn: trn || null,
      address: String(body.address || "").trim(),
      payment_terms: String(body.paymentTerms || "Due on receipt").trim(),
      notes: String(body.notes || "").trim(),
      balance: Math.max(0, Number(body.balance) || 0),
      paid: 0,
    };

    const { error } = await supabase.from("merchants").insert(merchant);
    if (error) throw new Error(error.message);

    await supabase.from("history").insert({
      id: `h${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      at: new Date().toISOString(),
      type: "Merchant",
      title: `${name} registered`,
      detail: `${contact} · ${merchant.payment_terms}${trn ? ` · TRN ${trn}` : ""}`,
      actor: actorName,
      amount: merchant.balance || null,
    });

    return {
      state: await loadState(role, perms),
      merchant: {
        ...merchant,
        trn: trn || "",
        paymentTerms: merchant.payment_terms,
      },
    };
  }

  if (path === "/expenses" && method === "POST") {
    if (!perms.screens.includes("expenses")) {
      throw new Error("Expenses access required");
    }
    const amount = Number(body.amount);
    const description = String(body.description || "").trim();
    const category = String(body.category || "").trim();
    if (!description || !category || !Number.isFinite(amount) || amount <= 0) {
      throw new Error("Description, category, and a valid amount are required");
    }

    const now = new Date().toISOString();
    const status = perms.manageExpenses ? "approved" : "pending";
    const expenseType =
      body.expenseType === "direct" || body.expenseType === "rent_hold"
        ? body.expenseType
        : "indirect";
    const vatAmount = Math.max(0, Number(body.vatAmount) || 0);

    const expenseRow = {
      id: `e${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      date: String(body.date || now.slice(0, 10)),
      due_date: String(body.dueDate || "").trim() || null,
      description,
      category,
      merchant: String(body.merchant || "").trim(),
      amount,
      vat_amount: vatAmount,
      method:
        body.method === "Cash"
          ? "Cash"
          : body.method === "Bank transfer"
            ? "Bank transfer"
            : "Card",
      classification: "operating",
      expense_type: expenseType,
      receipt_number: String(body.receiptNumber || "").trim() || null,
      notes: String(body.notes || "").trim() || null,
      status,
      created_by: actorName,
      created_at: now,
    };

    const { error } = await supabase.from("expenses").insert(expenseRow);
    if (error) throw new Error(error.message);

    await supabase.from("history").insert({
      id: `h${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      at: now,
      type:
        expenseType === "rent_hold"
          ? "Rent Hold"
          : expenseType === "direct"
            ? "Direct Exp"
            : "Expense",
      title: `${description} recorded`,
      detail: `${category} · ${expenseType} · ${status}`,
      actor: actorName,
      amount,
    });

    return {
      state: await loadState(role, perms),
      expense: {
        ...expenseRow,
        dueDate: expenseRow.due_date || undefined,
        vatAmount: expenseRow.vat_amount,
        expenseType: expenseRow.expense_type,
        receiptNumber: expenseRow.receipt_number || undefined,
        notes: expenseRow.notes || undefined,
        createdBy: expenseRow.created_by,
        createdAt: expenseRow.created_at,
      },
    };
  }

  if (
    path.startsWith("/expenses/") &&
    path.endsWith("/approve") &&
    method === "PUT"
  ) {
    if (!perms.manageExpenses) {
      throw new Error("Expense approval permission required");
    }
    const id = path.split("/")[2];
    const { data: expense } = await supabase
      .from("expenses")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (!expense) throw new Error("Expense not found");

    await supabase.from("expenses").update({ status: "approved" }).eq("id", id);
    await supabase.from("history").insert({
      id: `h${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      at: new Date().toISOString(),
      type: "Approval",
      title: `${expense.description} approved`,
      detail: `${expense.expense_type || expense.classification} · د.إ ${Number(expense.amount).toFixed(2)}`,
      actor: actorName,
    });

    return { state: await loadState(role, perms) };
  }

  if (path.startsWith("/expenses/") && method === "DELETE") {
    if (!perms.manageExpenses) {
      throw new Error("Expense delete permission required");
    }
    const id = path.split("/")[2];
    const { data: expense } = await supabase
      .from("expenses")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (!expense) throw new Error("Expense not found");

    await supabase.from("expenses").delete().eq("id", id);
    await supabase.from("history").insert({
      id: `h${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      at: new Date().toISOString(),
      type: "Deleted",
      title: `${expense.description} removed`,
      detail: `${expense.category} · د.إ ${Number(expense.amount).toFixed(2)}`,
      actor: actorName,
    });

    return { state: await loadState(role, perms) };
  }

  if (path === "/hardware-events" && method === "POST") {
    if (!perms.screens.includes("hardware")) {
      throw new Error("Hardware access required");
    }
    await supabase.from("history").insert({
      id: `h${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      at: new Date().toISOString(),
      type: "Drawer",
      title: "Cash drawer opened manually",
      detail: String(body.reason || "Manual hardware control"),
      actor: actorName,
    });
    return { ok: true };
  }

  if (path === "/staff" && method === "POST") {
    if (!perms.screens.includes("staff")) {
      throw new Error("Staff management access required");
    }
    const name = String(body.name || "").trim();
    const email = String(body.email || "")
      .trim()
      .toLowerCase();
    const username = String(body.username || email.split("@")[0] || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, "");
    const newRole: Role = body.role === "manager" ? "manager" : "cashier";
    const newPermissions = normalizePermissions(newRole, body.permissions);

    if (!name || !email.includes("@")) {
      throw new Error("Enter a staff name and a valid email address");
    }

    const temporaryPassword = `MS${Math.floor(100000 + Math.random() * 900000)}`;
    const { data: signUpData, error: signUpError } =
      await supabaseSignUpClient.auth.signUp({
        email,
        password: temporaryPassword,
      });
    if (signUpError || !signUpData.user) {
      throw new Error(signUpError?.message || "Could not create auth account");
    }

    const { error } = await supabase.from("staff").insert({
      id: `s${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      auth_user_id: signUpData.user.id,
      name,
      username,
      email,
      role: newRole,
      status: "invited",
      permissions: newPermissions,
      created_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);

    await supabase.from("history").insert({
      id: `h${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      at: new Date().toISOString(),
      type: "Staff",
      title: `${name} account created`,
      detail: `${newRole === "manager" ? "Manager" : "Cashier"} · ${newPermissions.screens.length} screens`,
      actor: actorName,
    });

    return {
      state: await loadState(role, perms),
      credentials: { username: email, temporaryPin: temporaryPassword },
    };
  }

  if (
    path.startsWith("/staff/") &&
    path.endsWith("/permissions") &&
    method === "PUT"
  ) {
    if (!perms.screens.includes("staff")) {
      throw new Error("Staff management access required");
    }
    const id = path.split("/")[2];
    const { data: target } = await supabase
      .from("staff")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (!target) throw new Error("Staff member not found");
    if (target.role === "developer" || target.role === "owner") {
      throw new Error("Developer and Owner permissions cannot be restricted");
    }

    const updatedPermissions = normalizePermissions(
      target.role as Role,
      body.permissions,
    );

    const { error } = await supabase
      .from("staff")
      .update({ permissions: updatedPermissions })
      .eq("id", id);
    if (error) throw new Error(error.message);

    await supabase.from("history").insert({
      id: `h${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      at: new Date().toISOString(),
      type: "Staff",
      title: `${target.name} access updated`,
      detail: `${updatedPermissions.screens.length} screens enabled`,
      actor: actorName,
    });

    return { state: await loadState(role, perms) };
  }

  if (
    path.startsWith("/products/") &&
    path.endsWith("/price") &&
    method === "PUT"
  ) {
    if (!perms.editPrices) {
      throw new Error("Price edit permission required");
    }
    const id = path.split("/")[2];
    const newPrice = Number(body.price);
    if (!Number.isFinite(newPrice) || newPrice <= 0) {
      throw new Error("Enter a valid selling price");
    }

    const { data: product } = await supabase
      .from("products")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (!product) throw new Error("Product not found");

    const oldPrice = Number(product.price);
    await supabase.from("products").update({ price: newPrice }).eq("id", id);

    await supabase.from("history").insert({
      id: `h${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      at: new Date().toISOString(),
      type: "Price",
      title: `${product.name} price changed`,
      detail: `د.إ ${oldPrice.toFixed(2)} → د.إ ${newPrice.toFixed(2)}`,
      actor: actorName,
    });

    return {
      state: await loadState(role, perms),
      product: { ...product, price: newPrice },
    };
  }

  // Full product edit (Inventory -> Edit)
  if (
    path.startsWith("/products/") &&
    !path.endsWith("/price") &&
    method === "PUT"
  ) {
    const id = path.split("/")[2];
    const { data: existing } = await supabase
      .from("products")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (!existing) throw new Error("Product not found");

    const nextName = String(body.name ?? existing.name).trim();
    const nextBarcode = String(body.barcode ?? existing.barcode).trim();
    const nextPrice = Number(body.price ?? existing.price);
    if (
      !nextName ||
      !nextBarcode ||
      !Number.isFinite(nextPrice) ||
      nextPrice <= 0
    ) {
      throw new Error("Enter a valid product name, barcode, and selling price");
    }

    const updateRow: Record<string, any> = {
      name: nextName,
      category: String(body.category ?? existing.category).trim(),
      barcode: nextBarcode,
      unit: String(body.unit ?? existing.unit ?? "pcs").trim() || "pcs",
      supplier_itemcode: String(body.supplierItemcode ?? "").trim() || null,
      type: body.type === "quantity" ? "quantity" : "variant",
      size: String(body.size ?? "").trim() || null,
      color: String(body.color ?? "").trim() || null,
      quantity: Math.max(0, Number(body.quantity ?? existing.quantity) || 0),
      low_at: Math.max(0, Number(body.lowAt ?? existing.low_at) || 0),
      price: nextPrice,
      merchant_id: body.merchantId || null,
    };

    if (body.cost !== undefined && body.cost !== "" && perms.viewFinancials) {
      updateRow.cost = Math.max(0, Number(body.cost) || 0);
    }

    const { error } = await supabase
      .from("products")
      .update(updateRow)
      .eq("id", id);
    if (error) throw new Error(error.message);

    await supabase.from("history").insert({
      id: `h${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      at: new Date().toISOString(),
      type: "Adjustment",
      title: `${nextName} updated`,
      detail: `Stock ${existing.quantity} → ${updateRow.quantity} · Price د.إ ${Number(existing.price).toFixed(2)} → د.إ ${nextPrice.toFixed(2)}`,
      actor: actorName,
    });

    return { state: await loadState(role, perms) };
  }

  if (path === "/z-reports" && method === "POST") {
    if (
      !perms.screens.includes("cashier") &&
      !perms.screens.includes("reports")
    ) {
      throw new Error("Cashier or Reports access required to close day");
    }

    const reportDate = String(body.reportDate || "").trim();
    if (!reportDate) throw new Error("Report date is required");
    const reportScope: "shift" | "day" =
      body.reportScope === "shift" ? "shift" : "day";
    const cashierName =
      String(body.cashierName || "").trim() ||
      (reportScope === "shift" ? actorName : "All Cashiers");
    const registerId =
      String(body.registerId || "Register 01").trim() || "Register 01";
    const branchName =
      String(body.branchName || "Mussie Shop").trim() || "Mussie Shop";

    const { data: existingZ } = await supabase
      .from("z_reports")
      .select("z_number");
    const maxZ = (existingZ || []).reduce((max, row) => {
      const match = /^Z-(\d+)$/.exec(String(row.z_number || ""));
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0);
    const zNumber = `Z-${String(maxZ + 1).padStart(4, "0")}`;

    const openingFloat = Math.max(0, Number(body.openingFloat) || 0);
    const cashPaidOut = Math.max(0, Number(body.cashPaidOut) || 0);
    const cashSales = Math.max(0, Number(body.cashSales) || 0);
    const cardSales = Math.max(0, Number(body.cardSales) || 0);
    const expectedCash =
      Math.round((openingFloat + cashSales - cashPaidOut) * 100) / 100;
    const countedCash = Math.max(0, Number(body.countedCash) || 0);
    const cashVariance = Math.round((countedCash - expectedCash) * 100) / 100;

    const now = new Date().toISOString();
    const row = {
      id: `z${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      z_number: zNumber,
      report_date: reportDate,
      report_scope: reportScope,
      cashier_name: cashierName,
      closed_at: now,
      closed_by: actorName,
      register_id: registerId,
      branch_name: branchName,
      first_receipt: body.firstReceipt || null,
      last_receipt: body.lastReceipt || null,
      receipt_count: Math.max(0, Number(body.receiptCount) || 0),
      gross_sales: Number(body.grossSales) || 0,
      discounts: Number(body.discounts) || 0,
      net_taxable: Number(body.netTaxable) || 0,
      vat_collected: Number(body.vatCollected) || 0,
      total_sales: Number(body.totalSales) || 0,
      cash_sales: cashSales,
      card_sales: cardSales,
      opening_float: openingFloat,
      cash_paid_out: cashPaidOut,
      expected_cash: expectedCash,
      counted_cash: countedCash,
      cash_variance: cashVariance,
      notes: String(body.notes || "").trim() || null,
    };

    const { error } = await supabase.from("z_reports").insert(row);
    if (error) throw new Error(error.message);

    await supabase.from("history").insert({
      id: `h${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      at: now,
      type: "Z-Report",
      title: `${zNumber} ${reportScope === "shift" ? `Shift (${cashierName})` : "Day Close"} · ${branchName} (${registerId})`,
      detail: `${row.receipt_count} receipts · Cash AED ${cashSales.toFixed(2)} · Card AED ${cardSales.toFixed(2)} · Variance AED ${cashVariance.toFixed(2)}`,
      actor: actorName,
      amount: row.total_sales,
    });

    const report: ZReport = {
      id: row.id,
      zNumber: row.z_number,
      reportDate: row.report_date,
      reportScope,
      cashierName,
      closedAt: row.closed_at,
      closedBy: row.closed_by,
      registerId: row.register_id,
      branchName,
      firstReceipt: row.first_receipt || undefined,
      lastReceipt: row.last_receipt || undefined,
      receiptCount: row.receipt_count,
      grossSales: row.gross_sales,
      discounts: row.discounts,
      netTaxable: row.net_taxable,
      vatCollected: row.vat_collected,
      totalSales: row.total_sales,
      cashSales: row.cash_sales,
      cardSales: row.card_sales,
      openingFloat: row.opening_float,
      cashPaidOut: row.cash_paid_out,
      expectedCash: row.expected_cash,
      countedCash: row.counted_cash,
      cashVariance: row.cash_variance,
      notes: row.notes || undefined,
    };

    return { state: await loadState(role, perms), report };
  }

  if (path === "/accounts" && method === "POST") {
    if (!perms.viewFinancials) {
      throw new Error("Financial permission required to manage accounts");
    }
    const code = String(body.code || "").trim();
    const name = String(body.name || "").trim();
    const groupType = body.groupType as AccountGroupType;
    const openingBalance = Number(body.openingBalance) || 0;
    if (!code || !name || !groupType) {
      throw new Error("Account code, name, and group are required");
    }

    const row = {
      id: `acc-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      code,
      name,
      group_type: groupType,
      opening_balance: openingBalance,
      is_system: false,
      notes: String(body.notes || "").trim() || null,
    };

    const { error } = await supabase.from("accounts").insert(row);
    if (error) throw new Error(error.message);

    await supabase.from("history").insert({
      id: `h${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      at: new Date().toISOString(),
      type: "Account",
      title: `Ledger ${code} · ${name} added`,
      detail: `${groupType} · Opening AED ${openingBalance.toFixed(2)}`,
      actor: actorName,
      amount: openingBalance || null,
    });

    return { state: await loadState(role, perms) };
  }

  if (
    path.startsWith("/accounts/") &&
    path.endsWith("/opening") &&
    method === "PUT"
  ) {
    if (!perms.viewFinancials) {
      throw new Error("Financial permission required");
    }
    const id = path.split("/")[2];
    const openingBalance = Number(body.openingBalance) || 0;

    const { error } = await supabase
      .from("accounts")
      .update({ opening_balance: openingBalance })
      .eq("id", id);
    if (error) throw new Error(error.message);

    return { state: await loadState(role, perms) };
  }

  if (path === "/vouchers" && method === "POST") {
    if (!perms.viewFinancials) {
      throw new Error("Financial permission required to post vouchers");
    }
    const amount = Number(body.amount);
    const debitAccountId = String(body.debitAccountId || "").trim();
    const creditAccountId = String(body.creditAccountId || "").trim();
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("Enter a valid voucher amount");
    }
    if (
      !debitAccountId ||
      !creditAccountId ||
      debitAccountId === creditAccountId
    ) {
      throw new Error("Select distinct debit and credit accounts");
    }

    const { data: existingV } = await supabase
      .from("journal_vouchers")
      .select("voucher_no");
    const maxV = (existingV || []).reduce((max, row) => {
      const match = /^JV-(\d+)$/.exec(String(row.voucher_no || ""));
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0);
    const voucherNo = `JV-${String(maxV + 1).padStart(4, "0")}`;
    const voucherType = body.voucherType || "Journal";
    const voucherDate =
      String(body.voucherDate || "").trim() ||
      new Date().toISOString().slice(0, 10);
    const merchantId = String(body.merchantId || "").trim() || null;
    const narration = String(body.narration || "").trim() || null;
    const now = new Date().toISOString();

    const row = {
      id: `jv${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      voucher_no: voucherNo,
      voucher_date: voucherDate,
      voucher_type: voucherType,
      debit_account_id: debitAccountId,
      credit_account_id: creditAccountId,
      amount,
      merchant_id: merchantId,
      narration,
      created_by: actorName,
      created_at: now,
    };

    const { error } = await supabase.from("journal_vouchers").insert(row);
    if (error) throw new Error(error.message);

    if (voucherType === "Payment" && merchantId) {
      const { data: m } = await supabase
        .from("merchants")
        .select("*")
        .eq("id", merchantId)
        .maybeSingle();
      if (m) {
        const nextBalance = Math.max(0, Number(m.balance || 0) - amount);
        const nextPaid = Number(m.paid || 0) + amount;
        await supabase
          .from("merchants")
          .update({ balance: nextBalance, paid: nextPaid })
          .eq("id", merchantId);
      }
    }

    if (voucherType === "Rent Release") {
      await supabase.from("expenses").insert({
        id: `e${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
        date: voucherDate,
        description: narration || "Monthly shop rent recognized from Rent Hold",
        category: "Rent",
        merchant: "",
        amount,
        vat_amount: 0,
        method: "Bank transfer",
        classification: "operating",
        expense_type: "indirect",
        status: "approved",
        created_by: actorName,
        created_at: now,
      });
    }

    await supabase.from("history").insert({
      id: `h${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      at: now,
      type: "Voucher",
      title: `${voucherNo} · ${voucherType}`,
      detail: narration || `AED ${amount.toFixed(2)} posted`,
      actor: actorName,
      amount,
    });

    return { state: await loadState(role, perms) };
  }

  if (
    path.startsWith("/sales/") &&
    path.endsWith("/payment") &&
    method === "PUT"
  ) {
    if (!perms.viewFinancials && !perms.manageExpenses && role === "cashier") {
      throw new Error(
        "Manager or Owner permission required to edit payment method",
      );
    }
    const id = path.split("/")[2];
    const { data: existingSale } = await supabase
      .from("sales")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (!existingSale) throw new Error("Sale receipt not found");

    const nextMethod =
      body.method === "Cash"
        ? "Cash"
        : body.method === "Credit"
          ? "Credit"
          : "Card";
    const paymentStatus =
      body.paymentStatus === "open" || nextMethod === "Credit"
        ? "open"
        : "paid";
    const reason = String(body.reason || "Payment method corrected").trim();

    const { error } = await supabase
      .from("sales")
      .update({ method: nextMethod, payment_status: paymentStatus })
      .eq("id", id);
    if (error) throw new Error(error.message);

    await supabase.from("history").insert({
      id: `h${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      at: new Date().toISOString(),
      type: "Adjustment",
      title: `Payment updated on ${id}`,
      detail: `${existingSale.method} → ${nextMethod} (${paymentStatus}) · ${reason}`,
      actor: actorName,
      amount: Number(existingSale.total),
    });

    return { state: await loadState(role, perms) };
  }

  if (path === "/returns" && method === "POST") {
    if (!perms.screens.includes("cashier")) {
      throw new Error("Point of sale access required");
    }
    const originalSaleId = String(body.originalSaleId || "").trim();
    const reason = String(body.reason || "Customer return").trim();
    const registerId =
      String(body.registerId || "Register 01").trim() || "Register 01";
    const branchName =
      String(body.branchName || "Mussie Shop").trim() || "Mussie Shop";
    const returnItems = Array.isArray(body.items) ? body.items : [];
    if (!originalSaleId || !returnItems.length) {
      throw new Error("Select a receipt and at least one item to return");
    }

    const { data: origSale } = await supabase
      .from("sales")
      .select("*")
      .eq("id", originalSaleId)
      .maybeSingle();
    if (!origSale) throw new Error(`Receipt ${originalSaleId} not found`);

    let refundTotal = 0;
    let refundCost = 0;
    const factor =
      Number(origSale.subtotal) > 0
        ? Number(origSale.total) / Number(origSale.subtotal)
        : 1;

    const lineItems: {
      productId: string;
      name: string;
      quantity: number;
      price: number;
    }[] = [];

    for (const r of returnItems) {
      const qty = Math.max(1, Number(r.quantity) || 0);
      const { data: prod } = await supabase
        .from("products")
        .select("*")
        .eq("id", r.productId)
        .maybeSingle();
      if (prod) {
        await supabase
          .from("products")
          .update({ quantity: Number(prod.quantity) + qty })
          .eq("id", prod.id);
        refundCost += Number(prod.cost || 0) * qty;
      }
      const linePrice = Number(r.price) || 0;
      refundTotal += qty * linePrice * factor;
      lineItems.push({
        productId: r.productId,
        name: r.name,
        quantity: -qty,
        price: linePrice,
      });
    }

    refundTotal = Math.round(refundTotal * 100) / 100;
    const refundVat =
      Number(origSale.vat_amount) > 0 && Number(origSale.total) > 0
        ? Math.round(
            Number(origSale.vat_amount) *
              (refundTotal / Number(origSale.total)) *
              100,
          ) / 100
        : 0;
    const refundProfit =
      Math.round((refundTotal - refundVat - refundCost) * 100) / 100;

    const cnId = `CN-${Date.now().toString().slice(-6)}`;
    const now = new Date().toISOString();

    const cnRow = {
      id: cnId,
      at: now,
      cashier: actorName,
      register_id: registerId,
      branch_name: branchName,
      method: origSale.method,
      emirate: origSale.emirate || "Dubai",
      subtotal: -Math.round((refundTotal / (factor || 1)) * 100) / 100,
      discount: Number(origSale.discount || 0),
      total: -refundTotal,
      profit: -refundProfit,
      vat_amount: -refundVat,
      customer_name: origSale.customer_name || null,
      customer_address: origSale.customer_address || null,
      customer_phone: origSale.customer_phone || null,
      customer_trn: origSale.customer_trn || null,
      payment_status: "paid",
      items: lineItems,
    };

    const { error } = await supabase.from("sales").insert(cnRow);
    if (error) throw new Error(error.message);

    await supabase.from("history").insert({
      id: `h${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      at: now,
      type: "Adjustment",
      title: `Credit Note ${cnId} (Ref ${originalSaleId})`,
      detail: `${lineItems.map((i) => `${Math.abs(i.quantity)}× ${i.name}`).join(", ")} · ${reason} (${branchName} · ${registerId})`,
      actor: actorName,
      amount: -refundTotal,
    });

    return {
      state: await loadState(role, perms),
      creditNote: { ...cnRow, registerId, branchName, vatAmount: -refundVat },
    };
  }

  throw new Error(`Unsupported request: ${method} ${path}`);
}
