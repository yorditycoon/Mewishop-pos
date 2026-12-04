import { supabase, supabaseSignUpClient } from "./supabaseClient";

export type Role = "owner" | "manager" | "cashier";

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

export function defaultPermissionsForRole(role: Role): StaffPermissions {
  if (role === "owner" || role === "manager") {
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
  if (role === "owner") return fallback;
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
  ]);

  if (productsRes.error) throw new Error(productsRes.error.message);
  if (salesRes.error) throw new Error(salesRes.error.message);
  if (merchantsRes.error) throw new Error(merchantsRes.error.message);
  if (historyRes.error) throw new Error(historyRes.error.message);
  if (staffRes.error) throw new Error(staffRes.error.message);
  if (expensesRes.error) throw new Error(expensesRes.error.message);

  const products = (productsRes.data || []).map((p) => ({
    id: p.id,
    barcode: p.barcode,
    name: p.name,
    category: p.category,
    type: p.type,
    size: p.size || undefined,
    color: p.color || undefined,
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
    method: s.method,
    subtotal: Number(s.subtotal),
    discount: Number(s.discount),
    total: Number(s.total),
    profit: perms.viewFinancials ? Number(s.profit) : undefined,
    items: s.items || [],
  }));

  const merchants = (merchantsRes.data || []).map((m) => ({
    id: m.id,
    name: m.name,
    contact: m.contact,
    phone: m.phone,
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
    description: e.description,
    category: e.category,
    merchant: e.merchant || "",
    amount: Number(e.amount),
    method: e.method,
    classification: e.classification,
    receiptNumber: e.receipt_number || undefined,
    notes: e.notes || undefined,
    status: e.status,
    createdBy: e.created_by,
    createdAt: e.created_at,
  }));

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

