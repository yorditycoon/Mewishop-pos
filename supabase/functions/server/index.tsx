import { Hono } from "npm:hono";
import { cors } from "npm:hono/cors";
import { logger } from "npm:hono/logger";
import * as kv from "./kv_store.tsx";

type Product = {
  id: string;
  barcode: string;
  name: string;
  category: string;
  type: "variant" | "quantity";
  size?: string;
  color?: string;
  quantity: number;
  lowAt: number;
  cost: number;
  price: number;
  merchantId: string;
};

type Sale = {
  id: string;
  at: string;
  cashier: string;
  method: "Cash" | "Card";
  subtotal: number;
  discount: number;
  total: number;
  profit: number;
  items: { productId: string; name: string; quantity: number; price: number }[];
};

type Expense = {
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

type ShopState = {
  products: Product[];
  sales: Sale[];
  merchants: {
    id: string;
    name: string;
    contact: string;
    phone: string;
    address?: string;
    paymentTerms?: string;
    notes?: string;
    balance: number;
    paid: number;
  }[];
  history: {
    id: string;
    at: string;
    type: string;
    title: string;
    detail: string;
    actor?: string;
    amount?: number;
  }[];
  staff: {
    id: string;
    name: string;
    username: string;
    role: "owner" | "manager" | "cashier";
    status: "active" | "invited";
    createdAt: string;
    lastActive?: string;
    pin: string;
  }[];
  expenses: Expense[];
};

const app = new Hono();
const stateKey = "shop:state:v1";

app.use("*", logger(console.log));
app.use(
  "/*",
  cors({
    origin: "*",
    allowHeaders: ["Content-Type", "Authorization", "x-role", "x-staff-name", "x-username"],
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    exposeHeaders: ["Content-Length"],
    maxAge: 600,
  }),
);

const seedState: ShopState = {
  products: [
    {
      id: "p1",
      barcode: "59010001",
      name: "Linen Wrap Dress",
      category: "Dresses",
      type: "variant",
      size: "S",
      color: "Olive",
      quantity: 8,
      lowAt: 3,
      cost: 42,
      price: 89,
      merchantId: "m1",
    },
    {
      id: "p2",
      barcode: "59010002",
      name: "Linen Wrap Dress",
      category: "Dresses",
      type: "variant",
      size: "M",
      color: "Olive",
      quantity: 3,
      lowAt: 3,
      cost: 42,
      price: 89,
      merchantId: "m1",
    },
    {
      id: "p3",
      barcode: "59010003",
      name: "Linen Wrap Dress",
      category: "Dresses",
      type: "variant",
      size: "L",
      color: "Sand",
      quantity: 2,
      lowAt: 3,
      cost: 42,
      price: 89,
      merchantId: "m1",
    },
    {
      id: "p4",
      barcode: "59010004",
      name: "Classic Leather Loafer",
      category: "Shoes",
      type: "variant",
      size: "38",
      color: "Cognac",
      quantity: 5,
      lowAt: 2,
      cost: 54,
      price: 119,
      merchantId: "m2",
    },
    {
      id: "p5",
      barcode: "59010005",
      name: "Tailored Wide Pant",
      category: "Pants",
      type: "variant",
      size: "M",
      color: "Black",
      quantity: 7,
      lowAt: 3,
      cost: 36,
      price: 78,
      merchantId: "m1",
    },
    {
      id: "p6",
      barcode: "59010006",
      name: "Oak Gallery Frame",
      category: "Home",
      type: "quantity",
      quantity: 12,
      lowAt: 4,
      cost: 18,
      price: 42,
      merchantId: "m3",
    },
    {
      id: "p7",
      barcode: "59010007",
      name: "Stoneware Vase",
      category: "Home",
      type: "quantity",
      quantity: 3,
      lowAt: 4,
      cost: 22,
      price: 48,
      merchantId: "m3",
    },
    {
      id: "p8",
      barcode: "59010008",
      name: "Woven Market Tote",
      category: "Accessories",
      type: "quantity",
      quantity: 9,
      lowAt: 3,
      cost: 16,
      price: 39,
      merchantId: "m2",
    },
  ],
  sales: [
    {
      id: "R-2048",
      at: new Date(Date.now() - 32 * 60 * 1000).toISOString(),
      cashier: "Amara",
      method: "Card",
      subtotal: 167,
      discount: 0,
      total: 167,
      profit: 89,
      items: [
        { productId: "p1", name: "Linen Wrap Dress", quantity: 1, price: 89 },
        { productId: "p5", name: "Tailored Wide Pant", quantity: 1, price: 78 },
      ],
    },
    {
      id: "R-2047",
      at: new Date(Date.now() - 95 * 60 * 1000).toISOString(),
      cashier: "Noah",
      method: "Cash",
      subtotal: 119,
      discount: 0,
      total: 119,
      profit: 65,
      items: [{ productId: "p4", name: "Classic Leather Loafer", quantity: 1, price: 119 }],
    },
    {
      id: "R-2046",
      at: new Date(Date.now() - 150 * 60 * 1000).toISOString(),
      cashier: "Amara",
      method: "Card",
      subtotal: 84,
      discount: 4,
      total: 80,
      profit: 44,
      items: [{ productId: "p6", name: "Oak Gallery Frame", quantity: 2, price: 42 }],
    },
  ],
  merchants: [
    {
      id: "m1",
      name: "North & Loom",
      contact: "Mira Patel",
      phone: "+1 555 0142",
      balance: 1260,
      paid: 8420,
    },
    {
      id: "m2",
      name: "Atelier Supply Co.",
      contact: "Theo Martin",
      phone: "+1 555 0187",
      balance: 0,
      paid: 5950,
    },
    {
      id: "m3",
      name: "Common House Goods",
      contact: "Sofia Reyes",
      phone: "+1 555 0198",
      balance: 480,
      paid: 3210,
    },
  ],
  history: [
    {
      id: "h1",
      at: new Date(Date.now() - 32 * 60 * 1000).toISOString(),
      type: "Sale",
      title: "Receipt R-2048",
      detail: "2 items · Card",
      amount: 167,
    },
    {
      id: "h2",
      at: new Date(Date.now() - 20 * 60 * 60 * 1000).toISOString(),
      type: "Receiving",
      title: "North & Loom delivery",
      detail: "24 items added",
      amount: 1008,
    },
    {
      id: "h3",
      at: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
      type: "Payment",
      title: "Paid Common House Goods",
      detail: "Merchant bill payment",
      amount: 640,
    },
    {
      id: "h4",
      at: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
      type: "Adjustment",
      title: "Stock count corrected",
      detail: "Oak Gallery Frame · −1",
    },
  ],
  staff: [
    {
      id: "s1",
      name: "Elena Ortiz",
      username: "elena",
      role: "owner",
      status: "active",
      createdAt: new Date(Date.now() - 180 * 24 * 60 * 60 * 1000).toISOString(),
      lastActive: new Date().toISOString(),
      pin: "0000",
    },
    {
      id: "s2",
      name: "Amara Cole",
      username: "amara",
      role: "cashier",
      status: "active",
      createdAt: new Date(Date.now() - 80 * 24 * 60 * 60 * 1000).toISOString(),
      lastActive: new Date(Date.now() - 18 * 60 * 1000).toISOString(),
      pin: "0000",
    },
    {
      id: "s3",
      name: "Noah Reed",
      username: "noah",
      role: "manager",
      status: "active",
      createdAt: new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString(),
      lastActive: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
      pin: "0000",
    },
  ],
  expenses: [],
};

async function getState(): Promise<ShopState> {
  const saved = await kv.get(stateKey);
  if (saved) {
    const state = saved as ShopState;
    if (!state.staff) {
      state.staff = seedState.staff;
      await kv.set(stateKey, state);
    }
    if (!state.expenses) {
      state.expenses = [];
      await kv.set(stateKey, state);
    }
    return state;
  }
  await kv.set(stateKey, seedState);
  return seedState;
}

function isOwner(c: any) {
  return c.req.header("x-role") === "owner";
}

function actorFor(c: any) {
  return c.req.header("x-staff-name") || "Unknown staff";
}

function roleFor(c: any): "owner" | "manager" | "cashier" {
  const role = c.req.header("x-role");
  return role === "owner" || role === "manager" ? role : "cashier";
}

function clientState(state: ShopState, role: "owner" | "manager" | "cashier") {
  if (role === "owner") {
    return { ...state, staff: state.staff.map(({ pin: _pin, ...member }) => member) };
  }
  if (role === "manager") {
    return {
      ...state,
      products: state.products.map(({ cost: _cost, ...product }) => product),
      merchants: state.merchants.map(({ balance: _balance, paid: _paid, ...merchant }) => ({
        ...merchant,
        balance: 0,
        paid: 0,
      })),
      sales: state.sales.map(({ profit: _profit, ...sale }) => sale),
      staff: [],
    };
  }
  return {
    ...state,
    products: state.products.map(({ cost: _cost, merchantId: _merchantId, ...product }) => product),
    merchants: [],
    history: state.history.filter((entry) => entry.type === "Sale"),
    sales: state.sales.map(({ profit: _profit, ...sale }) => sale),
    staff: [],
    expenses: [],
  };
}

app.get("/make-server-162f7927/health", (c) => c.json({ status: "ok" }));

app.post("/make-server-162f7927/login", async (c) => {
  try {
    const body = await c.req.json();
    const state = await getState();
    const username = String(body.username || "")
      .trim()
      .toLowerCase();
    const pin = String(body.pin || "").trim();
    const member = state.staff.find((staff) => staff.username === username && staff.pin === pin);
    if (!member) return c.json({ error: "Incorrect username or PIN" }, 401);
    member.status = "active";
    member.lastActive = new Date().toISOString();
    state.history.unshift({
      id: `h${Date.now()}`,
      at: member.lastActive,
      type: "Login",
      title: `${member.name} signed in`,
      detail: `${member.role} session started`,
      actor: member.name,
    });
    await kv.set(stateKey, state);
    const { pin: _pin, ...user } = member;
    return c.json({ state: clientState(state, member.role), user });
  } catch (error) {
    console.log(error);
    return c.json({ error: "Could not start session" }, 500);
  }
});

app.get("/make-server-162f7927/state", async (c) => {
  try {
    return c.json(clientState(await getState(), roleFor(c)));
  } catch (error) {
    console.log(error);
    return c.json({ error: "Could not load shop data" }, 500);
  }
});

app.post("/make-server-162f7927/receiving", async (c) => {
  if (roleFor(c) === "cashier") return c.json({ error: "Manager access required" }, 403);
  try {
    const body = await c.req.json();
    const state = await getState();
    const quantity = Math.max(1, Number(body.quantity) || 1);
    const existing = state.products.find((p) => p.barcode === body.barcode);
    if (existing) {
      existing.quantity += quantity;
      existing.cost = Number(body.cost);
      existing.price = Number(body.price);
    } else {
      state.products.unshift({
        id: `p${Date.now()}`,
        barcode: body.barcode || `${Date.now()}`.slice(-8),
        name: body.name,
        category: body.category,
        type: body.type === "variant" ? "variant" : "quantity",
        size: body.size || undefined,
        color: body.color || undefined,
        quantity,
        lowAt: 3,
        cost: Number(body.cost),
        price: Number(body.price),
        merchantId: body.merchantId,
      });
    }
    const merchant = state.merchants.find((m) => m.id === body.merchantId);
    state.history.unshift({
      id: `h${Date.now()}`,
      at: new Date().toISOString(),
      type: "Receiving",
      title: `${merchant?.name || "Merchant"} delivery`,
      detail: `${quantity} × ${body.name} added`,
      actor: actorFor(c),
      amount: quantity * Number(body.cost),
    });
    await kv.set(stateKey, state);
    return c.json(clientState(state, roleFor(c)));
  } catch (error) {
    console.log(error);
    return c.json({ error: "Could not receive stock" }, 500);
  }
});

app.post("/make-server-162f7927/checkout", async (c) => {
  try {
    const body = await c.req.json();
    const state = await getState();
    const discount = Math.max(0, Number(body.discount) || 0);
    if (!isOwner(c) && discount > 10)
      return c.json({ error: "Cashier discount limit is 10%" }, 403);
    const items: Sale["items"] = [];
    let subtotal = 0;
    let cost = 0;
    for (const requested of body.items || []) {
      const product = state.products.find((p) => p.id === requested.productId);
      const quantity = Math.max(1, Number(requested.quantity) || 1);
      if (!product || product.quantity < quantity)
        return c.json({ error: `Not enough stock for ${product?.name || "item"}` }, 409);
      product.quantity -= quantity;
      subtotal += product.price * quantity;
      cost += product.cost * quantity;
      items.push({ productId: product.id, name: product.name, quantity, price: product.price });
    }
    const total = Math.round(subtotal * (1 - discount / 100) * 100) / 100;
    const sale: Sale = {
      id: `R-${2049 + state.sales.length}`,
      at: new Date().toISOString(),
      cashier: actorFor(c),
      method: body.method === "Cash" ? "Cash" : "Card",
      subtotal,
      discount,
      total,
      profit: total - cost,
      items,
    };
    state.sales.unshift(sale);
    state.history.unshift({
      id: `h${Date.now()}`,
      at: sale.at,
      type: "Sale",
      title: `Receipt ${sale.id}`,
      detail: `${items.reduce((sum, item) => sum + item.quantity, 0)} items · ${sale.method}`,
      actor: actorFor(c),
      amount: total,
    });
    await kv.set(stateKey, state);
    return c.json({
      state: clientState(state, roleFor(c)),
      receipt: isOwner(c) ? sale : { ...sale, profit: undefined },
    });
  } catch (error) {
    console.log(error);
    return c.json({ error: "Could not complete checkout" }, 500);
  }
});

app.post("/make-server-162f7927/merchants", async (c) => {
  if (!isOwner(c)) return c.json({ error: "Owner access required" }, 403);
  try {
    const body = await c.req.json();
    const name = String(body.name || "").trim();
    const contact = String(body.contact || "").trim();
    const phone = String(body.phone || "").trim();
    if (!name || !contact || !phone) {
      return c.json({ error: "Business name, contact person, and phone are required" }, 400);
    }
    const state = await getState();
    if (state.merchants.some((merchant) => merchant.name.toLowerCase() === name.toLowerCase())) {
      return c.json({ error: "A merchant with that business name already exists" }, 409);
    }
    const merchant = {
      id: `m${Date.now()}`,
      name,
      contact,
      phone,
      address: String(body.address || "").trim(),
      paymentTerms: String(body.paymentTerms || "Due on receipt").trim(),
      notes: String(body.notes || "").trim(),
      balance: Math.max(0, Number(body.balance) || 0),
      paid: 0,
    };
    state.merchants.push(merchant);
    state.history.unshift({
      id: `h${Date.now()}`,
      at: new Date().toISOString(),
      type: "Merchant",
      title: `${name} registered`,
      detail: `${contact} · ${merchant.paymentTerms}`,
      actor: actorFor(c),
      amount: merchant.balance || undefined,
    });
    await kv.set(stateKey, state);
    return c.json({ state: clientState(state, "owner"), merchant });
  } catch (error) {
    console.log(error);
    return c.json({ error: "Could not register merchant" }, 500);
  }
});

app.post("/make-server-162f7927/expenses", async (c) => {
  const requestRole = roleFor(c);
  if (requestRole === "cashier") return c.json({ error: "Manager access required" }, 403);
  try {
    const body = await c.req.json();
    const amount = Number(body.amount);
    const description = String(body.description || "").trim();
    const category = String(body.category || "").trim();
    if (!description || !category || !Number.isFinite(amount) || amount <= 0) {
      return c.json({ error: "Description, category, and a valid amount are required" }, 400);
    }
    const state = await getState();
    const expense: Expense = {
      id: `e${Date.now()}`,
      date: String(body.date || new Date().toISOString().slice(0, 10)),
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
      classification: body.classification === "asset" ? "asset" : "operating",
      receiptNumber: String(body.receiptNumber || "").trim() || undefined,
      notes: String(body.notes || "").trim() || undefined,
      status: requestRole === "owner" ? "approved" : "pending",
      createdBy: actorFor(c),
      createdAt: new Date().toISOString(),
    };
    state.expenses.unshift(expense);
    state.history.unshift({
      id: `h${Date.now()}`,
      at: expense.createdAt,
      type: expense.classification === "asset" ? "Asset" : "Expense",
      title: `${expense.description} recorded`,
      detail: `${expense.category} · ${expense.status}`,
      actor: actorFor(c),
      amount: expense.amount,
    });
    await kv.set(stateKey, state);
    return c.json({ state: clientState(state, requestRole), expense });
  } catch (error) {
    console.log(error);
    return c.json({ error: "Could not record expense" }, 500);
  }
});

app.put("/make-server-162f7927/expenses/:id/approve", async (c) => {
  if (!isOwner(c)) return c.json({ error: "Owner access required" }, 403);
  try {
    const state = await getState();
    const expense = state.expenses.find((item) => item.id === c.req.param("id"));
    if (!expense) return c.json({ error: "Expense not found" }, 404);
    expense.status = "approved";
    state.history.unshift({
      id: `h${Date.now()}`,
      at: new Date().toISOString(),
      type: "Approval",
      title: `${expense.description} approved`,
      detail: `${expense.classification} · د.إ ${expense.amount.toFixed(2)}`,
      actor: actorFor(c),
    });
    await kv.set(stateKey, state);
    return c.json({ state: clientState(state, "owner") });
  } catch (error) {
    console.log(error);
    return c.json({ error: "Could not approve expense" }, 500);
  }
});

app.delete("/make-server-162f7927/expenses/:id", async (c) => {
  if (!isOwner(c)) return c.json({ error: "Owner access required" }, 403);
  try {
    const state = await getState();
    const index = state.expenses.findIndex((item) => item.id === c.req.param("id"));
    if (index < 0) return c.json({ error: "Expense not found" }, 404);
    const [expense] = state.expenses.splice(index, 1);
    state.history.unshift({
      id: `h${Date.now()}`,
      at: new Date().toISOString(),
      type: "Deleted",
      title: `${expense.description} removed`,
      detail: `${expense.category} · د.إ ${expense.amount.toFixed(2)}`,
      actor: actorFor(c),
    });
    await kv.set(stateKey, state);
    return c.json({ state: clientState(state, "owner") });
  } catch (error) {
    console.log(error);
    return c.json({ error: "Could not delete expense" }, 500);
  }
});

app.post("/make-server-162f7927/hardware-events", async (c) => {
  if (roleFor(c) === "cashier") return c.json({ error: "Manager access required" }, 403);
  try {
    const body = await c.req.json();
    const state = await getState();
    state.history.unshift({
      id: `h${Date.now()}`,
      at: new Date().toISOString(),
      type: "Drawer",
      title: "Cash drawer opened manually",
      detail: String(body.reason || "Manual hardware control"),
      actor: actorFor(c),
    });
    await kv.set(stateKey, state);
    return c.json({ ok: true });
  } catch (error) {
    console.log(error);
    return c.json({ error: "Could not record hardware event" }, 500);
  }
});

app.post("/make-server-162f7927/staff", async (c) => {
  if (!isOwner(c)) return c.json({ error: "Owner access required" }, 403);
  try {
    const body = await c.req.json();
    const name = String(body.name || "").trim();
    const username = String(body.username || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, "");
    const role = body.role === "manager" ? "manager" : "cashier";
    if (!name || username.length < 3) {
      return c.json({ error: "Add a name and a username with at least 3 characters" }, 400);
    }
    const state = await getState();
    if (state.staff.some((member) => member.username === username)) {
      return c.json({ error: "That username is already in use" }, 409);
    }
    const temporaryPin = `${Math.floor(1000 + Math.random() * 9000)}`;
    state.staff.push({
      id: `s${Date.now()}`,
      name,
      username,
      role,
      status: "invited",
      createdAt: new Date().toISOString(),
      pin: temporaryPin,
    });
    state.history.unshift({
      id: `h${Date.now()}`,
      at: new Date().toISOString(),
      type: "Staff",
      title: `${name} account created`,
      detail: `${role === "manager" ? "Manager" : "Cashier"} · @${username}`,
      actor: actorFor(c),
    });
    await kv.set(stateKey, state);
    return c.json({
      state: clientState(state, "owner"),
      credentials: { username, temporaryPin },
    });
  } catch (error) {
    console.log(error);
    return c.json({ error: "Could not create staff account" }, 500);
  }
});

app.put("/make-server-162f7927/products/:id/price", async (c) => {
  if (!isOwner(c)) return c.json({ error: "Owner access required" }, 403);
  try {
    const state = await getState();
    const product = state.products.find((item) => item.id === c.req.param("id"));
    if (!product) return c.json({ error: "Product not found" }, 404);
    const body = await c.req.json();
    const newPrice = Number(body.price);
    if (!Number.isFinite(newPrice) || newPrice <= 0) {
      return c.json({ error: "Enter a valid selling price" }, 400);
    }
    const oldPrice = product.price;
    product.price = newPrice;
    state.history.unshift({
      id: `h${Date.now()}`,
      at: new Date().toISOString(),
      type: "Price",
      title: `${product.name} price changed`,
      detail: `د.إ ${oldPrice.toFixed(2)} → د.إ ${newPrice.toFixed(2)}`,
      actor: actorFor(c),
    });
    await kv.set(stateKey, state);
    return c.json({ state: clientState(state, "owner"), product });
  } catch (error) {
    console.log(error);
    return c.json({ error: "Could not update price" }, 500);
  }
});

Deno.serve(app.fetch);