export async function supabaseRequest(
  path: string,
  role: Role,
  actorName: string,
  options?: RequestInit,
): Promise<any> {
  const method = (options?.method || "GET").toUpperCase();
  const body = options?.body ? JSON.parse(String(options.body)) : {};
  const perms = activePermissions || defaultPermissionsForRole(role);

  // 1. GET /state
  if (path === "/state" && method === "GET") {
    return loadState(role, perms);
  }

  // 2. POST /login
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
      id: `h${Date.now()}`,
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

  // 3. POST /receiving
  if (path === "/receiving" && method === "POST") {
    if (!perms.screens.includes("receiving")) {
      throw new Error("Receiving access required");
    }
    const quantity = Math.max(1, Number(body.quantity) || 1);
    const barcode = body.barcode || `${Date.now()}`.slice(-8);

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
        })
        .eq("id", existing.id);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await supabase.from("products").insert({
        id: `p${Date.now()}`,
        barcode,
        name: body.name,
        category: body.category,
        type: body.type === "variant" ? "variant" : "quantity",
        size: body.size || null,
        color: body.color || null,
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

    await supabase.from("history").insert({
      id: `h${Date.now()}`,
      at: new Date().toISOString(),
      type: "Receiving",
      title: `${merchantName} delivery`,
      detail: `${quantity} × ${body.name} added`,
      actor: actorName,
      amount: quantity * Number(body.cost),
    });

    return loadState(role, perms);
  }

  // 4. POST /checkout
  if (path === "/checkout" && method === "POST") {
    const discount = Math.max(0, Number(body.discount) || 0);
    if (!perms.highDiscount && discount > 10) {
      throw new Error("Your account discount limit is 10%");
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
    const { count } = await supabase
      .from("sales")
      .select("*", { count: "exact", head: true });
    const sale = {
      id: `R-${2049 + (count || 0)}`,
      at: new Date().toISOString(),
      cashier: actorName,
      method: body.method === "Cash" ? "Cash" : "Card",
      subtotal,
      discount,
      total,
      profit: total - cost,
      items,
    };

    const { error } = await supabase.from("sales").insert(sale);
    if (error) throw new Error(error.message);

    await supabase.from("history").insert({
      id: `h${Date.now()}`,
      at: sale.at,
      type: "Sale",
      title: `Receipt ${sale.id}`,
      detail: `${items.reduce((sum, i) => sum + i.quantity, 0)} items · ${sale.method}`,
      actor: actorName,
      amount: total,
    });

    return {
      state: await loadState(role, perms),
      receipt: perms.viewFinancials ? sale : { ...sale, profit: undefined },
    };
  }

  // 5. POST /merchants
  if (path === "/merchants" && method === "POST") {
    if (!perms.screens.includes("merchants")) {
      throw new Error("Merchant access required");
    }
    const name = String(body.name || "").trim();
    const contact = String(body.contact || "").trim();
    const phone = String(body.phone || "").trim();
    if (!name || !contact || !phone) {
      throw new Error("Business name, contact person, and phone are required");
    }

    const merchant = {
      id: `m${Date.now()}`,
      name,
      contact,
      phone,
      address: String(body.address || "").trim(),
      payment_terms: String(body.paymentTerms || "Due on receipt").trim(),
      notes: String(body.notes || "").trim(),
      balance: Math.max(0, Number(body.balance) || 0),
      paid: 0,
    };

    const { error } = await supabase.from("merchants").insert(merchant);
    if (error) throw new Error(error.message);

    await supabase.from("history").insert({
      id: `h${Date.now()}`,
      at: new Date().toISOString(),
      type: "Merchant",
      title: `${name} registered`,
      detail: `${contact} · ${merchant.payment_terms}`,
      actor: actorName,
      amount: merchant.balance || null,
    });

    return {
      state: await loadState(role, perms),
      merchant: { ...merchant, paymentTerms: merchant.payment_terms },
    };
  }

  // 6. POST /expenses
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
    const classification =
      body.classification === "asset" ? "asset" : "operating";
    const expenseRow = {
      id: `e${Date.now()}`,
      date: String(body.date || now.slice(0, 10)),
      description,
      category,
      merchant: String(body.merchant || "").trim(),
      amount,
      method:
        body.method === "Cash"
          ? "Cash"
          : body.method === "Bank transfer"
            ? "Bank transfer"
            : "Card",
      classification,
      receipt_number: String(body.receiptNumber || "").trim() || null,
      notes: String(body.notes || "").trim() || null,
      status,
      created_by: actorName,
      created_at: now,
    };

    const { error } = await supabase.from("expenses").insert(expenseRow);
    if (error) throw new Error(error.message);

    await supabase.from("history").insert({
      id: `h${Date.now()}`,
      at: now,
      type: classification === "asset" ? "Asset" : "Expense",
      title: `${description} recorded`,
      detail: `${category} · ${status}`,
      actor: actorName,
      amount,
    });

    return {
      state: await loadState(role, perms),
      expense: {
        ...expenseRow,
        receiptNumber: expenseRow.receipt_number || undefined,
        notes: expenseRow.notes || undefined,
        createdBy: expenseRow.created_by,
        createdAt: expenseRow.created_at,
      },
    };
  }

  // 7. PUT /expenses/:id/approve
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
      id: `h${Date.now()}`,
      at: new Date().toISOString(),
      type: "Approval",
      title: `${expense.description} approved`,
      detail: `${expense.classification} · د.إ ${Number(expense.amount).toFixed(2)}`,
      actor: actorName,
    });

    return { state: await loadState(role, perms) };
  }

  // 8. DELETE /expenses/:id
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
      id: `h${Date.now()}`,
      at: new Date().toISOString(),
      type: "Deleted",
      title: `${expense.description} removed`,
      detail: `${expense.category} · د.إ ${Number(expense.amount).toFixed(2)}`,
      actor: actorName,
    });

    return { state: await loadState(role, perms) };
  }

  // 9. POST /hardware-events
  if (path === "/hardware-events" && method === "POST") {
    if (!perms.screens.includes("hardware")) {
      throw new Error("Hardware access required");
    }
    await supabase.from("history").insert({
      id: `h${Date.now()}`,
      at: new Date().toISOString(),
      type: "Drawer",
      title: "Cash drawer opened manually",
      detail: String(body.reason || "Manual hardware control"),
      actor: actorName,
    });
    return { ok: true };
  }

  // 10. POST /staff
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

    const temporaryPassword = `DM${Math.floor(100000 + Math.random() * 900000)}`;
    const { data: signUpData, error: signUpError } =
      await supabaseSignUpClient.auth.signUp({
        email,
        password: temporaryPassword,
      });
    if (signUpError || !signUpData.user) {
      throw new Error(signUpError?.message || "Could not create auth account");
    }

    const { error } = await supabase.from("staff").insert({
      id: `s${Date.now()}`,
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
      id: `h${Date.now()}`,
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

  // 11. PUT /staff/:id/permissions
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
    if (target.role === "owner") {
      throw new Error("Owner permissions cannot be restricted");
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
      id: `h${Date.now()}`,
      at: new Date().toISOString(),
      type: "Staff",
      title: `${target.name} access updated`,
      detail: `${updatedPermissions.screens.length} screens enabled`,
      actor: actorName,
    });

    return { state: await loadState(role, perms) };
  }

  // 12. PUT /products/:id/price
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
      id: `h${Date.now()}`,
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

  throw new Error(`Unsupported request: ${method} ${path}`);
}
