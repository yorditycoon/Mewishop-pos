import {
  createContext,
  FormEvent,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import JsBarcode from "jsbarcode";
import Reports from "./Reports";
import {
  defaultPermissionsForRole,
  fetchLoginStaffList,
  normalizePermissions,
  signOutAuth,
  supabaseRequest,
  type LoginStaffOption,
  type StaffPermissions,
  type ZReport,
} from "./api";
import {
  connectHardware,
  disconnectHardware,
  exportSalesToExcel,
  hardwareConnected,
  loadHardwareSettings,
  openCashDrawer,
  printBrowserDailySummary,
  printBrowserReceipt,
  printBrowserZReport,
  printDailySummary,
  printProductLabels,
  printReceipt,
  printZReport,
  saveHardwareSettings,
  type HardwareSettings,
} from "./hardware";

type Role = "developer" | "owner" | "manager" | "cashier";
type Language = "en" | "am";
type Screen =
  | "dashboard"
  | "receiving"
  | "inventory"
  | "categories"
  | "cashier"
  | "expenses"
  | "merchants"
  | "reports"
  | "history"
  | "staff"
  | "sessions"
  | "hardware";

type Product = {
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

type Sale = {
  id: string;
  at: string;
  cashier: string;
  registerId?: string;
  branchName?: string;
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

type Merchant = {
  id: string;
  name: string;
  contact: string;
  phone: string;
  trn?: string;
  address?: string;
  paymentTerms?: string;
  notes?: string;
  balance: number;
  paid: number;
};

type History = {
  id: string;
  at: string;
  type: string;
  title: string;
  detail: string;
  actor?: string;
  amount?: number;
};

type StaffMember = {
  id: string;
  name: string;
  username: string;
  role: Role;
  status: "active" | "invited";
  createdAt: string;
  lastActive?: string;
  permissions?: StaffPermissions;
};

type Expense = {
  id: string;
  date: string;
  description: string;
  category: string;
  merchant: string;
  amount: number;
  vatAmount?: number;
  method: "Cash" | "Card" | "Bank transfer";
  classification: "operating";
  expenseType?: "direct" | "indirect" | "rent_hold";
  receiptNumber?: string;
  notes?: string;
  status: "approved" | "pending";
  createdBy: string;
  createdAt: string;
};

type State = {
  products: Product[];
  sales: Sale[];
  merchants: Merchant[];
  history: History[];
  staff: StaffMember[];
  expenses: Expense[];
  zReports: ZReport[];
};

type ParkedCart = {
  id: string;
  label: string;
  savedAt: string;
  emirate: string;
  discount: number;
  customerName: string;
  customerPhone: string;
  customerTrn: string;
  items: { product: Product; quantity: number }[];
};

type CategoryGroup = {
  id: string;
  name: string;
  subcategories: string[];
};

const UAE_EMIRATES = [
  "Dubai",
  "Abu Dhabi",
  "Sharjah",
  "Ajman",
  "Umm Al Quwain",
  "Ras Al Khaimah",
  "Fujairah",
];

const REGISTER_OPTIONS = [
  "Register 01",
  "Register 02",
  "Register 03",
  "Register 04",
  "Register 05",
];

const categoriesStorageKey = "mewitrading-categories";
const PARKED_CARTS_PREFIX = "mewitrading-parked-carts";
const ACTIVE_CART_PREFIX = "mewitrading-active-cart";

type ActiveCartDraft = {
  items: { product: Product; quantity: number }[];
  discount: number;
  method: "Cash" | "Card" | "Credit" | "Split";
  emirate: string;
  cashReceived: string;
  splitCash: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  customerTrn: string;
};

function loadActiveCart(registerId: string): ActiveCartDraft {
  const empty: ActiveCartDraft = {
    items: [],
    discount: 0,
    method: "Card",
    emirate: "Dubai",
    cashReceived: "",
    splitCash: "",
    customerName: "",
    customerPhone: "",
    customerAddress: "",
    customerTrn: "",
  };
  try {
    const saved = JSON.parse(
      localStorage.getItem(`${ACTIVE_CART_PREFIX}:${registerId}`) || "null",
    );
    if (!saved || typeof saved !== "object") return empty;
    return {
      ...empty,
      ...saved,
      items: Array.isArray(saved.items) ? saved.items : [],
    };
  } catch {
    return empty;
  }
}

function saveActiveCart(registerId: string, draft: ActiveCartDraft) {
  try {
    localStorage.setItem(
      `${ACTIVE_CART_PREFIX}:${registerId}`,
      JSON.stringify(draft),
    );
  } catch {
    // ignore storage errors
  }
}
const REGISTER_STORAGE_KEY = "mewitrading-register-id";
const BRANCH_STORAGE_KEY = "mewitrading-branch-name";

const defaultCategories: CategoryGroup[] = [
  {
    id: "cat-1",
    name: "Clothing",
    subcategories: ["Dresses", "Pants", "Shirts"],
  },
  { id: "cat-2", name: "Shoes", subcategories: ["Men", "Women", "Kids"] },
  {
    id: "cat-3",
    name: "Home & Decor",
    subcategories: ["Frames", "Kitchen", "Decor"],
  },
  {
    id: "cat-4",
    name: "Accessories",
    subcategories: ["Bags", "Jewelry", "Belts"],
  },
];

function loadCategories(): CategoryGroup[] {
  try {
    const saved = JSON.parse(
      localStorage.getItem(categoriesStorageKey) || "null",
    );
    return Array.isArray(saved) && saved.length ? saved : defaultCategories;
  } catch {
    return defaultCategories;
  }
}

function saveCategories(list: CategoryGroup[]) {
  localStorage.setItem(categoriesStorageKey, JSON.stringify(list));
}

function loadRegisterId(): string {
  try {
    return localStorage.getItem(REGISTER_STORAGE_KEY) || "Register 01";
  } catch {
    return "Register 01";
  }
}

function saveRegisterId(regId: string) {
  try {
    localStorage.setItem(REGISTER_STORAGE_KEY, regId);
  } catch {
    // ignore
  }
}

function loadBranchName(): string {
  try {
    return localStorage.getItem(BRANCH_STORAGE_KEY) || "Mewi Trading";
  } catch {
    return "Mewi Trading";
  }
}

function saveBranchName(branch: string) {
  try {
    localStorage.setItem(BRANCH_STORAGE_KEY, branch);
  } catch {
    // ignore
  }
}

function loadParkedCarts(registerId: string): ParkedCart[] {
  try {
    const scoped = JSON.parse(
      localStorage.getItem(`${PARKED_CARTS_PREFIX}:${registerId}`) || "null",
    );
    if (Array.isArray(scoped)) return scoped;
    if (registerId === "Register 01") {
      const legacy = JSON.parse(
        localStorage.getItem(PARKED_CARTS_PREFIX) || "null",
      );
      return Array.isArray(legacy) ? legacy : [];
    }
    return [];
  } catch {
    return [];
  }
}

function saveParkedCarts(registerId: string, list: ParkedCart[]) {
  try {
    localStorage.setItem(
      `${PARKED_CARTS_PREFIX}:${registerId}`,
      JSON.stringify(list),
    );
  } catch {
    // ignore storage errors
  }
}

const formatAmount = (n: number) =>
  new Intl.NumberFormat("en-AE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(n));
const moneyText = (n: number) => `${n < 0 ? "−" : ""}د.إ ${formatAmount(n)}`;

function DirhamMark() {
  return <span className="dirham-mark" aria-hidden="true" />;
}

function Money({ value }: { value: number }) {
  return (
    <span
      className="inline-flex items-baseline gap-[.28em] whitespace-nowrap"
      aria-label={`${value} UAE dirhams`}
    >
      {value < 0 && <span>−</span>}
      <DirhamMark />
      <span>{formatAmount(value)}</span>
    </span>
  );
}

const dateTime = (iso: string) =>
  new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));

const fallback: State = {
  products: [],
  sales: [],
  merchants: [],
  history: [],
  staff: [],
  expenses: [],
  zReports: [],
};

let requestStaff = { name: "Staff", username: "staff" };

const amharic: Record<string, string> = {
  Overview: "አጠቃላይ",
  Receiving: "ዕቃ መቀበያ",
  Inventory: "የዕቃ ዝርዝር",
  Categories: "ምድቦች",
  Reports: "ሪፖርቶች",
  "Point of sale": "መሸጫ",
  Expenses: "ወጪዎች",
  "Merchants & history": "አቅራቢዎች እና ታሪክ",
  "Staff management": "የሰራተኞች አስተዳደር",
  "Session control": "የክፍለ ጊዜ ቁጥጥር",
  Hardware: "መሣሪያዎች",
  "Shop management": "የሱቅ አስተዳደር",
  "Owner workspace": "የባለቤት የስራ ቦታ",
  "Manager workspace": "የአስተዳዳሪ የስራ ቦታ",
  "Cashier workspace": "የገንዘብ ተቀባይ የስራ ቦታ",
  "Store open": "ሱቁ ክፍት ነው",
  "Switch account": "መለያ ቀይር",
  "Sign out": "ውጣ",
  Notifications: "ማሳወቂያዎች",
  "Mark all read": "ሁሉንም እንደተነበበ አድርግ",
  "Open register": "መሸጫ ክፈት",
  Revenue: "ገቢ",
  "Merchandise cost": "የዕቃ ወጪ",
  "Gross profit": "ጠቅላላ ትርፍ",
  "Operating expenses": "የስራ ማስኬጃ ወጪ",
  "Net operating profit": "የተጣራ ትርፍ",
  Transactions: "ግብይቶች",
  "Low stock": "ዝቅተኛ ክምችት",
  "Stock health": "የዕቃ ጤና",
  "Sales rhythm": "የሽያጭ እንቅስቃሴ",
  "Revenue composition": "የገቢ አወቃቀር",
  "Revenue and cost trend": "የገቢ እና ወጪ አዝማሚያ",
  "Top categories": "ከፍተኛ ምድቦች",
  "Recent sales": "የቅርብ ጊዜ ሽያጭ",
  "Choose reporting period": "የሪፖርት ጊዜ ይምረጡ",
  Day: "ቀን",
  Month: "ወር",
  Year: "ዓመት",
  Current: "አሁን",
  Apply: "ተግብር",
  "Receive stock": "ዕቃ ተቀበል",
  "Receive items": "ዕቃዎችን ተቀበል",
  "Shelf labels": "የመደርደሪያ መለያዎች",
  "Print labels": "መለያዎችን አትም",
  "Everything you carry": "በሱቁ ያሉ ዕቃዎች",
  "Export inventory": "የዕቃ ዝርዝር ላክ",
  "New sale": "አዲስ ሽያጭ",
  "Current order": "የአሁኑ ትዕዛዝ",
  "Ready to scan": "ለመቃኘት ዝግጁ",
  Cash: "ጥሬ ገንዘብ",
  Card: "ካርድ",
  Total: "ጠቅላላ",
  "Record purchase": "ግዢ መዝግብ",
  "Operating expense ledger": "የስራ ማስኬጃ ወጪ መዝግብ",
  "Register merchant": "አቅራቢ መዝግብ",
  Merchants: "አቅራቢዎች",
  "Activity history": "የእንቅስቃሴ ታሪክ",
  "Staff accounts": "የሰራተኛ መለያዎች",
  "Create an account": "መለያ ፍጠር",
  "Create staff account": "የሰራተኛ መለያ ፍጠር",
  "Current session": "የአሁኑ ክፍለ ጊዜ",
  "Login history": "የመግቢያ ታሪክ",
  "Switch staff account": "የሰራተኛ መለያ ቀይር",
  "New delivery": "አዲስ ዕቃ",
  "Stock room": "የዕቃ ማከማቻ",
  "Shop spending": "የሱቅ ወጪ",
  Records: "መዝገቦች",
  "Owner controls": "የባለቤት መቆጣጠሪያ",
  "Delivery source": "የዕቃ ምንጭ",
  "Item details": "የዕቃ ዝርዝር",
  Pricing: "ዋጋ",
  "Delivery summary": "የገቢ ዕቃ ማጠቃለያ",
  "Record shop spending": "የሱቅ ወጪ መዝግብ",
  "Your team": "የእርስዎ ቡድን",
  "New supplier": "አዲስ አቅራቢ",
  "Register a merchant": "አቅራቢ መዝግብ",
};

const LanguageContext = createContext({
  language: "en" as Language,
  t: (text: string) => text,
});

function useI18n() {
  return useContext(LanguageContext);
}

function Icon({ name, size = 19 }: { name: string; size?: number }) {
  const paths: Record<string, React.ReactNode> = {
    dashboard: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="2" />
        <rect x="14" y="3" width="7" height="4" rx="2" />
        <rect x="14" y="11" width="7" height="10" rx="2" />
        <rect x="3" y="14" width="7" height="7" rx="2" />
      </>
    ),
    receiving: (
      <>
        <path d="M21 8v13H3V8" />
        <path d="M1 3h22v5H1zM12 12v5m-2-2 2 2 2-2" />
      </>
    ),
    inventory: (
      <>
        <path d="M4 6h16M4 12h16M4 18h16" />
        <circle cx="8" cy="6" r="1" />
        <circle cx="16" cy="12" r="1" />
        <circle cx="10" cy="18" r="1" />
      </>
    ),
    reports: (
      <>
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <path d="M14 2v6h6M8 13h8M8 17h5M8 9h2" />
      </>
    ),
    categories: (
      <>
        <path d="M4 7h16M4 12h10M4 17h12" />
        <path d="M18 14v6m-3-3h6" />
      </>
    ),
    cashier: (
      <>
        <path d="M6 2h12v6H6zM4 8h16v13H4z" />
        <path d="M8 12h8M8 16h3" />
      </>
    ),
    expenses: (
      <>
        <path d="M4 4h16v16H4z" />
        <path d="M8 9h8M8 13h5M16 17h.01" />
      </>
    ),
    merchants: (
      <>
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M16 11h6m-3-3v6" />
      </>
    ),
    history: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </>
    ),
    staff: (
      <>
        <circle cx="9" cy="8" r="4" />
        <path d="M3 21a6 6 0 0 1 12 0M19 8v6M16 11h6" />
      </>
    ),
    sessions: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21a8 8 0 0 1 16 0M18 3l2 2-2 2" />
      </>
    ),
    hardware: (
      <>
        <path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
        <path d="M6 14h12v8H6zM17 12h.01" />
      </>
    ),
    search: (
      <>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-4-4" />
      </>
    ),
    bell: (
      <>
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
      </>
    ),
    calendar: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M16 3v4M8 3v4M3 10h18" />
        <path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01" />
      </>
    ),
    arrow: (
      <>
        <path d="M5 12h14m-5-5 5 5-5 5" />
      </>
    ),
    trend: (
      <>
        <path d="m3 17 6-6 4 4 8-9" />
        <path d="M15 6h6v6" />
      </>
    ),
    box: (
      <>
        <path d="m21 8-9 5-9-5 9-5 9 5Z" />
        <path d="m3 8 9 5 9-5v9l-9 5-9-5Z" />
      </>
    ),
    plus: (
      <>
        <path d="M12 5v14M5 12h14" />
      </>
    ),
    printer: (
      <>
        <path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
        <path d="M6 14h12v8H6z" />
      </>
    ),
    scan: (
      <>
        <path d="M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5M7 12h10" />
      </>
    ),
    trash: (
      <>
        <path d="M3 6h18M8 6V3h8v3M6 6l1 15h10l1-15" />
      </>
    ),
    card: (
      <>
        <rect x="2" y="5" width="20" height="14" rx="2" />
        <path d="M2 10h20" />
      </>
    ),
    cash: (
      <>
        <rect x="2" y="5" width="20" height="14" rx="2" />
        <circle cx="12" cy="12" r="3" />
        <path d="M6 9h.01M18 15h.01" />
      </>
    ),
    check: (
      <>
        <path d="m5 12 4 4L19 6" />
      </>
    ),
    chevron: (
      <>
        <path d="m9 18 6-6-6-6" />
      </>
    ),
    user: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 22a8 8 0 0 1 16 0" />
      </>
    ),
    logout: (
      <>
        <path d="M10 17l5-5-5-5M15 12H3M15 3h6v18h-6" />
      </>
    ),
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

function request(path: string, role: Role, options?: RequestInit) {
  return supabaseRequest(path, role, requestStaff.name, options);
}

export default function App() {
  const [staff, setStaff] = useState<Pick<
    StaffMember,
    "name" | "username" | "role" | "permissions"
  > | null>(null);

  if (staff && requestStaff.name !== staff.name) {
    requestStaff = { name: staff.name, username: staff.username };
  }

  const [role, setRole] = useState<Role>("owner");
  const activePermissions = useMemo(
    () => normalizePermissions(role, staff?.permissions),
    [role, staff?.permissions],
  );
  const [screen, setScreen] = useState<Screen>("dashboard");
  const [data, setData] = useState<State>(fallback);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [toast, setToast] = useState("");
  const [showLogin, setShowLogin] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1024 : true,
  );
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationsRead, setNotificationsRead] = useState(false);
  const [registerId, setRegisterId] = useState<string>(() => loadRegisterId());
  const [branchName, setBranchName] = useState<string>(() => loadBranchName());
  const [language, setLanguage] = useState<Language>(
    () => (localStorage.getItem("mewitrading-language") as Language) || "en",
  );

  function updateRegister(nextReg: string) {
    const clean = nextReg.trim() || "Register 01";
    setRegisterId(clean);
    saveRegisterId(clean);
  }

  function updateBranch(nextBranch: string) {
    const clean = nextBranch.trim() || "Mewi Trading";
    setBranchName(clean);
    saveBranchName(clean);
  }

  useEffect(() => {
    document.title = "Nova POS · Retail & Inventory";
  }, []);

  useEffect(() => {
    document.documentElement.lang = language === "am" ? "am" : "en";
    localStorage.setItem("mewitrading-language", language);
  }, [language]);

  useEffect(() => {
    signOutAuth()
      .catch(() => undefined)
      .finally(() => {
        requestStaff = { name: "Staff", username: "staff" };
        setStaff(null);
        setData(fallback);
        setCheckingAuth(false);
      });
  }, []);

  useEffect(() => {
    if (!staff) return;
    if (
      role !== "developer" &&
      role !== "owner" &&
      !activePermissions.screens.includes(screen)
    ) {
      const firstAllowed =
        (activePermissions.screens[0] as Screen) || "sessions";
      setScreen(firstAllowed);
    }
  }, [staff, role, activePermissions, screen]);

  useEffect(() => {
    if (!toast) return;
    const timeout = setTimeout(() => setToast(""), 3500);
    return () => clearTimeout(timeout);
  }, [toast]);

  async function handleSignOut() {
    await signOutAuth();
    requestStaff = { name: "Staff", username: "staff" };
    setStaff(null);
    setData(fallback);
    setShowLogin(false);
    setToast("Signed out");
  }

  const t = (text: string) =>
    language === "am" ? amharic[text] || text : text;

  if (checkingAuth) {
    return (
      <div className="grid min-h-screen place-items-center bg-[#f4f8f7] p-8">
        <div className="w-full max-w-md text-center">
          <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-[#2A9D8F] text-white">
            <Icon name="trend" />
          </div>
          <p className="text-sm font-medium text-[#64748b]">
            Checking session…
          </p>
        </div>
      </div>
    );
  }

  if (!staff) {
    return (
      <LanguageContext.Provider value={{ language, t }}>
        <LoginPage
          language={language}
          onToggleLanguage={() => setLanguage(language === "en" ? "am" : "en")}
          toast={toast}
          notify={setToast}
          onLogin={(result) => {
            const permissions = normalizePermissions(
              result.user.role,
              result.user.permissions,
            );
            const session = {
              name: result.user.name,
              username: result.user.username,
              role: result.user.role,
              permissions,
            };
            requestStaff = { name: session.name, username: session.username };
            setStaff(session);
            setRole(session.role);
            setData(result.state);
            setScreen(
              permissions.screens.includes("dashboard")
                ? "dashboard"
                : permissions.screens.includes("cashier")
                  ? "cashier"
                  : (permissions.screens[0] as Screen) || "sessions",
            );
            setToast(`Welcome back, ${session.name}`);
          }}
        />
      </LanguageContext.Provider>
    );
  }

  const nav: { id: Screen; label: string }[] = [
    { id: "dashboard", label: t("Overview") },
    { id: "receiving", label: t("Receiving") },
    { id: "inventory", label: t("Inventory") },
    { id: "categories", label: t("Categories") },
    { id: "cashier", label: t("Point of sale") },
    { id: "expenses", label: t("Expenses") },
    { id: "merchants", label: t("Merchants") },
    { id: "reports", label: t("Reports") },
    { id: "history", label: t("Activity history") },
    { id: "staff", label: t("Staff management") },
    { id: "sessions", label: t("Session control") },
    { id: "hardware", label: t("Hardware") },
  ];

  const roleProfile = {
    name: staff.name,
    initials: staff.name
      .split(" ")
      .map((part) => part[0])
      .slice(0, 2)
      .join(""),
  };

  const canOpen = (item: { id: Screen }) =>
    role === "developer" ||
    role === "owner" ||
    activePermissions.screens.includes(item.id);

  const notifications = [
    ...data.products
      .filter((product) => product.quantity <= product.lowAt)
      .map((product) => ({
        id: `stock-${product.id}`,
        title: `${product.name} is running low`,
        detail: `${product.quantity} remaining · reorder level ${product.lowAt}`,
        icon: "box",
        tone: "warning",
      })),
    ...data.merchants
      .filter((merchant) => merchant.balance > 0)
      .map((merchant) => ({
        id: `merchant-${merchant.id}`,
        title: `Balance due to ${merchant.name}`,
        detail: `${moneyText(merchant.balance)} currently outstanding`,
        icon: "merchants",
        tone: "money",
      })),
    ...data.expenses
      .filter((expense) => expense.status === "pending")
      .map((expense) => ({
        id: `expense-${expense.id}`,
        title: `${expense.description} needs approval`,
        detail: `${expense.createdBy} submitted ${moneyText(expense.amount)}`,
        icon: "expenses",
        tone: "warning",
      })),
    ...data.history
      .filter((entry) => entry.type === "Price")
      .slice(0, 3)
      .map((entry) => ({
        id: `history-${entry.id}`,
        title: entry.title,
        detail: `${entry.actor || "System"} · ${dateTime(entry.at)}`,
        icon: "trend",
        tone: "info",
      })),
  ].slice(0, 8);

  const unreadCount = notificationsRead ? 0 : notifications.length;
  return (
    <LanguageContext.Provider value={{ language, t }}>
      <div className="min-h-screen bg-[#f4f8f7] text-[#0f172a]">
        {/* Full-width top header (outside the sidebar) */}
        <header className="sticky top-0 z-40 flex h-[60px] items-center justify-between gap-3 border-b border-[#d9e5e3] bg-[#f4f8f7]/95 px-4 backdrop-blur md:px-8 lg:h-[64px]">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen((prev) => !prev)}
              className="glass-button hidden shrink-0 px-3! text-xs! font-bold! text-[#0F292E] lg:inline-flex"
              title={sidebarOpen ? "Hide sidebar" : "Show sidebar"}
              aria-expanded={sidebarOpen}
            >
              {sidebarOpen ? "☰ Hide" : "☰ Menu"}
            </button>

            <div className="flex min-w-0 items-center gap-2.5">
              <div className="grid h-9 w-9 flex-none place-items-center rounded-xl bg-[#2A9D8F] text-white shadow-xs">
                <Icon name="trend" size={18} />
              </div>
              <div className="min-w-0">
                <div className="font-display text-[17px] leading-none text-[#0F292E]">
                  Nova POS
                </div>
                <div className="mt-1 truncate text-[10px] font-semibold uppercase tracking-[.16em] text-[#1F7A6E]">
                  {branchName}
                </div>
              </div>
            </div>
          </div>

          {/* Clicking empty header space also hides the sidebar */}
          <div
            className="flex-1 self-stretch"
            onClick={() => {
              if (sidebarOpen) setSidebarOpen(false);
            }}
          />

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setSidebarOpen(false);
                setNotificationsOpen((open) => !open);
              }}
              className={`relative grid h-10 w-10 place-items-center rounded-full border bg-white text-[#475569] transition ${
                notificationsOpen
                  ? "border-[#2A9D8F] ring-2 ring-[#2A9D8F]/25"
                  : "border-[#d9e5e3]"
              }`}
              aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
            >
              <Icon name="bell" />
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-[#ef4444] px-1 text-[9px] font-bold text-white">
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              )}
            </button>

            {notificationsOpen && (
              <div className="absolute right-0 top-12 z-50 w-[min(360px,calc(100vw-32px))] overflow-hidden rounded-2xl border border-[#d9e5e3] bg-white shadow-2xl">
                <div className="flex items-center justify-between border-b border-[#e2e8f0] p-4">
                  <div>
                    <h3 className="text-sm font-bold">{t("Notifications")}</h3>
                    <p className="mt-0.5 text-[11px] text-[#64748b]">
                      {notifications.length
                        ? `${notifications.length} items need attention`
                        : "Everything is up to date"}
                    </p>
                  </div>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setNotificationsRead(true)}
                      className="text-[11px] font-semibold text-[#1F7A6E]"
                    >
                      {t("Mark all read")}
                    </button>
                  )}
                </div>
                <div className="max-h-[390px] overflow-y-auto">
                  {notifications.length ? (
                    notifications.map((notification) => (
                      <button
                        key={notification.id}
                        type="button"
                        onClick={() => {
                          setNotificationsRead(true);
                          setNotificationsOpen(false);
                          if (notification.id.startsWith("stock-"))
                            setScreen("inventory");
                          if (notification.id.startsWith("merchant-"))
                            setScreen("merchants");
                          if (notification.id.startsWith("expense-"))
                            setScreen("expenses");
                          if (notification.id.startsWith("history-"))
                            setScreen("history");
                        }}
                        className="flex w-full gap-3 border-b border-[#f1f5f9] p-4 text-left last:border-0 hover:bg-[#f4f8f7]"
                      >
                        <span
                          className={`grid h-9 w-9 flex-none place-items-center rounded-xl ${
                            notification.tone === "warning"
                              ? "bg-[#fef2f2] text-[#dc2626]"
                              : notification.tone === "money"
                                ? "bg-[#e6f4f1] text-[#1F7A6E]"
                                : "bg-[#eff6ff] text-[#2563eb]"
                          }`}
                        >
                          <Icon name={notification.icon} size={17} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-semibold text-[#0f172a]">
                            {notification.title}
                          </span>
                          <span className="mt-1 block text-[11px] leading-relaxed text-[#64748b]">
                            {notification.detail}
                          </span>
                        </span>
                        {!notificationsRead && (
                          <span className="mt-1.5 h-2 w-2 flex-none rounded-full bg-[#2A9D8F]" />
                        )}
                      </button>
                    ))
                  ) : (
                    <div className="p-8 text-center">
                      <div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-full bg-[#e6f4f1] text-[#1F7A6E]">
                        <Icon name="check" />
                      </div>
                      <p className="text-sm font-semibold">
                        No new notifications
                      </p>
                      <p className="mt-1 text-xs text-[#64748b]">
                        New stock, account, and payment alerts will appear here.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </header>

        {/* Push layout: sidebar sits side-by-side with main (no overlay, no blur) */}
        <div className="flex min-h-[calc(100vh-64px)]">
          {sidebarOpen && (
            <aside className="sticky top-[64px] z-30 hidden h-[calc(100vh-64px)] w-[236px] flex-none flex-col bg-[#0F292E] px-3.5 py-4 text-white lg:flex">
              <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto">
                {nav.filter(canOpen).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setScreen(item.id);
                      setSidebarOpen(false);
                    }}
                    className={`nav-item ${screen === item.id ? "active" : ""}`}
                  >
                    <Icon name={item.id} size={17} />
                    <span>{item.label}</span>
                    {screen === item.id && (
                      <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[#2A9D8F]" />
                    )}
                  </button>
                ))}
              </nav>

              <div className="mt-3 space-y-1.5 border-t border-white/10 pt-3">
                <button
                  type="button"
                  onClick={() => setLanguage(language === "en" ? "am" : "en")}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold text-white/75 transition hover:bg-white/10 hover:text-white"
                  aria-label={
                    language === "en"
                      ? "Switch to Amharic"
                      : "Switch to English"
                  }
                >
                  <span>Language</span>
                  <span className="flex items-center gap-1 font-bold">
                    <span
                      className={
                        language === "en" ? "text-[#2A9D8F]" : "text-white/45"
                      }
                    >
                      EN
                    </span>
                    <span className="text-white/30">/</span>
                    <span
                      className={
                        language === "am" ? "text-[#2A9D8F]" : "text-white/45"
                      }
                    >
                      አማ
                    </span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSidebarOpen(false);
                    setShowLogin(true);
                  }}
                  className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-white/5"
                >
                  <div className="grid h-9 w-9 place-items-center rounded-full bg-[#e6f4f1] text-xs font-bold text-[#1F7A6E]">
                    {roleProfile.initials}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">
                      {roleProfile.name}
                    </div>
                    <div className="text-[11px] capitalize text-white/45">
                      {role}
                    </div>
                  </div>
                  <span className="text-[10px] text-white/45">
                    {t("Switch")}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleSignOut}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs text-white/60 hover:bg-white/5 hover:text-white"
                >
                  <Icon name="logout" size={15} />
                  <span>{t("Sign out")}</span>
                </button>
              </div>
            </aside>
          )}

          {/* Clicking anywhere on the main screen auto-hides the sidebar without blocking clicks */}
          <main
            onClick={() => {
              if (sidebarOpen) setSidebarOpen(false);
            }}
            className="min-w-0 flex-1"
          >
            <div className="p-4 pb-28 md:p-8 lg:pb-8">
              {screen === "dashboard" && (
                <Dashboard
                  data={data}
                  staffName={staff.name}
                  setScreen={setScreen}
                />
              )}
              {screen === "receiving" && (
                <Receiving
                  data={data}
                  role={role}
                  branchName={branchName}
                  onData={setData}
                  notify={setToast}
                />
              )}
              {screen === "inventory" && (
                <Inventory
                  data={data}
                  role={role}
                  permissions={activePermissions}
                  onData={setData}
                  notify={setToast}
                />
              )}
              {screen === "categories" && <CategoriesPage notify={setToast} />}
              {screen === "cashier" && (
                <Cashier
                  data={data}
                  role={role}
                  permissions={activePermissions}
                  registerId={registerId}
                  branchName={branchName}
                  onRegisterChange={updateRegister}
                  onBranchChange={updateBranch}
                  onData={setData}
                  notify={setToast}
                />
              )}
              {screen === "expenses" && (
                <Expenses
                  data={data}
                  role={role}
                  permissions={activePermissions}
                  onData={setData}
                  notify={setToast}
                />
              )}
              {screen === "merchants" && (
                <Merchants
                  data={data}
                  role={role}
                  onData={setData}
                  notify={setToast}
                />
              )}
              {screen === "reports" && (
                <Reports
                  data={data}
                  role={role}
                  permissions={activePermissions}
                  onData={setData}
                  notify={setToast}
                />
              )}
              {screen === "history" && (
                <ActivityHistory
                  data={data}
                  role={role}
                  permissions={activePermissions}
                  onData={setData}
                  notify={setToast}
                />
              )}
              {screen === "staff" && (
                <StaffAccounts
                  data={data}
                  role={role}
                  onData={setData}
                  notify={setToast}
                />
              )}
              {screen === "sessions" && (
                <SessionControl
                  data={data}
                  onSwitch={() => setShowLogin(true)}
                  onSignOut={handleSignOut}
                />
              )}
              {screen === "hardware" && (
                <HardwareSetup
                  role={role}
                  registerId={registerId}
                  branchName={branchName}
                  onRegisterChange={updateRegister}
                  onBranchChange={updateBranch}
                  notify={setToast}
                />
              )}
            </div>
          </main>
        </div>

        <div className="fixed inset-x-3 bottom-3 z-40 flex gap-1.5 overflow-x-auto rounded-2xl bg-[#0F292E] p-2 text-white shadow-xl lg:hidden">
          {nav.filter(canOpen).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setScreen(item.id)}
              className={`flex h-12 min-w-[76px] flex-none flex-col items-center justify-center gap-0.5 rounded-xl px-2.5 ${
                screen === item.id ? "bg-[#2A9D8F] text-white" : "text-white/65"
              }`}
            >
              <Icon name={item.id} size={17} />
              <span className="whitespace-nowrap text-[10px] font-medium">
                {item.label}
              </span>
            </button>
          ))}
        </div>

        {toast && (
          <div className="fixed bottom-20 right-5 z-50 flex items-center gap-2 rounded-xl bg-[#0F292E] px-4 py-3 text-sm text-white shadow-2xl lg:bottom-6">
            <span className="text-[#2A9D8F]">
              <Icon name="check" size={17} />
            </span>
            {toast}
          </div>
        )}

        {showLogin && (
          <StaffLogin
            onClose={() => setShowLogin(false)}
            notify={setToast}
            onLogin={(result) => {
              const permissions = normalizePermissions(
                result.user.role,
                result.user.permissions,
              );
              const session = {
                name: result.user.name,
                username: result.user.username,
                role: result.user.role,
                permissions,
              };
              requestStaff = { name: session.name, username: session.username };
              setStaff(session);
              setRole(session.role);
              setData(result.state);
              setShowLogin(false);
              setScreen(
                permissions.screens.includes("dashboard")
                  ? "dashboard"
                  : permissions.screens.includes("cashier")
                    ? "cashier"
                    : (permissions.screens[0] as Screen) || "sessions",
              );
              setToast(`Signed in as ${session.name}`);
            }}
          />
        )}
      </div>
    </LanguageContext.Provider>
  );
}

// ============================================================================
// BRAND-STYLED SPLIT LOGIN PAGE (NOVA POS TEAL THEME)
// ============================================================================
function LoginPage({
  language,
  onToggleLanguage,
  toast,
  notify,
  onLogin,
}: {
  language: Language;
  onToggleLanguage: () => void;
  toast: string;
  notify: (message: string) => void;
  onLogin: (result: { state: State; user: StaffMember }) => void;
}) {
  const [staffList, setStaffList] = useState<LoginStaffOption[]>([]);
  const [loadingStaff, setLoadingStaff] = useState(true);
  const [manualEmail, setManualEmail] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    fetchLoginStaffList()
      .then((list) => {
        if (!active) return;
        setStaffList(list);
        if (list.length > 0) {
          setEmail(list[0].email);
        } else {
          setManualEmail(true);
        }
      })
      .catch(() => {
        if (active) setManualEmail(true);
      })
      .finally(() => {
        if (active) setLoadingStaff(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!email.trim()) {
      return notify("Please select your name or enter your email");
    }
    setSigningIn(true);
    try {
      const result = await request("/login", "cashier", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      onLogin(result);
    } catch (error) {
      notify((error as Error).message);
    } finally {
      setSigningIn(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#f4f8f7] p-4 md:p-8">
      <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-[#2A9D8F]/20 blur-3xl" />

      <div className="relative z-10 grid w-full max-w-5xl overflow-hidden rounded-[28px] border border-[#d9e5e3] bg-white shadow-2xl md:grid-cols-[420px_1fr]">
        <div className="flex flex-col justify-between bg-gradient-to-b from-[#1F7A6E] to-[#0F292E] p-7 text-white md:p-8">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#99f6e4]">
              <span>Nova POS</span>
            </div>
            <h1 className="mt-5 font-display text-3xl leading-tight md:text-4xl">
              Simplify management with our dashboard
            </h1>
            <p className="mt-3 text-xs leading-relaxed text-white/80 sm:text-sm">
              {language === "am"
                ? "የሱቅ አስተዳደር ፣ የሽያጭ እና የክምችት ቁጥጥር ሲስተም።"
                : "Manage retail checkout, barcode labels, stock receiving, suppliers, and live reports from one workspace."}
            </p>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="relative flex flex-col justify-center p-7 sm:p-10 md:px-12"
        >
          <button
            type="button"
            onClick={onToggleLanguage}
            className="glass-button absolute right-6 top-6 h-9! px-3! text-[11px]! font-bold! text-[#475569] hover:text-[#1F7A6E]"
          >
            <span className={language === "en" ? "text-[#1F7A6E]" : ""}>
              EN
            </span>
            <span className="text-[#cbd5e1]">/</span>
            <span className={language === "am" ? "text-[#1F7A6E]" : ""}>
              አማ
            </span>
          </button>

          <div className="mx-auto w-full max-w-sm">
            <div className="mb-6 text-center">
              <div className="mx-auto mb-3 flex items-center justify-center gap-2">
                <div className="grid h-9 w-9 place-items-center rounded-xl bg-[#2A9D8F] text-white shadow-xs">
                  <Icon name="trend" size={18} />
                </div>
                <span className="font-display text-2xl font-bold text-[#0F292E]">
                  Nova POS
                </span>
              </div>
              <h2 className="font-display text-2xl font-bold text-[#0F292E]">
                Welcome Back
              </h2>
              <p className="mt-1 text-xs text-[#64748b]">
                {manualEmail
                  ? "Sign in with your email and password"
                  : "Select your name and enter your password"}
              </p>
            </div>

            <div className="space-y-3.5">
              <div>
                {!manualEmail && staffList.length > 0 ? (
                  <select
                    required
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      passwordInputRef.current?.focus();
                    }}
                    className="w-full rounded-xl border border-[#d9e5e3] bg-[#f4f8f7] px-4 py-3 text-sm font-medium text-[#0f172a] focus:border-[#2A9D8F] focus:bg-white focus:outline-none"
                  >
                    {staffList.map((member) => (
                      <option key={member.id} value={member.email}>
                        {member.name} ({member.role})
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="email"
                    required
                    autoFocus={manualEmail}
                    disabled={loadingStaff}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={loadingStaff ? "Loading staff…" : "Email"}
                    className="w-full rounded-xl border border-[#d9e5e3] bg-[#f4f8f7] px-4 py-3 text-sm text-[#0f172a] placeholder-[#94a3b8] focus:border-[#2A9D8F] focus:bg-white focus:outline-none"
                  />
                )}

                {staffList.length > 0 && (
                  <div className="mt-1.5 flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setManualEmail((prev) => {
                          const next = !prev;
                          setEmail(next ? "" : staffList[0]?.email || "");
                          return next;
                        });
                      }}
                      className="text-[11px] font-semibold text-[#1F7A6E] hover:underline"
                    >
                      {manualEmail
                        ? "Choose from staff list"
                        : "Use email instead"}
                    </button>
                  </div>
                )}
              </div>

              <div>
                <div className="relative flex items-center">
                  <input
                    ref={passwordInputRef}
                    type={showPassword ? "text" : "password"}
                    required
                    autoFocus={!manualEmail}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password"
                    className="w-full rounded-xl border border-[#d9e5e3] bg-[#f4f8f7] px-4 py-3 pr-14 text-sm text-[#0f172a] placeholder-[#94a3b8] focus:border-[#2A9D8F] focus:bg-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 text-xs font-bold text-[#64748b] hover:text-[#1F7A6E]"
                    title={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>
                <div className="mt-1.5 flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      notify(
                        "Ask your administrator to reset your password in Staff or Supabase Auth",
                      )
                    }
                    className="text-[11px] font-semibold text-[#64748b] hover:text-[#1F7A6E]"
                  >
                    Forgot Password
                  </button>
                </div>
              </div>
            </div>

            <button
              disabled={signingIn || loadingStaff}
              className="primary-button glass-button-accent mt-3 w-full justify-center py-3!"
            >
              {signingIn ? "Logging in…" : "Login"}
            </button>

            {toast && (
              <p className="mt-3 rounded-xl bg-[#fef2f2] px-3 py-2 text-center text-xs font-semibold text-[#dc2626]">
                {toast}
              </p>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}

function StaffLogin({
  onClose,
  onLogin,
  notify,
}: {
  onClose: () => void;
  onLogin: (result: { state: State; user: StaffMember }) => void;
  notify: (message: string) => void;
}) {
  const [staffList, setStaffList] = useState<LoginStaffOption[]>([]);
  const [manualEmail, setManualEmail] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [signingIn, setSigningIn] = useState(false);
  const passwordRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    fetchLoginStaffList()
      .then((list) => {
        if (!active) return;
        setStaffList(list);
        if (list.length > 0) {
          setEmail(list[0].email);
        } else {
          setManualEmail(true);
        }
      })
      .catch(() => {
        if (active) setManualEmail(true);
      });
    return () => {
      active = false;
    };
  }, []);

  async function login(event: FormEvent) {
    event.preventDefault();
    setSigningIn(true);
    try {
      const result = await request("/login", "cashier", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      onLogin(result);
    } catch (error) {
      notify((error as Error).message);
    } finally {
      setSigningIn(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-[#0f172a]/70 p-4 backdrop-blur-sm">
      <form
        onSubmit={login}
        className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl"
      >
        <div className="mb-6 flex items-start justify-between">
          <div>
            <p className="eyebrow">Staff session</p>
            <h3 className="font-display text-2xl">Switch account</h3>
            <p className="mt-1 text-xs text-[#64748b]">
              Select your name and enter your password.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="icon-button text-lg"
            aria-label="Close"
          >
            ×
          </button>
        </div>
        <div className="space-y-4">
          {!manualEmail && staffList.length > 0 ? (
            <label className="field-label">
              Staff member
              <select
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  passwordRef.current?.focus();
                }}
                required
              >
                {staffList.map((member) => (
                  <option key={member.id} value={member.email}>
                    {member.name} ({member.role})
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="field-label">
              Email address
              <input
                autoFocus
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                required
              />
            </label>
          )}

          {staffList.length > 0 && (
            <div className="-mt-2 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setManualEmail((prev) => {
                    const next = !prev;
                    setEmail(next ? "" : staffList[0]?.email || "");
                    return next;
                  });
                }}
                className="text-[11px] font-semibold text-[#1F7A6E] hover:underline"
              >
                {manualEmail ? "Choose from staff list" : "Use email instead"}
              </button>
            </div>
          )}

          <label className="field-label">
            Password
            <input
              ref={passwordRef}
              autoFocus={!manualEmail}
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="••••••••"
              required
            />
          </label>
        </div>
        <div className="mt-5 rounded-xl bg-[#f8fafc] p-3 text-[11px] leading-relaxed text-[#64748b]">
          Every sign-in is recorded in the login history with the staff member
          and time.
        </div>
        <button
          disabled={signingIn}
          className="primary-button glass-button-accent mt-5 w-full justify-center"
        >
          {signingIn ? "Starting session…" : "Sign in"}
        </button>
      </form>
    </div>
  );
}

function Dashboard({
  data,
  staffName,
  setScreen,
}: {
  data: State;
  staffName: string;
  setScreen: (s: Screen) => void;
}) {
  const { t, language } = useI18n();
  const firstName = staffName.split(" ")[0] || "Owner";
  const now = new Date();
  const localDateKey = (date: Date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
      date.getDate(),
    ).padStart(2, "0")}`;
  const [period, setPeriod] = useState<"day" | "month" | "year">("day");
  const [selectedDay, setSelectedDay] = useState(localDateKey(now));
  const [selectedMonth, setSelectedMonth] = useState(
    localDateKey(now).slice(0, 7),
  );
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [dayYear, dayMonth, dayDate] = selectedDay.split("-").map(Number);
  const [monthYear, monthIndex] = selectedMonth.split("-").map(Number);

  const filteredSales = data.sales.filter((sale) => {
    const date = new Date(sale.at);
    if (period === "day") {
      return (
        date.getFullYear() === dayYear &&
        date.getMonth() === dayMonth - 1 &&
        date.getDate() === dayDate
      );
    }
    if (period === "month") {
      return (
        date.getMonth() === monthIndex - 1 && date.getFullYear() === monthYear
      );
    }
    return date.getFullYear() === selectedYear;
  });

  const filteredExpenses = data.expenses.filter((expense) => {
    if (expense.status !== "approved") return false;
    const date = new Date(`${expense.date}T00:00:00`);
    if (period === "day") {
      return (
        date.getFullYear() === dayYear &&
        date.getMonth() === dayMonth - 1 &&
        date.getDate() === dayDate
      );
    }
    if (period === "month") {
      return (
        date.getMonth() === monthIndex - 1 && date.getFullYear() === monthYear
      );
    }
    return date.getFullYear() === selectedYear;
  });

  const revenue = filteredSales.reduce((n, sale) => n + sale.total, 0);
  const profit = filteredSales.reduce((n, sale) => n + (sale.profit || 0), 0);
  const cost = Math.max(0, revenue - profit);
  const operatingExpenses = filteredExpenses.reduce(
    (sum, expense) => sum + expense.amount,
    0,
  );
  const netProfit = profit - operatingExpenses;
  const units = filteredSales.reduce(
    (n, sale) => n + sale.items.reduce((x, i) => x + i.quantity, 0),
    0,
  );
  const low = data.products.filter((p) => p.quantity <= p.lowAt);
  const healthyProducts = data.products.length - low.length;
  const stockHealth = data.products.length
    ? Math.round((healthyProducts / data.products.length) * 100)
    : 100;

  const categories = useMemo(() => {
    const totals: Record<string, number> = {};
    filteredSales.forEach((s) =>
      s.items.forEach((i) => {
        const cat =
          data.products.find((p) => p.id === i.productId)?.category || "Other";
        totals[cat] = (totals[cat] || 0) + i.quantity;
      }),
    );
    return Object.entries(totals).sort((a, b) => b[1] - a[1]);
  }, [data.products, filteredSales]);

  const series = useMemo(() => {
    const revenueValues = Array(12).fill(0) as number[];
    const costValues = Array(12).fill(0) as number[];
    filteredSales.forEach((sale) => {
      const date = new Date(sale.at);
      const index =
        period === "day"
          ? Math.min(11, Math.floor(date.getHours() / 2))
          : period === "month"
            ? Math.min(11, Math.floor((date.getDate() - 1) / 3))
            : date.getMonth();
      revenueValues[index] += sale.total;
      costValues[index] += Math.max(0, sale.total - (sale.profit || 0));
    });
    return { revenue: revenueValues, cost: costValues };
  }, [filteredSales, period]);

  const seriesMax = Math.max(...series.revenue, ...series.cost, 1);
  const bars = series.revenue.map((value) =>
    value ? Math.max(12, Math.round((value / seriesMax) * 100)) : 4,
  );
  const chartPoints = (values: number[]) =>
    values
      .map(
        (value, index) =>
          `${(index / 11) * 600},${170 - (value / seriesMax) * 145}`,
      )
      .join(" ");
  const profitShare = revenue
    ? Math.max(0, Math.min(100, Math.round((profit / revenue) * 100)))
    : 0;

  const periodName =
    period === "day"
      ? new Intl.DateTimeFormat(language === "am" ? "am-ET" : "en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
        }).format(new Date(dayYear, dayMonth - 1, dayDate))
      : period === "month"
        ? new Intl.DateTimeFormat(language === "am" ? "am-ET" : "en-US", {
            month: "long",
            year: "numeric",
          }).format(new Date(monthYear, monthIndex - 1, 1))
        : String(selectedYear);

  const chartLabels =
    period === "day"
      ? ["12 AM", "6 AM", "12 PM", "6 PM"]
      : period === "month"
        ? ["1st", "10th", "20th", "30th"]
        : ["Jan", "Apr", "Aug", "Dec"];

  return (
    <div className="mx-auto max-w-[1400px]">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1 text-sm text-[#758078]">
            {new Intl.DateTimeFormat("en-US", {
              weekday: "long",
              month: "long",
              day: "numeric",
            }).format(now)}
          </p>
          <h2 className="font-display text-3xl md:text-4xl">
            Good morning, {firstName}.
          </h2>
          <p className="mt-2 text-sm text-[#687168]">
            Shop performance for {periodName}.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="relative">
            <button
              onClick={() => setCalendarOpen((open) => !open)}
              className={`glass-button ${calendarOpen ? "border-[#2A9D8F] ring-2 ring-[#2A9D8F]/25" : ""}`}
            >
              <Icon name="calendar" /> {periodName}
            </button>
            {calendarOpen && (
              <div className="absolute right-0 top-12 z-40 w-[min(340px,calc(100vw-32px))] rounded-2xl border border-[#e2e8f0] bg-white p-4 shadow-2xl">
                <div className="mb-4">
                  <h3 className="text-sm font-bold">
                    {t("Choose reporting period")}
                  </h3>
                  <p className="mt-1 text-[11px] text-[#64748b]">
                    View revenue, cost, and profit for any date.
                  </p>
                </div>
                <div className="mb-4 grid grid-cols-3 rounded-xl bg-[#f1f5f9] p-1">
                  {(["day", "month", "year"] as const).map((option) => (
                    <button
                      key={option}
                      onClick={() => setPeriod(option)}
                      className={`rounded-lg py-2 text-xs font-semibold capitalize transition ${
                        period === option
                          ? "bg-white text-[#0f172a] shadow-sm"
                          : "text-[#64748b]"
                      }`}
                    >
                      {t(
                        option === "day"
                          ? "Day"
                          : option === "month"
                            ? "Month"
                            : "Year",
                      )}
                    </button>
                  ))}
                </div>
                {period === "day" && (
                  <label className="field-label">
                    Specific date
                    <input
                      type="date"
                      value={selectedDay}
                      onChange={(event) => {
                        if (event.target.value)
                          setSelectedDay(event.target.value);
                      }}
                    />
                  </label>
                )}
                {period === "month" && (
                  <label className="field-label">
                    Specific month
                    <input
                      type="month"
                      value={selectedMonth}
                      onChange={(event) => {
                        if (event.target.value)
                          setSelectedMonth(event.target.value);
                      }}
                    />
                  </label>
                )}
                {period === "year" && (
                  <label className="field-label">
                    Specific year
                    <select
                      value={selectedYear}
                      onChange={(event) =>
                        setSelectedYear(Number(event.target.value))
                      }
                    >
                      {Array.from(
                        { length: 8 },
                        (_, index) => now.getFullYear() - index,
                      ).map((year) => (
                        <option key={year} value={year}>
                          {year}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="mt-4 flex gap-2">
                  <button
                    onClick={() => {
                      setSelectedDay(localDateKey(now));
                      setSelectedMonth(localDateKey(now).slice(0, 7));
                      setSelectedYear(now.getFullYear());
                    }}
                    className="glass-button flex-1 justify-center"
                  >
                    {t("Current")}
                  </button>
                  <button
                    onClick={() => setCalendarOpen(false)}
                    className="primary-button glass-button-accent flex-1 justify-center"
                  >
                    {t("Apply")}
                  </button>
                </div>
              </div>
            )}
          </div>
          <button
            onClick={() => setScreen("cashier")}
            className="primary-button glass-button-accent"
          >
            <Icon name="cashier" /> {t("Open register")}
          </button>
        </div>
      </div>

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          label={`${periodName} ${t("Revenue")}`}
          value={<Money value={revenue} />}
          note={`${units} items sold`}
          icon="trend"
          accent
        />
        <Metric
          label={t("Merchandise cost")}
          value={<Money value={cost} />}
          note="Cost of goods sold"
          icon="box"
        />
        <Metric
          label={t("Gross profit")}
          value={<Money value={profit} />}
          note={`${revenue ? Math.round((profit / revenue) * 100) : 0}% margin`}
          icon="dashboard"
        />
        <Metric
          label={t("Operating expenses")}
          value={<Money value={operatingExpenses} />}
          note={`${filteredExpenses.length} recorded`}
          icon="expenses"
          warning={operatingExpenses > profit && operatingExpenses > 0}
        />
        <Metric
          label={t("Net operating profit")}
          value={<Money value={netProfit} />}
          note="After operating expenses"
          icon="trend"
          warning={netProfit < 0}
        />
        <Metric
          label={t("Transactions")}
          value={`${filteredSales.length}`}
          note={`Average ${moneyText(filteredSales.length ? revenue / filteredSales.length : 0)}`}
          icon="cashier"
        />
        <Metric
          label={t("Low stock")}
          value={`${low.length}`}
          note="Needs attention"
          icon="bell"
          warning={low.length > 0}
        />
        <div className="card relative overflow-hidden p-5">
          <div className="mb-5 flex items-start justify-between">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#e6f4f1] text-[#1F7A6E]">
              <Icon name="inventory" />
            </div>
            <span
              className={`badge ${stockHealth >= 80 ? "success" : stockHealth >= 50 ? "purple" : "danger"}`}
            >
              {stockHealth >= 80
                ? "Healthy"
                : stockHealth >= 50
                  ? "Watch"
                  : "Action needed"}
            </span>
          </div>
          <p className="text-xs font-medium text-[#7a827b]">
            {t("Stock health")}
          </p>
          <div className="mt-1 font-display text-[30px]">{stockHealth}%</div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#e2e8f0]">
            <div
              className={`h-full rounded-full transition-all ${
                stockHealth >= 80
                  ? "bg-[#2A9D8F]"
                  : stockHealth >= 50
                    ? "bg-[#eab308]"
                    : "bg-[#ef4444]"
              }`}
              style={{ width: `${stockHealth}%` }}
            />
          </div>
          <p className="mt-2 text-[11px] text-[#64748b]">
            {healthyProducts} of {data.products.length} product variants are
            above reorder level
          </p>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.55fr_.85fr]">
        <section className="card p-5 md:p-6">
          <div className="mb-7 flex items-start justify-between">
            <div>
              <h3 className="section-title">{t("Sales rhythm")}</h3>
              <p className="mt-1 text-xs text-[#7c847e]">
                Revenue across {periodName.toLowerCase()}
              </p>
            </div>
            <span className="badge success">{periodName}</span>
          </div>
          <div className="relative flex h-[220px] items-end gap-2 border-b border-[#e2e8f0] px-2 pt-5">
            <div className="absolute inset-x-0 top-1/4 border-t border-dashed border-[#e5e8e1]" />
            <div className="absolute inset-x-0 top-1/2 border-t border-dashed border-[#e5e8e1]" />
            {bars.map((h, i) => (
              <div
                key={i}
                className="group relative z-10 flex h-full flex-1 items-end"
              >
                <div
                  style={{ height: `${h}%` }}
                  className={`w-full rounded-t-md transition-all group-hover:opacity-80 ${i === 10 ? "bg-[#2A9D8F]" : "bg-[#1F7A6E]"}`}
                />
              </div>
            ))}
          </div>
          <div className="mt-2 flex justify-between text-[10px] text-[#929990]">
            {chartLabels.map((label) => (
              <span key={label}>{label}</span>
            ))}
          </div>
        </section>

        <section className="card p-5 md:p-6">
          <div className="mb-5 flex items-start justify-between">
            <div>
              <h3 className="section-title">{t("Revenue composition")}</h3>
              <p className="mt-1 text-xs text-[#7c847e]">
                Profit versus merchandise cost
              </p>
            </div>
            <span className="badge success">{periodName}</span>
          </div>
          <div className="flex flex-col items-center justify-center py-1">
            <div className="relative h-40 w-40">
              <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90">
                <circle
                  cx="64"
                  cy="64"
                  r="52"
                  fill="none"
                  stroke="#e2e8f0"
                  strokeWidth="14"
                />
                <circle
                  cx="64"
                  cy="64"
                  r="52"
                  fill="none"
                  stroke="#2A9D8F"
                  strokeWidth="14"
                  strokeLinecap="round"
                  strokeDasharray={`${profitShare * 3.267} 326.7`}
                />
              </svg>
              <div className="absolute inset-0 grid place-items-center text-center">
                <div>
                  <div className="font-display text-3xl">{profitShare}%</div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#94a3b8]">
                    Margin
                  </div>
                </div>
              </div>
            </div>
            <div className="mt-4 grid w-full grid-cols-2 gap-3">
              <div className="rounded-xl bg-[#e6f4f1] p-3">
                <div className="mb-1 flex items-center gap-1.5 text-[10px] text-[#64748b]">
                  <span className="h-2 w-2 rounded-full bg-[#2A9D8F]" /> Gross
                  profit
                </div>
                <div className="font-semibold">
                  <Money value={profit} />
                </div>
              </div>
              <div className="rounded-xl bg-[#f8fafc] p-3">
                <div className="mb-1 flex items-center gap-1.5 text-[10px] text-[#64748b]">
                  <span className="h-2 w-2 rounded-full bg-[#cbd5e1]" /> Item
                  cost
                </div>
                <div className="font-semibold">
                  <Money value={cost} />
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="card p-5 md:p-6">
          <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="section-title">{t("Revenue and cost trend")}</h3>
              <p className="mt-1 text-xs text-[#7c847e]">
                Financial movement for {periodName.toLowerCase()}
              </p>
            </div>
            <div className="flex gap-3 text-[10px] font-semibold text-[#64748b]">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#2A9D8F]" /> Revenue
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#94a3b8]" /> Cost
              </span>
            </div>
          </div>
          <div className="relative h-[220px]">
            <svg
              viewBox="0 0 600 180"
              preserveAspectRatio="none"
              className="h-full w-full overflow-visible"
              aria-label="Revenue and cost line chart"
            >
              {[25, 75, 125, 170].map((y) => (
                <line
                  key={y}
                  x1="0"
                  x2="600"
                  y1={y}
                  y2={y}
                  stroke="#e2e8f0"
                  strokeDasharray="5 5"
                />
              ))}
              <polyline
                points={chartPoints(series.cost)}
                fill="none"
                stroke="#94a3b8"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
              <polyline
                points={chartPoints(series.revenue)}
                fill="none"
                stroke="#2A9D8F"
                strokeWidth="4"
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
              {series.revenue.map((value, index) =>
                value ? (
                  <circle
                    key={index}
                    cx={(index / 11) * 600}
                    cy={170 - (value / seriesMax) * 145}
                    r="4"
                    fill="white"
                    stroke="#1F7A6E"
                    strokeWidth="3"
                    vectorEffect="non-scaling-stroke"
                  />
                ) : null,
              )}
            </svg>
          </div>
          <div className="mt-2 flex justify-between text-[10px] text-[#929990]">
            {chartLabels.map((label) => (
              <span key={label}>{label}</span>
            ))}
          </div>
        </section>

        <section className="card p-5 md:p-6">
          <div className="mb-5 flex items-start justify-between">
            <div>
              <h3 className="section-title">{t("Top categories")}</h3>
              <p className="mt-1 text-xs text-[#7c847e]">
                Horizontal bar comparison
              </p>
            </div>
            <Icon name="inventory" size={18} />
          </div>
          {categories.length ? (
            <div className="space-y-5">
              {categories.slice(0, 4).map(([name, count], index) => (
                <div key={name}>
                  <div className="mb-2 flex justify-between text-sm">
                    <span className="font-medium">{name}</span>
                    <span className="text-[#7c847e]">{count} sold</span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-[#edf0ea]">
                    <div
                      className={`h-full rounded-full ${index === 0 ? "bg-[#2A9D8F]" : "bg-[#1F7A6E]"}`}
                      style={{
                        width: `${Math.max(18, (count / Number(categories[0][1])) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="grid h-[210px] place-items-center text-center">
              <div>
                <div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-full bg-[#f1f5f9] text-[#94a3b8]">
                  <Icon name="inventory" />
                </div>
                <p className="text-sm font-semibold">No category sales</p>
                <p className="mt-1 text-xs text-[#94a3b8]">
                  Choose another reporting period.
                </p>
              </div>
            </div>
          )}
        </section>

        <section className="card overflow-hidden xl:col-span-2">
          <div className="flex items-center justify-between border-b border-[#e2e8f0] p-5 md:px-6">
            <div>
              <h3 className="section-title">{t("Recent sales")}</h3>
              <p className="mt-1 text-xs text-[#7c847e]">
                Live from the register
              </p>
            </div>
            <button
              onClick={() => setScreen("history")}
              className="text-button"
            >
              View history <Icon name="arrow" size={14} />
            </button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Receipt</th>
                  <th>Time</th>
                  <th>Cashier</th>
                  <th>Payment</th>
                  <th className="text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {filteredSales.slice(0, 5).map((s) => (
                  <tr key={s.id}>
                    <td className="font-semibold">{s.id}</td>
                    <td>{dateTime(s.at)}</td>
                    <td>{s.cashier}</td>
                    <td>
                      <span className="badge">{s.method}</span>
                    </td>
                    <td className="text-right font-semibold">
                      <Money value={s.total} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

function Metric({
  label,
  value,
  note,
  icon,
  accent,
  warning,
}: {
  label: string;
  value: React.ReactNode;
  note: string;
  icon: string;
  accent?: boolean;
  warning?: boolean;
}) {
  return (
    <div
      className={`card relative overflow-hidden p-5 ${accent ? "bg-[#1F7A6E] text-white" : ""}`}
    >
      <div
        className={`mb-7 grid h-10 w-10 place-items-center rounded-xl ${accent ? "bg-[#2A9D8F] text-white" : warning ? "bg-[#fce6dd] text-[#c05c39]" : "bg-[#e6f4f1] text-[#1F7A6E]"}`}
      >
        <Icon name={icon} />
      </div>
      <p
        className={`text-xs font-medium ${accent ? "text-white/75" : "text-[#7a827b]"}`}
      >
        {label}
      </p>
      <div className="mt-1 font-display text-[30px]">{value}</div>
      <p
        className={`mt-1 text-[11px] ${accent ? "text-[#99f6e4]" : warning ? "text-[#c05c39]" : "text-[#6b756d]"}`}
      >
        {note}
      </p>
      {accent && (
        <div className="absolute -bottom-8 -right-5 h-28 w-28 rounded-full border-[18px] border-white/10" />
      )}
    </div>
  );
}

function CategoriesPage({ notify }: { notify: (message: string) => void }) {
  const [categories, setCategories] = useState<CategoryGroup[]>(() =>
    loadCategories(),
  );
  const [newCategory, setNewCategory] = useState("");
  const [subInputs, setSubInputs] = useState<Record<string, string>>({});

  function updateList(next: CategoryGroup[]) {
    setCategories(next);
    saveCategories(next);
  }

  function addCategory(e: FormEvent) {
    e.preventDefault();
    const name = newCategory.trim();
    if (!name) return;
    if (categories.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
      return notify("That category already exists");
    }
    updateList([
      ...categories,
      { id: `cat-${Date.now()}`, name, subcategories: [] },
    ]);
    setNewCategory("");
    notify(`Category "${name}" added`);
  }

  function removeCategory(id: string, name: string) {
    if (categories.length <= 1) {
      return notify("Keep at least one category");
    }
    updateList(categories.filter((c) => c.id !== id));
    notify(`Category "${name}" removed`);
  }

  function addSubcategory(catId: string) {
    const value = (subInputs[catId] || "").trim();
    if (!value) return;
    const target = categories.find((c) => c.id === catId);
    if (
      target?.subcategories.some((s) => s.toLowerCase() === value.toLowerCase())
    ) {
      return notify("That subcategory already exists");
    }
    updateList(
      categories.map((c) =>
        c.id === catId
          ? { ...c, subcategories: [...c.subcategories, value] }
          : c,
      ),
    );
    setSubInputs((prev) => ({ ...prev, [catId]: "" }));
    notify(`Subcategory "${value}" added`);
  }

  function removeSubcategory(catId: string, sub: string) {
    updateList(
      categories.map((c) =>
        c.id === catId
          ? { ...c, subcategories: c.subcategories.filter((s) => s !== sub) }
          : c,
      ),
    );
  }

  return (
    <div className="mx-auto max-w-[1250px]">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Catalog setup</p>
          <h2 className="font-display text-3xl">Categories & subcategories</h2>
          <p className="mt-1 text-sm text-[#687168]">
            Manage categories and subcategories in one structured table.
          </p>
        </div>
        <span className="badge">{categories.length} categories</span>
      </div>

      <form
        onSubmit={addCategory}
        className="mb-5 flex flex-wrap items-end gap-3 rounded-xl border border-[#e2e8f0] bg-white p-4"
      >
        <label className="field-label min-w-[240px] flex-1">
          New category name
          <input
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value)}
            placeholder="e.g. Cosmetics, Bedding, Kitchen…"
            required
          />
        </label>
        <button className="primary-button glass-button-accent">
          <Icon name="plus" /> Add category
        </button>
      </form>

      <div className="overflow-hidden rounded-xl border border-[#e2e8f0] bg-white">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Category</th>
                <th>Subcategories</th>
                <th className="w-72">Add subcategory</th>
                <th className="text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {categories.map((cat) => (
                <tr key={cat.id}>
                  <td className="font-semibold text-[#0f172a]">{cat.name}</td>
                  <td>
                    <div className="flex flex-wrap gap-1.5">
                      {cat.subcategories.length ? (
                        cat.subcategories.map((sub) => (
                          <span
                            key={sub}
                            className="inline-flex items-center gap-1 rounded-md border border-[#e2e8f0] bg-[#f8fafc] px-2 py-0.5 text-xs text-[#334155]"
                          >
                            {sub}
                            <button
                              type="button"
                              onClick={() => removeSubcategory(cat.id, sub)}
                              className="text-[#94a3b8] hover:text-[#dc2626]"
                              aria-label={`Remove ${sub}`}
                            >
                              ×
                            </button>
                          </span>
                        ))
                      ) : (
                        <span className="text-xs text-[#94a3b8]">—</span>
                      )}
                    </div>
                  </td>
                  <td>
                    <div className="flex gap-1.5">
                      <input
                        className="w-full rounded-lg border border-[#cbd5e1] bg-[#fbfcfa] px-2.5 py-1.5 text-xs text-[#0f172a] focus:border-[#2A9D8F] focus:outline-none"
                        value={subInputs[cat.id] || ""}
                        onChange={(e) =>
                          setSubInputs((prev) => ({
                            ...prev,
                            [cat.id]: e.target.value,
                          }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addSubcategory(cat.id);
                          }
                        }}
                        placeholder="New subcategory…"
                      />
                      <button
                        type="button"
                        onClick={() => addSubcategory(cat.id)}
                        className="glass-button shrink-0 py-1.5! px-3! text-xs!"
                      >
                        Add
                      </button>
                    </div>
                  </td>
                  <td className="text-right">
                    <button
                      type="button"
                      onClick={() => removeCategory(cat.id, cat.name)}
                      className="inline-grid h-8 w-8 place-items-center rounded-lg text-[#94a3b8] hover:bg-[#fef2f2] hover:text-[#dc2626]"
                      aria-label={`Delete ${cat.name}`}
                    >
                      <Icon name="trash" size={15} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Receiving({
  data,
  role,
  branchName,
  onData,
  notify,
}: {
  data: State;
  role: Role;
  branchName: string;
  onData: (d: State) => void;
  notify: (s: string) => void;
}) {
  const { t } = useI18n();
  const categoryList = useMemo(() => loadCategories(), []);
  const initial = {
    merchantId: data.merchants[0]?.id || "",
    invoiceNumber: "",
    vatRate: "5",
    name: "",
    category: categoryList[0]?.name || "General",
    subcategory: "",
    type: "variant",
    size: "",
    color: "",
    unit: "pcs",
    supplierItemcode: "",
    quantity: "1",
    cost: "",
    price: "",
    barcode: `${Date.now()}`.slice(-8),
  };
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [label, setLabel] = useState<typeof form | null>(null);
  const [showQuickMerchant, setShowQuickMerchant] = useState(false);
  const [creatingMerchant, setCreatingMerchant] = useState(false);
  const [quickMerchant, setQuickMerchant] = useState({
    name: "",
    contact: "",
    phone: "",
    trn: "",
    address: "",
    paymentTerms: "Due on receipt",
    balance: "",
    notes: "",
  });

  const update = (key: string, value: string) =>
    setForm((f) => ({ ...f, [key]: value }));
  const activeSubcategories =
    categoryList.find((c) => c.name === form.category)?.subcategories || [];

  const netCostTotal =
    form.cost && form.quantity ? Number(form.cost) * Number(form.quantity) : 0;
  const inputVatTotal =
    netCostTotal > 0 ? netCostTotal * (Number(form.vatRate) / 100) : 0;

  async function handleCreateQuickMerchant(e: FormEvent) {
    e.preventDefault();
    setCreatingMerchant(true);
    try {
      const res = await request("/merchants", role, {
        method: "POST",
        body: JSON.stringify(quickMerchant),
      });
      onData(res.state);
      setForm((f) => ({ ...f, merchantId: res.merchant.id }));
      setQuickMerchant({
        name: "",
        contact: "",
        phone: "",
        trn: "",
        address: "",
        paymentTerms: "Due on receipt",
        balance: "",
        notes: "",
      });
      setShowQuickMerchant(false);
      notify(`${res.merchant.name} added and selected`);
    } catch (err) {
      notify((err as Error).message);
    } finally {
      setCreatingMerchant(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form.name || !form.cost || !form.price)
      return notify("Add a name, buying cost, and selling price");
    setSaving(true);
    try {
      const combinedCategory = form.subcategory
        ? `${form.category} / ${form.subcategory}`
        : form.category;
      const next = await request("/receiving", role, {
        method: "POST",
        body: JSON.stringify({
          ...form,
          category: combinedCategory,
          branchName,
        }),
      });
      onData(next);
      setLabel(form);
      setForm({
        ...initial,
        merchantId: form.merchantId,
        invoiceNumber: form.invoiceNumber,
        vatRate: form.vatRate,
        unit: form.unit,
        barcode: `${Date.now()}`.slice(-8),
      });
      notify("Stock received and shared inventory updated");
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function printLabels() {
    if (!label) return;
    try {
      await printProductLabels(
        {
          name: label.name,
          barcode: label.barcode,
          price: Number(label.price),
          size: label.size,
          color: label.color,
        },
        Number(label.quantity),
      );
      notify(
        `${label.quantity} label${Number(label.quantity) === 1 ? "" : "s"} sent to Zebra`,
      );
    } catch (error) {
      notify(`${(error as Error).message}. Using browser print instead.`);
      window.print();
    }
  }

  return (
    <div className="mx-auto max-w-[1200px]">
      <div className="mb-7">
        <p className="eyebrow">
          {t("New delivery")} · {branchName}
        </p>
        <h2 className="font-display text-3xl">{t("Receive stock")}</h2>
        <p className="mt-2 text-sm text-[#687168]">
          Log merchant costs, units, supplier itemcodes, VAT, and shelf labels
          on shared shop inventory.
        </p>
      </div>
      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        <form onSubmit={submit} className="card p-5 md:p-7">
          <div className="form-section">
            <span>01</span>
            <div>
              <h3>{t("Delivery source")}</h3>
              <p>Who supplied these items and what is the tax invoice #?</p>
            </div>
          </div>
          <div className="flex items-end gap-2">
            <label className="field-label flex-1">
              Merchant
              <select
                value={form.merchantId}
                onChange={(e) => update("merchantId", e.target.value)}
              >
                <option value="">Select or add merchant…</option>
                {data.merchants.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                    {m.trn ? ` (TRN: ${m.trn})` : ""}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => setShowQuickMerchant(true)}
              className="glass-button shrink-0"
            >
              <Icon name="plus" size={16} /> New merchant
            </button>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <label className="field-label">
              Supplier Invoice #
              <input
                value={form.invoiceNumber}
                onChange={(e) => update("invoiceNumber", e.target.value)}
                placeholder="e.g. INV-2026-0412"
              />
            </label>
            <label className="field-label">
              Input VAT %
              <select
                value={form.vatRate}
                onChange={(e) => update("vatRate", e.target.value)}
              >
                <option value="5">5% UAE VAT</option>
                <option value="0">0% / Non-VAT supplier</option>
              </select>
            </label>
          </div>
          <div className="form-section mt-8">
            <span>02</span>
            <div>
              <h3>{t("Item details")}</h3>
              <p>Describe the product, unit, and how it should be tracked.</p>
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <label className="field-label md:col-span-2">
              Item name
              <input
                value={form.name}
                onChange={(e) => update("name", e.target.value)}
                placeholder="e.g. Cotton Column Dress"
              />
            </label>
            <label className="field-label">
              Category
              <select
                value={form.category}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    category: e.target.value,
                    subcategory: "",
                  }))
                }
              >
                {categoryList.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field-label">
              Subcategory
              <select
                value={form.subcategory}
                onChange={(e) => update("subcategory", e.target.value)}
                disabled={!activeSubcategories.length}
              >
                <option value="">
                  {activeSubcategories.length
                    ? "None / General"
                    : "No subcategories"}
                </option>
                {activeSubcategories.map((sub) => (
                  <option key={sub} value={sub}>
                    {sub}
                  </option>
                ))}
              </select>
            </label>
            <label className="field-label">
              Unit (for Purchase Report)
              <input
                list="receiving-units"
                value={form.unit}
                onChange={(e) => update("unit", e.target.value)}
                placeholder="pcs, 400ml, 500gram, 1kg…"
              />
              <datalist id="receiving-units">
                <option value="pcs" />
                <option value="500ml" />
                <option value="400ml" />
                <option value="500gram" />
                <option value="1kg" />
                <option value="box" />
              </datalist>
            </label>
            <label className="field-label">
              Supplier Itemcode (for Sales Report)
              <input
                value={form.supplierItemcode}
                onChange={(e) => update("supplierItemcode", e.target.value)}
                placeholder="Optional supplier code"
              />
            </label>
            <label className="field-label md:col-span-2">
              Tracking
              <select
                value={form.type}
                onChange={(e) => update("type", e.target.value)}
              >
                <option value="variant">Size & color variant</option>
                <option value="quantity">Simple quantity</option>
              </select>
            </label>
            {form.type === "variant" && (
              <>
                <label className="field-label">
                  Size
                  <input
                    value={form.size}
                    onChange={(e) => update("size", e.target.value)}
                    placeholder="S, M, L or 38"
                  />
                </label>
                <label className="field-label">
                  Color
                  <input
                    value={form.color}
                    onChange={(e) => update("color", e.target.value)}
                    placeholder="Olive"
                  />
                </label>
              </>
            )}
            <label className="field-label">
              Quantity
              <input
                type="number"
                min="1"
                value={form.quantity}
                onChange={(e) => update("quantity", e.target.value)}
              />
            </label>
            <label className="field-label">
              Barcode
              <input
                value={form.barcode}
                onChange={(e) => update("barcode", e.target.value)}
              />
            </label>
          </div>
          <div className="form-section mt-8">
            <span>03</span>
            <div>
              <h3>{t("Pricing")}</h3>
              <p>Buying cost stays private from cashiers.</p>
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <label className="field-label">
              Buying cost / Rate (ex-VAT)
              <input
                type="number"
                min="0"
                step=".01"
                value={form.cost}
                onChange={(e) => update("cost", e.target.value)}
                placeholder="0.00"
              />
            </label>
            <label className="field-label">
              Selling price (incl. VAT)
              <input
                type="number"
                min="0"
                step=".01"
                value={form.price}
                onChange={(e) => update("price", e.target.value)}
                placeholder="0.00"
              />
            </label>
          </div>
          <div className="mt-7 flex justify-end">
            <button
              disabled={saving}
              className="primary-button glass-button-accent"
            >
              {saving ? (
                "Saving…"
              ) : (
                <>
                  <Icon name="plus" /> Receive items
                </>
              )}
            </button>
          </div>
        </form>
        <div className="space-y-5">
          <div className="card p-5">
            <h3 className="section-title">{t("Delivery summary")}</h3>
            <div className="mt-5 space-y-3 text-sm">
              <Summary
                label="Units"
                value={`${form.quantity} ${form.unit || "pcs"}`}
              />
              <Summary
                label="Stock cost (ex-VAT)"
                value={form.cost ? <Money value={netCostTotal} /> : "—"}
              />
              {Number(form.vatRate) > 0 && (
                <Summary
                  label={`Input VAT (${form.vatRate}%)`}
                  value={form.cost ? <Money value={inputVatTotal} /> : "—"}
                />
              )}
              <Summary
                label="Retail value"
                value={
                  form.price ? (
                    <Money value={Number(form.price) * Number(form.quantity)} />
                  ) : (
                    "—"
                  )
                }
              />
              <div className="border-t border-[#e2e8f0] pt-3">
                <Summary
                  label="Projected margin"
                  value={
                    form.price && form.cost
                      ? `${Math.round((1 - Number(form.cost) / Number(form.price)) * 100)}%`
                      : "—"
                  }
                  strong
                />
              </div>
            </div>
          </div>
          <div className={`card p-5 ${label ? "" : "opacity-55"}`}>
            <div className="mb-4 flex items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#f1f5f9]">
                <Icon name="printer" />
              </div>
              <div>
                <h3 className="font-semibold">{t("Shelf labels")}</h3>
                <p className="text-xs text-[#7a827b]">
                  {label ? "Ready to print" : "Receive an item first"}
                </p>
              </div>
            </div>
            {label && (
              <div className="label-preview">
                <div className="text-[10px] uppercase tracking-widest">
                  Nova POS
                </div>
                <strong>{label.name}</strong>
                <span>
                  {[label.size, label.color].filter(Boolean).join(" · ")}
                </span>
                <div className="barcode">|||| || | |||| | | |||</div>
                <div className="flex w-full justify-between">
                  <span>{label.barcode}</span>
                  <strong>
                    <Money value={Number(label.price)} />
                  </strong>
                </div>
              </div>
            )}
            <button
              disabled={!label}
              onClick={printLabels}
              className="glass-button mt-4 w-full justify-center"
            >
              <Icon name="printer" /> Print {label?.quantity || 0} labels
            </button>
          </div>
        </div>
      </div>

      {showQuickMerchant && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-[#0f172a]/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleCreateQuickMerchant}
            className="my-6 w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl"
          >
            <div className="mb-4 flex items-start justify-between">
              <div>
                <p className="eyebrow">Quick supplier setup</p>
                <h3 className="font-display text-2xl">Add merchant</h3>
                <p className="mt-1 text-xs text-[#64748b]">
                  Saves to Merchants and selects it for this delivery.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowQuickMerchant(false)}
                className="icon-button text-lg"
                aria-label="Close"
              >
                ×
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="field-label sm:col-span-2">
                Business / merchant name
                <input
                  autoFocus
                  required
                  value={quickMerchant.name}
                  onChange={(e) =>
                    setQuickMerchant({ ...quickMerchant, name: e.target.value })
                  }
                  placeholder="e.g. Al Noor General Trading LLC"
                />
              </label>
              <label className="field-label">
                Contact person
                <input
                  required
                  value={quickMerchant.contact}
                  onChange={(e) =>
                    setQuickMerchant({
                      ...quickMerchant,
                      contact: e.target.value,
                    })
                  }
                  placeholder="Full name"
                />
              </label>
              <label className="field-label">
                Phone number
                <input
                  required
                  type="tel"
                  value={quickMerchant.phone}
                  onChange={(e) =>
                    setQuickMerchant({
                      ...quickMerchant,
                      phone: e.target.value,
                    })
                  }
                  placeholder="+971 50 000 0000"
                />
              </label>
              <label className="field-label sm:col-span-2">
                UAE TRN (15 digits, optional)
                <input
                  maxLength={15}
                  value={quickMerchant.trn}
                  onChange={(e) =>
                    setQuickMerchant({
                      ...quickMerchant,
                      trn: e.target.value.replace(/\D/g, ""),
                    })
                  }
                  placeholder="100XXXXXXXXXXXX"
                />
              </label>
              <label className="field-label">
                Payment terms
                <select
                  value={quickMerchant.paymentTerms}
                  onChange={(e) =>
                    setQuickMerchant({
                      ...quickMerchant,
                      paymentTerms: e.target.value,
                    })
                  }
                >
                  <option>Due on receipt</option>
                  <option>Net 7 days</option>
                  <option>Net 15 days</option>
                  <option>Net 30 days</option>
                  <option>Pay on delivery</option>
                </select>
              </label>
              <label className="field-label">
                Opening balance (AED)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={quickMerchant.balance}
                  onChange={(e) =>
                    setQuickMerchant({
                      ...quickMerchant,
                      balance: e.target.value,
                    })
                  }
                  placeholder="0.00"
                />
              </label>
            </div>

            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setShowQuickMerchant(false)}
                className="glass-button flex-1 justify-center"
              >
                Cancel
              </button>
              <button
                disabled={creatingMerchant}
                className="primary-button glass-button-accent flex-1 justify-center"
              >
                {creatingMerchant ? "Saving…" : "Save & select"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function Summary({
  label,
  value,
  strong,
}: {
  label: string;
  value: React.ReactNode;
  strong?: boolean;
}) {
  return (
    <div className="flex justify-between">
      <span className="text-[#747d75]">{label}</span>
      <span className={strong ? "font-bold text-[#1F7A6E]" : "font-medium"}>
        {value}
      </span>
    </div>
  );
}

function BarcodeSvg({ value }: { value: string }) {
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (!svgRef.current || !value) return;
    try {
      JsBarcode(svgRef.current, value, {
        format: "CODE128",
        lineColor: "#0f172a",
        width: 2,
        height: 64,
        displayValue: true,
        fontSize: 13,
        margin: 1,
        background: "#ffffff",
      });
    } catch {
      // Fallback if barcode contains unsupported characters
    }
  }, [value]);

  return <svg ref={svgRef} className="mx-auto max-w-full" />;
}

function Inventory({
  data,
  role,
  permissions,
  onData,
  notify,
}: {
  data: State;
  role: Role;
  permissions: StaffPermissions;
  onData: (data: State) => void;
  notify: (message: string) => void;
}) {
  const { t } = useI18n();
  const canRestock = permissions.screens.includes("receiving");
  const canEditPrice = permissions.editPrices;
  const canViewFinancials = permissions.viewFinancials;
  const categoryList = useMemo(() => loadCategories(), []);

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [labelQty, setLabelQty] = useState("1");
  const [editing, setEditing] = useState<Product | null>(null);
  const [newPrice, setNewPrice] = useState("");
  const [restocking, setRestocking] = useState<Product | null>(null);
  const [restockForm, setRestockForm] = useState({
    merchantId: "",
    quantity: "1",
    cost: "",
    price: "",
  });
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [editForm, setEditForm] = useState({
    name: "",
    category: "",
    barcode: "",
    unit: "pcs",
    supplierItemcode: "",
    type: "variant" as "variant" | "quantity",
    size: "",
    color: "",
    quantity: "0",
    lowAt: "3",
    cost: "",
    price: "",
    merchantId: "",
  });
  const [saving, setSaving] = useState(false);

  const selected = data.products.find((p) => p.id === selectedId) || null;
  const categories = [
    "All",
    ...Array.from(new Set(data.products.map((p) => p.category))),
  ];
  const products = data.products.filter(
    (p) =>
      (filter === "All" || p.category === filter) &&
      `${p.name} ${p.barcode} ${p.color || ""} ${p.supplierItemcode || ""}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );

  function openEditProduct(product: Product) {
    setEditingProduct(product);
    setEditForm({
      name: product.name,
      category: product.category,
      barcode: product.barcode,
      unit: product.unit || "pcs",
      supplierItemcode: product.supplierItemcode || "",
      type: product.type || "variant",
      size: product.size || "",
      color: product.color || "",
      quantity: String(product.quantity),
      lowAt: String(product.lowAt),
      cost: product.cost != null ? String(product.cost) : "",
      price: String(product.price),
      merchantId: product.merchantId || "",
    });
  }

  async function submitEditProduct(event: FormEvent) {
    event.preventDefault();
    if (!editingProduct) return;
    if (
      !editForm.name.trim() ||
      !editForm.barcode.trim() ||
      !Number(editForm.price)
    ) {
      return notify("Name, barcode, and a valid selling price are required");
    }
    setSaving(true);
    try {
      const result = await request(`/products/${editingProduct.id}`, role, {
        method: "PUT",
        body: JSON.stringify({
          ...editForm,
          quantity: Math.max(0, Number(editForm.quantity) || 0),
          lowAt: Math.max(0, Number(editForm.lowAt) || 0),
          cost: editForm.cost !== "" ? Number(editForm.cost) : undefined,
          price: Number(editForm.price),
        }),
      });
      onData(result.state);
      setEditingProduct(null);
      notify(`${editForm.name.trim()} updated`);
    } catch (error) {
      notify((error as Error).message);
    } finally {
      setSaving(false);
    }
  }

  function openRestock(product: Product) {
    setRestocking(product);
    setRestockForm({
      merchantId: product.merchantId || data.merchants[0]?.id || "",
      quantity: "1",
      cost: product.cost != null ? String(product.cost) : "",
      price: String(product.price),
    });
  }

  async function submitRestock(event: FormEvent) {
    event.preventDefault();
    if (!restocking) return;
    if (!restockForm.quantity || !restockForm.cost || !restockForm.price) {
      return notify("Enter quantity, buying cost, and selling price");
    }
    setSaving(true);
    try {
      const next = await request("/receiving", role, {
        method: "POST",
        body: JSON.stringify({
          merchantId: restockForm.merchantId,
          name: restocking.name,
          category: restocking.category,
          type: restocking.type,
          size: restocking.size || "",
          color: restocking.color || "",
          unit: restocking.unit || "pcs",
          supplierItemcode: restocking.supplierItemcode || "",
          barcode: restocking.barcode,
          quantity: restockForm.quantity,
          cost: restockForm.cost,
          price: restockForm.price,
        }),
      });
      onData(next);
      notify(`Added ${restockForm.quantity} × ${restocking.name} to stock`);
      setRestocking(null);
    } catch (error) {
      notify((error as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function updatePrice(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      const result = await request(`/products/${editing.id}/price`, role, {
        method: "PUT",
        body: JSON.stringify({ price: newPrice }),
      });
      onData(result.state);
      setEditing(null);
      notify(`${editing.name} price updated`);
    } catch (error) {
      notify((error as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handlePrintLabels(product: Product) {
    const qty = Math.max(1, Number(labelQty) || 1);
    try {
      await printProductLabels(
        {
          name: product.name,
          barcode: product.barcode,
          price: Number(product.price),
          size: product.size,
          color: product.color,
        },
        qty,
      );
      notify(`${qty} label${qty === 1 ? "" : "s"} sent to Zebra`);
    } catch (error) {
      notify(`${(error as Error).message}. Using browser print instead.`);
      window.print();
    }
  }

  const editPriceModal = editing && (
    <div className="fixed inset-0 z-50 grid place-items-center bg-[#0f172a]/60 p-4 backdrop-blur-sm">
      <form
        onSubmit={updatePrice}
        className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl"
      >
        <p className="eyebrow">Price update</p>
        <h3 className="font-display text-2xl">Change selling price</h3>
        <p className="mt-2 text-sm text-[#64748b]">{editing.name}</p>
        <div className="my-5 grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-[#f8fafc] p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#94a3b8]">
              Current price
            </p>
            <p className="mt-1 font-semibold">
              <Money value={editing.price} />
            </p>
          </div>
          <label className="field-label">
            New price
            <input
              autoFocus
              type="number"
              min=".01"
              step=".01"
              value={newPrice}
              onChange={(event) => setNewPrice(event.target.value)}
              required
            />
          </label>
        </div>
        <p className="mb-5 text-[11px] leading-relaxed text-[#64748b]">
          Your name, the previous price, and the new price will be saved to
          activity history.
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setEditing(null)}
            className="glass-button flex-1 justify-center"
          >
            Cancel
          </button>
          <button
            disabled={saving}
            className="primary-button glass-button-accent flex-1 justify-center"
          >
            {saving ? "Saving…" : "Update price"}
          </button>
        </div>
      </form>
    </div>
  );

  const editProductModal = editingProduct && (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-[#0f172a]/60 p-4 backdrop-blur-sm">
      <form
        onSubmit={submitEditProduct}
        className="my-6 w-full max-w-2xl rounded-3xl bg-white p-6 shadow-2xl"
      >
        <div className="mb-5 flex items-start justify-between">
          <div>
            <p className="eyebrow">Edit inventory item</p>
            <h3 className="font-display text-2xl">{editingProduct.name}</h3>
          </div>
          <button
            type="button"
            onClick={() => setEditingProduct(null)}
            className="icon-button text-lg"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <label className="field-label sm:col-span-2">
            Product name
            <input
              autoFocus
              required
              value={editForm.name}
              onChange={(e) =>
                setEditForm({ ...editForm, name: e.target.value })
              }
            />
          </label>

          <label className="field-label">
            Category
            <input
              list="edit-product-categories"
              required
              value={editForm.category}
              onChange={(e) =>
                setEditForm({ ...editForm, category: e.target.value })
              }
            />
            <datalist id="edit-product-categories">
              {categoryList.map((c) => (
                <option key={c.id} value={c.name} />
              ))}
            </datalist>
          </label>

          <label className="field-label">
            Barcode
            <input
              required
              value={editForm.barcode}
              onChange={(e) =>
                setEditForm({ ...editForm, barcode: e.target.value })
              }
            />
          </label>

          <label className="field-label">
            Unit
            <input
              value={editForm.unit}
              onChange={(e) =>
                setEditForm({ ...editForm, unit: e.target.value })
              }
              placeholder="pcs, 500ml, 1kg…"
            />
          </label>

          <label className="field-label">
            Supplier itemcode
            <input
              value={editForm.supplierItemcode}
              onChange={(e) =>
                setEditForm({ ...editForm, supplierItemcode: e.target.value })
              }
            />
          </label>

          <label className="field-label">
            Size
            <input
              value={editForm.size}
              onChange={(e) =>
                setEditForm({ ...editForm, size: e.target.value })
              }
              placeholder="Optional"
            />
          </label>

          <label className="field-label">
            Color
            <input
              value={editForm.color}
              onChange={(e) =>
                setEditForm({ ...editForm, color: e.target.value })
              }
              placeholder="Optional"
            />
          </label>

          <label className="field-label">
            In stock quantity
            <input
              type="number"
              min="0"
              required
              value={editForm.quantity}
              onChange={(e) =>
                setEditForm({ ...editForm, quantity: e.target.value })
              }
            />
          </label>

          <label className="field-label">
            Low stock alert at
            <input
              type="number"
              min="0"
              required
              value={editForm.lowAt}
              onChange={(e) =>
                setEditForm({ ...editForm, lowAt: e.target.value })
              }
            />
          </label>

          {canViewFinancials && (
            <label className="field-label">
              Buying cost (AED)
              <input
                type="number"
                min="0"
                step=".01"
                value={editForm.cost}
                onChange={(e) =>
                  setEditForm({ ...editForm, cost: e.target.value })
                }
              />
            </label>
          )}

          <label className="field-label">
            Selling price (AED)
            <input
              type="number"
              min=".01"
              step=".01"
              required
              value={editForm.price}
              onChange={(e) =>
                setEditForm({ ...editForm, price: e.target.value })
              }
            />
          </label>

          <label className="field-label sm:col-span-2">
            Supplier / Merchant
            <select
              value={editForm.merchantId}
              onChange={(e) =>
                setEditForm({ ...editForm, merchantId: e.target.value })
              }
            >
              <option value="">None</option>
              {data.merchants.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="mt-6 flex gap-2">
          <button
            type="button"
            onClick={() => setEditingProduct(null)}
            className="glass-button flex-1 justify-center"
          >
            Cancel
          </button>
          <button
            disabled={saving}
            className="primary-button glass-button-accent flex-1 justify-center"
          >
            {saving ? "Saving…" : "Save changes"}
          </button>
        </div>
      </form>
    </div>
  );

  const restockModal = restocking && (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-[#0f172a]/60 p-4 backdrop-blur-sm">
      <form
        onSubmit={submitRestock}
        className="my-6 w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl"
      >
        <div className="mb-5 flex items-start justify-between">
          <div>
            <p className="eyebrow">Restock inventory</p>
            <h3 className="font-display text-2xl">{restocking.name}</h3>
            <p className="mt-1 text-xs text-[#64748b]">
              Current stock: {restocking.quantity} · Barcode{" "}
              {restocking.barcode}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setRestocking(null)}
            className="icon-button text-lg"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <div className="space-y-4">
          <label className="field-label">
            Supplier / Merchant
            <select
              value={restockForm.merchantId}
              onChange={(e) =>
                setRestockForm({ ...restockForm, merchantId: e.target.value })
              }
            >
              {data.merchants.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>

          <label className="field-label">
            Quantity to add
            <input
              autoFocus
              type="number"
              min="1"
              required
              value={restockForm.quantity}
              onChange={(e) =>
                setRestockForm({ ...restockForm, quantity: e.target.value })
              }
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="field-label">
              Buying cost
              <input
                type="number"
                min="0"
                step=".01"
                required
                value={restockForm.cost}
                onChange={(e) =>
                  setRestockForm({ ...restockForm, cost: e.target.value })
                }
                placeholder="0.00"
              />
            </label>
            <label className="field-label">
              Selling price
              <input
                type="number"
                min=".01"
                step=".01"
                required
                value={restockForm.price}
                onChange={(e) =>
                  setRestockForm({ ...restockForm, price: e.target.value })
                }
                placeholder="0.00"
              />
            </label>
          </div>
        </div>

        <div className="mt-5 rounded-xl bg-[#e6f4f1] p-3 text-xs text-[#1F7A6E]">
          New stock total will be{" "}
          <strong>
            {restocking.quantity +
              Math.max(0, Number(restockForm.quantity) || 0)}{" "}
            units
          </strong>
          .
        </div>

        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={() => setRestocking(null)}
            className="glass-button flex-1 justify-center"
          >
            Cancel
          </button>
          <button
            disabled={saving}
            className="primary-button glass-button-accent flex-1 justify-center"
          >
            {saving ? (
              "Restocking…"
            ) : (
              <>
                <Icon name="plus" /> Add stock
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );

  if (selected) {
    const supplier = data.merchants.find((m) => m.id === selected.merchantId);
    const productSales = data.sales.filter((sale) =>
      sale.items.some((item) => item.productId === selected.id),
    );
    const totalSold = productSales.reduce(
      (sum, sale) =>
        sum +
        sale.items
          .filter((item) => item.productId === selected.id)
          .reduce((n, item) => n + item.quantity, 0),
      0,
    );
    const unitProfit =
      selected.cost != null ? selected.price - selected.cost : null;
    const marginPct =
      selected.cost != null && selected.price > 0
        ? Math.round(((selected.price - selected.cost) / selected.price) * 100)
        : null;

    return (
      <div className="mx-auto max-w-[1200px]">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <button onClick={() => setSelectedId(null)} className="glass-button">
            <span className="inline-flex rotate-180">
              <Icon name="arrow" size={16} />
            </span>
            Back to inventory
          </button>
          <div className="flex flex-wrap gap-2">
            {canRestock && (
              <button
                onClick={() => openRestock(selected)}
                className="primary-button glass-button-accent"
              >
                <Icon name="plus" /> Restock item
              </button>
            )}
            <button
              onClick={() => openEditProduct(selected)}
              className="glass-button"
            >
              Edit product
            </button>
            {canEditPrice && (
              <button
                onClick={() => {
                  setEditing(selected);
                  setNewPrice(String(selected.price));
                }}
                className="glass-button"
              >
                Edit selling price
              </button>
            )}
            <button
              onClick={() => handlePrintLabels(selected)}
              className="glass-button"
            >
              <Icon name="printer" /> Print labels
            </button>
          </div>
        </div>

        <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="eyebrow">{selected.category}</p>
            <h2 className="font-display text-3xl">{selected.name}</h2>
            <p className="mt-1 text-sm text-[#687168]">
              Unit: {selected.unit || "pcs"}
              {selected.supplierItemcode
                ? ` · Supplier Itemcode: ${selected.supplierItemcode}`
                : ""}
            </p>
          </div>
          {selected.quantity === 0 ? (
            <span className="badge danger">Out of stock</span>
          ) : selected.quantity <= selected.lowAt ? (
            <span className="badge danger">Low stock</span>
          ) : (
            <span className="badge success">Healthy stock</span>
          )}
        </div>

        <div className="grid gap-5 lg:grid-cols-[1.2fr_.8fr]">
          <div className="space-y-5">
            <section className="card p-6">
              <h3 className="section-title mb-5">Stock & pricing</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-2xl bg-[#f8fafc] p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#94a3b8]">
                    Selling price
                  </p>
                  <p className="mt-1 font-display text-2xl text-[#0f172a]">
                    <Money value={selected.price} />
                  </p>
                </div>
                <div className="rounded-2xl bg-[#f8fafc] p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#94a3b8]">
                    In stock
                  </p>
                  <p className="mt-1 font-display text-2xl text-[#0f172a]">
                    {selected.quantity}{" "}
                    <span className="text-xs font-normal text-[#64748b]">
                      {selected.unit || "pcs"} (alert at {selected.lowAt})
                    </span>
                  </p>
                </div>
                {canViewFinancials && selected.cost != null && (
                  <>
                    <div className="rounded-2xl bg-[#f8fafc] p-4">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#94a3b8]">
                        Buying cost
                      </p>
                      <p className="mt-1 font-display text-2xl text-[#0f172a]">
                        <Money value={selected.cost} />
                      </p>
                    </div>
                    <div className="rounded-2xl bg-[#e6f4f1] p-4">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#1F7A6E]">
                        Unit profit & margin
                      </p>
                      <p className="mt-1 font-display text-2xl text-[#0F292E]">
                        <Money value={unitProfit || 0} />{" "}
                        <span className="text-xs font-semibold">
                          ({marginPct}%)
                        </span>
                      </p>
                    </div>
                  </>
                )}
              </div>

              <div className="mt-5 space-y-2.5 border-t border-[#e2e8f0] pt-4 text-sm">
                <Summary
                  label="Total retail value in stock"
                  value={<Money value={selected.price * selected.quantity} />}
                />
                {canViewFinancials && selected.cost != null && (
                  <Summary
                    label="Total cost value in stock"
                    value={<Money value={selected.cost * selected.quantity} />}
                  />
                )}
                <Summary
                  label="Total units sold"
                  value={`${totalSold} units`}
                />
                <Summary label="Barcode number" value={selected.barcode} />
              </div>
            </section>

            <section className="card p-6">
              <div className="mb-4 flex items-center gap-3">
                <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#e6f4f1] text-[#1F7A6E]">
                  <Icon name="merchants" />
                </div>
                <div>
                  <h3 className="section-title">Supplier information</h3>
                  <p className="text-xs text-[#7c847e]">
                    Merchant linked to this item
                  </p>
                </div>
              </div>
              {supplier ? (
                <div className="space-y-3 text-sm">
                  <Summary label="Business name" value={supplier.name} strong />
                  <Summary label="Contact person" value={supplier.contact} />
                  <Summary label="Phone" value={supplier.phone} />
                  {supplier.trn && (
                    <Summary label="UAE TRN" value={supplier.trn} />
                  )}
                  {supplier.paymentTerms && (
                    <Summary
                      label="Payment terms"
                      value={supplier.paymentTerms}
                    />
                  )}
                </div>
              ) : (
                <p className="text-sm text-[#64748b]">
                  No supplier is linked to this product.
                </p>
              )}
            </section>
          </div>

          <div className="space-y-5">
            <section className="card p-6">
              <h3 className="section-title mb-1">Scannable barcode</h3>
              <p className="mb-4 text-xs text-[#7c847e]">
                Ready for USB scanner or Zebra ZD220 label printing
              </p>

              <div className="rounded-2xl border border-dashed border-[#cbd5e1] bg-white p-5 text-center">
                <div className="mt-1 text-sm font-bold text-[#0f172a]">
                  {selected.name}
                </div>
                {(selected.size || selected.color) && (
                  <div className="text-xs text-[#64748b]">
                    {[selected.size, selected.color]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                )}
                <div className="my-3 flex justify-center">
                  <BarcodeSvg value={selected.barcode} />
                </div>
                <div className="text-base font-bold text-[#0f172a]">
                  <Money value={selected.price} />
                </div>
              </div>

              <div className="mt-4 flex items-end gap-2">
                <label className="field-label w-24">
                  Copies
                  <input
                    type="number"
                    min="1"
                    value={labelQty}
                    onChange={(e) => setLabelQty(e.target.value)}
                  />
                </label>
                <button
                  onClick={() => handlePrintLabels(selected)}
                  className="primary-button glass-button-accent flex-1 justify-center"
                >
                  <Icon name="printer" /> Print {labelQty || 1} label
                  {Number(labelQty) === 1 ? "" : "s"}
                </button>
              </div>
            </section>
          </div>
        </div>

        {editPriceModal}
        {editProductModal}
        {restockModal}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px]">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Stock room · Shared inventory</p>
          <h2 className="font-display text-3xl">{t("Everything you carry")}</h2>
          <p className="mt-2 text-sm text-[#687168]">
            {data.products.reduce((n, p) => n + p.quantity, 0)} units across{" "}
            {data.products.length} variants
          </p>
        </div>
        <button className="glass-button">
          <Icon name="box" /> {t("Export inventory")}
        </button>
      </div>
      <div className="card overflow-hidden">
        <div className="flex flex-wrap gap-3 border-b border-[#e2e8f0] p-4 md:p-5">
          <div className="relative min-w-[220px] flex-1">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#788078]">
              <Icon name="search" size={17} />
            </span>
            <input
              className="search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, barcode, color, or supplier code…"
            />
          </div>
          <select
            className="filter-select"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Product</th>
                <th>Unit / Code</th>
                <th>Barcode</th>
                <th>In stock</th>
                <th>Retail</th>
                <th>Status</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr
                  key={p.id}
                  onClick={() => {
                    setSelectedId(p.id);
                    setLabelQty("1");
                  }}
                  className="cursor-pointer transition hover:bg-[#f4f8f7]"
                >
                  <td>
                    <div className="font-semibold text-[#0f172a]">{p.name}</div>
                    <div className="text-xs text-[#8a918b]">{p.category}</div>
                  </td>
                  <td className="text-xs">
                    <span>{p.unit || "pcs"}</span>
                    {p.supplierItemcode && (
                      <span className="ml-1.5 text-[#64748b]">
                        · #{p.supplierItemcode}
                      </span>
                    )}
                  </td>
                  <td className="font-mono text-xs">{p.barcode}</td>
                  <td className="font-semibold">{p.quantity}</td>
                  <td>
                    <div className="flex items-center gap-2">
                      <span>
                        <Money value={p.price} />
                      </span>
                      {canEditPrice && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditing(p);
                            setNewPrice(String(p.price));
                          }}
                          className="rounded-lg border border-[#e2e8f0] px-2 py-1 text-[10px] font-semibold text-[#475569] hover:border-[#2A9D8F] hover:text-[#1F7A6E]"
                        >
                          Price
                        </button>
                      )}
                    </div>
                  </td>
                  <td>
                    {p.quantity === 0 ? (
                      <span className="badge danger">Out of stock</span>
                    ) : p.quantity <= p.lowAt ? (
                      <span className="badge danger">Low stock</span>
                    ) : (
                      <span className="badge success">Healthy</span>
                    )}
                  </td>
                  <td className="text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditProduct(p);
                        }}
                        className="rounded-lg border border-[#e2e8f0] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#334155] hover:border-[#2A9D8F] hover:text-[#1F7A6E]"
                      >
                        Edit
                      </button>
                      {canRestock && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openRestock(p);
                          }}
                          className="rounded-lg bg-[#e6f4f1] px-2.5 py-1.5 text-[11px] font-semibold text-[#1F7A6E] hover:bg-[#cdeae4]"
                        >
                          + Restock
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!products.length && (
            <div className="p-12 text-center text-sm text-[#7a827b]">
              No products match that search.
            </div>
          )}
        </div>
      </div>
      {editPriceModal}
      {editProductModal}
      {restockModal}
    </div>
  );
}
function Cashier({
  data,
  role,
  permissions,
  registerId,
  branchName,
  onRegisterChange,
  onBranchChange,
  onData,
  notify,
}: {
  data: State;
  role: Role;
  permissions: StaffPermissions;
  registerId: string;
  branchName: string;
  onRegisterChange: (r: string) => void;
  onBranchChange: (b: string) => void;
  onData: (d: State) => void;
  notify: (s: string) => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const scanInputRef = useRef<HTMLInputElement | null>(null);
  const scanBufferRef = useRef("");
  const scanTimerRef = useRef<number | null>(null);

  function focusScanner() {
    setTimeout(() => {
      scanInputRef.current?.focus();
    }, 0);
  }

  const initialDraft = useMemo(() => loadActiveCart(registerId), [registerId]);

  const [cart, setCart] = useState<{ product: Product; quantity: number }[]>(
    () => initialDraft.items,
  );
  const [discount, setDiscount] = useState(() => initialDraft.discount);
  const [method, setMethod] = useState<"Cash" | "Card" | "Credit" | "Split">(
    () => initialDraft.method,
  );
  const [cashReceived, setCashReceived] = useState(
    () => initialDraft.cashReceived,
  );
  const [lastTender, setLastTender] = useState<{
    tendered: number;
    change: number;
  } | null>(null);
  const [splitCash, setSplitCash] = useState(() => initialDraft.splitCash);
  const [emirate, setEmirate] = useState(() => initialDraft.emirate);
  const [paying, setPaying] = useState(false);
  const [receipt, setReceipt] = useState<Sale | null>(null);
  const [showB2B, setShowB2B] = useState(() =>
    Boolean(
      initialDraft.customerName ||
      initialDraft.customerTrn ||
      initialDraft.method === "Credit",
    ),
  );
  const [customerName, setCustomerName] = useState(
    () => initialDraft.customerName,
  );
  const [customerPhone, setCustomerPhone] = useState(
    () => initialDraft.customerPhone,
  );
  const [customerAddress, setCustomerAddress] = useState(
    () => initialDraft.customerAddress,
  );
  const [customerTrn, setCustomerTrn] = useState(
    () => initialDraft.customerTrn,
  );

  const [parkedCarts, setParkedCarts] = useState<ParkedCart[]>(() =>
    loadParkedCarts(registerId),
  );
  const [showParkedModal, setShowParkedModal] = useState(false);
  const [showToolsModal, setShowToolsModal] = useState(false);

  useEffect(() => {
    setParkedCarts(loadParkedCarts(registerId));
  }, [registerId]);

  // Reload the active cart if the cashier switches registerId (guarded against overwrite)
  const prevRegisterRef = useRef(registerId);
  const skipNextSaveRef = useRef(false);

  useEffect(() => {
    if (prevRegisterRef.current === registerId) return;
    prevRegisterRef.current = registerId;
    skipNextSaveRef.current = true;
    const next = loadActiveCart(registerId);
    setCart(next.items);
    setDiscount(next.discount);
    setMethod(next.method);
    setEmirate(next.emirate);
    setCashReceived(next.cashReceived);
    setSplitCash(next.splitCash);
    setCustomerName(next.customerName);
    setCustomerPhone(next.customerPhone);
    setCustomerAddress(next.customerAddress);
    setCustomerTrn(next.customerTrn);
    setShowB2B(
      Boolean(
        next.customerName || next.customerTrn || next.method === "Credit",
      ),
    );
    setLastTender(null);
  }, [registerId]);

  // Persist the active cart across tab switches
  useEffect(() => {
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
    saveActiveCart(registerId, {
      items: cart,
      discount,
      method,
      emirate,
      cashReceived,
      splitCash,
      customerName,
      customerPhone,
      customerAddress,
      customerTrn,
    });
  }, [
    registerId,
    cart,
    discount,
    method,
    emirate,
    cashReceived,
    splitCash,
    customerName,
    customerPhone,
    customerAddress,
    customerTrn,
  ]);

  // Sync cart items if prices, names, or stock changed in Inventory
  useEffect(() => {
    if (!data.products.length) return;
    setCart((prev) => {
      if (!prev.length) return prev;
      let changed = false;
      const synced = prev
        .map((item) => {
          const latest = data.products.find((p) => p.id === item.product.id);
          if (!latest || latest.quantity <= 0) {
            changed = true;
            return null;
          }
          const nextQty = Math.min(item.quantity, latest.quantity);
          if (
            latest.price !== item.product.price ||
            latest.name !== item.product.name ||
            latest.quantity !== item.product.quantity ||
            nextQty !== item.quantity
          ) {
            changed = true;
            return { product: latest, quantity: nextQty };
          }
          return item;
        })
        .filter((x): x is { product: Product; quantity: number } => x !== null);
      return changed ? synced : prev;
    });
  }, [data.products]);

  function updateParkedCarts(
    updater: ParkedCart[] | ((prev: ParkedCart[]) => ParkedCart[]),
  ) {
    setParkedCarts((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      saveParkedCarts(registerId, next);
      return next;
    });
  }

  const [showReturnModal, setShowReturnModal] = useState(false);
  const [returnSearch, setReturnSearch] = useState("");
  const [selectedReturnSale, setSelectedReturnSale] = useState<Sale | null>(
    null,
  );
  const [returnQtys, setReturnQtys] = useState<Record<string, number>>({});
  const [returnReason, setReturnReason] = useState("");
  const [submittingReturn, setSubmittingReturn] = useState(false);
  const [editingSalePayment, setEditingSalePayment] = useState<Sale | null>(
    null,
  );

  const todayKey = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  })();

  const [showSalesLog, setShowSalesLog] = useState(false);
  const [reportDate, setReportDate] = useState(todayKey);
  const [zScope, setZScope] = useState<"shift" | "day">("shift");
  const [zCashier, setZCashier] = useState<string>(requestStaff.name);
  const [showZModal, setShowZModal] = useState(false);
  const [openingFloat, setOpeningFloat] = useState("0");
  const [cashPaidOut, setCashPaidOut] = useState("0");
  const [countedCash, setCountedCash] = useState("");
  const [zNotes, setZNotes] = useState("");
  const [closingDay, setClosingDay] = useState(false);
  const [activeZReport, setActiveZReport] = useState<ZReport | null>(null);

  function add(product: Product) {
    setCart((c) => {
      const found = c.find((x) => x.product.id === product.id);
      return found
        ? c.map((x) =>
            x.product.id === product.id
              ? { ...x, quantity: Math.min(product.quantity, x.quantity + 1) }
              : x,
          )
        : [...c, { product, quantity: 1 }];
    });
    setQuery("");
    focusScanner();
  }

  function processBarcode(rawCode: string) {
    const code = rawCode.trim();
    if (!code) return;
    const found = data.products.find((p) => p.barcode.trim() === code);
    if (found) {
      if (found.quantity <= 0) {
        notify(`${found.name} is out of stock`);
      } else {
        add(found);
      }
    } else {
      notify(`No item found for barcode ${code}`);
    }
    setQuery("");
    focusScanner();
  }

  function scan(e: FormEvent) {
    e.preventDefault();
    processBarcode(query);
  }

  // Refocus the barcode input whenever all POS modals are closed
  useEffect(() => {
    if (
      !showToolsModal &&
      !showParkedModal &&
      !showReturnModal &&
      !showSalesLog &&
      !showZModal &&
      !activeZReport &&
      !receipt &&
      !editingSalePayment
    ) {
      focusScanner();
    }
  }, [
    showToolsModal,
    showParkedModal,
    showReturnModal,
    showSalesLog,
    showZModal,
    activeZReport,
    receipt,
    editingSalePayment,
  ]);

  // Capture-phase barcode buffer so USB scans still work even if focus is not in the scan input
  useEffect(() => {
    function handleGlobalScanKey(e: KeyboardEvent) {
      if (
        showToolsModal ||
        showParkedModal ||
        showReturnModal ||
        showSalesLog ||
        showZModal ||
        activeZReport ||
        receipt ||
        editingSalePayment
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const tag = (document.activeElement?.tagName || "").toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (e.key === "Enter") {
        if (scanBufferRef.current.length >= 2) {
          e.preventDefault();
          const code = scanBufferRef.current;
          scanBufferRef.current = "";
          if (scanTimerRef.current) window.clearTimeout(scanTimerRef.current);
          processBarcode(code);
        }
        return;
      }

      if (e.key.length === 1) {
        e.preventDefault();
        scanBufferRef.current += e.key;
        if (scanTimerRef.current) window.clearTimeout(scanTimerRef.current);
        scanTimerRef.current = window.setTimeout(() => {
          scanBufferRef.current = "";
        }, 300);
      }
    }

    window.addEventListener("keydown", handleGlobalScanKey, true);
    return () => {
      window.removeEventListener("keydown", handleGlobalScanKey, true);
      if (scanTimerRef.current) window.clearTimeout(scanTimerRef.current);
    };
  }, [
    data.products,
    showToolsModal,
    showParkedModal,
    showReturnModal,
    showSalesLog,
    showZModal,
    activeZReport,
    receipt,
    editingSalePayment,
  ]);

  const canCorrectPayment =
    role === "developer" ||
    role === "owner" ||
    role === "manager" ||
    permissions.viewFinancials ||
    permissions.manageExpenses;

  const salesForDate = data.sales.filter((s) => {
    const d = new Date(s.at);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    return key === reportDate;
  });

  const zScopedSales = useMemo(() => {
    if (zScope === "shift") {
      return salesForDate.filter((s) => s.cashier === zCashier);
    }
    return salesForDate;
  }, [salesForDate, zScope, zCashier]);

  async function printDayBill() {
    if (!salesForDate.length) return notify("No sales found for that date");
    try {
      await printDailySummary(salesForDate, reportDate, loadHardwareSettings());
      notify("X-Report sent to printer");
    } catch (error) {
      notify(`${(error as Error).message}. Opening browser print.`);
      printBrowserDailySummary(salesForDate, reportDate);
    }
  }

  function downloadDayExcel() {
    if (!salesForDate.length) return notify("No sales found for that date");
    exportSalesToExcel(salesForDate, reportDate, permissions.viewFinancials);
    notify(`Exported ${salesForDate.length} sales to Excel (.csv)`);
  }

  const inStockProducts = useMemo(
    () => data.products.filter((p) => p.quantity > 0),
    [data.products],
  );

  const matches = query
    ? inStockProducts
        .filter((p) =>
          `${p.name} ${p.barcode}`.toLowerCase().includes(query.toLowerCase()),
        )
        .slice(0, 5)
    : [];

  function parkCurrentCart() {
    if (!cart.length) return notify("Cart is empty");
    const label =
      customerName.trim() ||
      `${registerId} #${parkedCarts.length + 1} (${cart.reduce((n, x) => n + x.quantity, 0)} items)`;
    updateParkedCarts((prev) => [
      {
        id: `HOLD-${Date.now().toString().slice(-4)}`,
        label,
        savedAt: new Date().toISOString(),
        emirate,
        discount,
        customerName,
        customerPhone,
        customerTrn,
        items: cart,
      },
      ...prev,
    ]);
    setCart([]);
    setDiscount(0);
    setCashReceived("");
    setSplitCash("");
    setCustomerName("");
    setCustomerPhone("");
    setCustomerAddress("");
    setCustomerTrn("");
    setShowB2B(false);
    setQuery("");
    scanBufferRef.current = "";
    notify(`Order parked on ${registerId} (${label})`);
    focusScanner();
  }

  function resumeParkedCart(held: ParkedCart) {
    setCart(held.items);
    setEmirate(held.emirate);
    setDiscount(held.discount);
    setCustomerName(held.customerName);
    setCustomerPhone(held.customerPhone);
    setCustomerTrn(held.customerTrn);
    setShowB2B(Boolean(held.customerName || held.customerTrn));
    updateParkedCarts((prev) => prev.filter((p) => p.id !== held.id));
    setShowParkedModal(false);
    scanBufferRef.current = "";
    notify(`Resumed ${held.label}`);
    focusScanner();
  }

  const subtotal = cart.reduce((n, x) => n + x.product.price * x.quantity, 0);
  const total = Math.round(subtotal * (1 - discount / 100) * 100) / 100;

  const cashTenderedNum = Number(cashReceived) || 0;
  const changeDue = Math.max(
    0,
    Math.round((cashTenderedNum - total) * 100) / 100,
  );
  const cashShortBy =
    cashReceived !== "" && cashTenderedNum < total
      ? Math.round((total - cashTenderedNum) * 100) / 100
      : 0;

  const splitCashNum = Math.min(total, Math.max(0, Number(splitCash) || 0));
  const splitCardNum = Math.max(
    0,
    Math.round((total - splitCashNum) * 100) / 100,
  );

  async function checkout() {
    if (!cart.length) return;
    const hw = loadHardwareSettings();
    const vatRate = hw.showVat && hw.vatRate > 0 ? hw.vatRate : 0;
    const vatAmount =
      vatRate > 0
        ? Math.round((total - total / (1 + vatRate / 100)) * 100) / 100
        : 0;

    if (method === "Cash" && cashReceived !== "" && cashTenderedNum < total) {
      return notify(
        `Cash received is short by AED ${(total - cashTenderedNum).toFixed(2)}`,
      );
    }

    if (method === "Credit" && !customerName.trim()) {
      setShowB2B(true);
      return notify("Enter customer name for a Credit sale");
    }

    if (total > 10000 && (!customerName.trim() || customerTrn.length !== 15)) {
      setShowB2B(true);
      return notify(
        "UAE FTA rule: Sales over AED 10,000 require Customer Name & 15-digit TRN",
      );
    }

    setPaying(true);
    try {
      const result = await request("/checkout", role, {
        method: "POST",
        body: JSON.stringify({
          items: cart.map((x) => ({
            productId: x.product.id,
            quantity: x.quantity,
          })),
          discount,
          method,
          emirate,
          registerId,
          branchName,
          vatAmount,
          paymentStatus: method === "Credit" ? "open" : "paid",
          customerName,
          customerPhone,
          customerAddress,
          customerTrn,
        }),
      });
      onData(result.state);
      if (method === "Cash" && cashTenderedNum > 0) {
        setLastTender({ tendered: cashTenderedNum, change: changeDue });
      } else {
        setLastTender(null);
      }
      setReceipt(result.receipt);
      setCart([]);
      setDiscount(0);
      setCashReceived("");
      setSplitCash("");
      setCustomerName("");
      setCustomerPhone("");
      setCustomerAddress("");
      setCustomerTrn("");
      setShowB2B(false);
      setQuery("");
      scanBufferRef.current = "";
      const opensDrawer =
        method === "Cash" || (method === "Split" && splitCashNum > 0);
      if (hw.receiptPrinter) {
        try {
          let printed = false;
          let drawerOpened = false;
          if (hw.autoPrintReceipt) {
            await printReceipt(result.receipt, hw, opensDrawer);
            printed = true;
            drawerOpened = opensDrawer && hw.autoOpenDrawer;
          } else if (opensDrawer && hw.autoOpenDrawer) {
            await openCashDrawer(hw);
            drawerOpened = true;
          }
          notify(
            printed && drawerOpened
              ? "Sale complete — receipt printed and drawer opened"
              : printed
                ? "Sale complete — receipt printed"
                : drawerOpened
                  ? "Sale complete — drawer opened"
                  : "Sale complete — receipt ready",
          );
        } catch {
          notify("Sale saved, but the local printer needs attention");
        }
      } else {
        notify("Sale complete — receipt ready");
      }
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setPaying(false);
    }
  }

  async function submitReturn(e: FormEvent) {
    e.preventDefault();
    if (!selectedReturnSale) return;
    const items = selectedReturnSale.items
      .map((item) => ({
        productId: item.productId,
        name: item.name,
        price: item.price,
        quantity: Math.min(
          item.quantity,
          Math.max(0, Number(returnQtys[item.productId] || 0)),
        ),
      }))
      .filter((i) => i.quantity > 0);

    if (!items.length) {
      return notify("Enter at least 1 quantity to return");
    }

    setSubmittingReturn(true);
    try {
      const res = await request("/returns", role, {
        method: "POST",
        body: JSON.stringify({
          originalSaleId: selectedReturnSale.id,
          items,
          reason: returnReason,
          registerId,
          branchName,
        }),
      });
      onData(res.state);
      setShowReturnModal(false);
      setSelectedReturnSale(null);
      setReturnQtys({});
      setReturnReason("");
      notify(`Credit Note ${res.creditNote.id} issued and stock restored`);
    } catch (err) {
      notify((err as Error).message);
    } finally {
      setSubmittingReturn(false);
    }
  }

  async function printCurrentReceipt() {
    if (!receipt) return;
    try {
      await printReceipt(receipt, loadHardwareSettings(), false);
      notify("Receipt sent to printer");
    } catch (error) {
      notify(`${(error as Error).message}. Opening browser receipt.`);
      printBrowserReceipt(receipt);
    }
  }

  async function manuallyOpenDrawer() {
    try {
      await openCashDrawer();
      request("/hardware-events", role, {
        method: "POST",
        body: JSON.stringify({
          reason: `Opened on ${branchName} · ${registerId}`,
        }),
      }).catch(() => undefined);
      notify("Cash drawer opened manually");
    } catch (error) {
      notify((error as Error).message || "Cash drawer did not respond");
    }
  }

  return (
    <div className="mx-auto grid max-w-[1400px] items-start gap-4 md:grid-cols-[minmax(0,1fr)_330px] lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[1fr_430px]">
      <section className="min-w-0">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowParkedModal(true)}
            className="glass-button"
          >
            Held orders ({parkedCarts.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setReturnSearch("");
              setSelectedReturnSale(null);
              setReturnQtys({});
              setShowReturnModal(true);
            }}
            className="glass-button"
          >
            Return / Credit note
          </button>
          <button
            type="button"
            onClick={() => {
              setZCashier(requestStaff.name);
              setShowSalesLog(true);
            }}
            className="glass-button"
          >
            <Icon name="printer" /> X/Z Reports
          </button>
          <button
            type="button"
            onClick={() => setShowToolsModal(true)}
            className="glass-button"
          >
            Tools
          </button>
        </div>

        <form onSubmit={scan} className="relative mb-4">
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[#1F7A6E]">
            <Icon name="scan" />
          </span>
          <input
            ref={scanInputRef}
            autoFocus
            className="scan-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Scan barcode or type an item name…"
          />
          <kbd className="absolute right-4 top-1/2 hidden -translate-y-1/2 rounded-md border border-[#d7dcd4] bg-[#f8fafc] px-2 py-1 text-[10px] text-[#788078] sm:block">
            ENTER
          </kbd>
          {matches.length > 0 && (
            <div className="absolute inset-x-0 top-full z-20 mt-2 overflow-hidden rounded-xl border border-[#e2e8f0] bg-white shadow-xl">
              {matches.map((p) => (
                <button
                  type="button"
                  key={p.id}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => add(p)}
                  className="flex w-full items-center gap-3 border-b border-[#edf0ea] p-3 text-left last:border-0 hover:bg-[#f4f8f7]"
                >
                  <div className="grid h-10 w-10 place-items-center rounded-lg bg-[#e6f4f1] text-[#1F7A6E]">
                    <Icon name="box" size={17} />
                  </div>
                  <div className="flex-1">
                    <div className="text-sm font-semibold">{p.name}</div>
                    <div className="text-xs text-[#818981]">
                      {p.size} {p.color} · {p.quantity} in stock
                    </div>
                  </div>
                  <strong>
                    <Money value={p.price} />
                  </strong>
                </button>
              ))}
            </div>
          )}
        </form>

        {/* Scrollable 6x6 compact product grid showing all in-stock items */}
        <div className="max-h-[612px] overflow-y-auto pr-1">
          {inStockProducts.length ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {inStockProducts.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => add(p)}
                  className="flex h-[94px] flex-col justify-between rounded-xl border border-[#e2e8f0] bg-white p-2.5 text-left transition hover:border-[#2A9D8F] hover:bg-[#f4f8f7] active:scale-[0.98]"
                >
                  <div className="min-w-0">
                    <div className="line-clamp-2 text-[11px] font-semibold leading-tight text-[#0f172a]">
                      {p.name}
                    </div>
                    <div className="mt-0.5 truncate text-[10px] text-[#64748b]">
                      {p.size || p.category}
                      {p.color ? ` · ${p.color}` : ""}
                    </div>
                  </div>
                  <div className="flex items-baseline justify-between gap-1 pt-1">
                    <span className="text-xs font-bold text-[#1F7A6E]">
                      <Money value={p.price} />
                    </span>
                    <span className="shrink-0 text-[10px] font-medium text-[#94a3b8]">
                      ×{p.quantity}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="card p-10 text-center text-sm text-[#64748b]">
              No products in stock.
            </div>
          )}
        </div>
      </section>

      <aside className="card flex min-h-[540px] flex-col overflow-hidden md:sticky md:top-[80px] xl:min-h-[680px]">
        <div className="flex items-center justify-between border-b border-[#e2e8f0] p-5">
          <div>
            <h3 className="section-title">{t("Current order")}</h3>
            <p className="mt-1 text-xs text-[#7c847e]">
              {cart.reduce((n, x) => n + x.quantity, 0)} items · {registerId} ·{" "}
              {emirate}
            </p>
          </div>
          <div className="flex items-center gap-3">
            {cart.length > 0 && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={parkCurrentCart}
                className="text-xs font-semibold text-[#1F7A6E] hover:underline"
              >
                Hold order
              </button>
            )}
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setCart([]);
                setDiscount(0);
                setCashReceived("");
                setSplitCash("");
                setQuery("");
                scanBufferRef.current = "";
                focusScanner();
              }}
              className="text-xs text-[#b45b43]"
            >
              Clear all
            </button>
          </div>
        </div>
        <div className="flex-1 space-y-1 overflow-y-auto p-3">
          {cart.length === 0 ? (
            <div className="grid h-full min-h-64 place-items-center text-center">
              <div>
                <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-[#e6f4f1] text-[#1F7A6E]">
                  <Icon name="scan" size={25} />
                </div>
                <p className="font-medium">{t("Ready to scan")}</p>
                <p className="mt-1 text-xs text-[#8a918b]">
                  Items will appear here
                </p>
              </div>
            </div>
          ) : (
            cart.map((x) => (
              <div
                key={x.product.id}
                className="flex items-center gap-3 rounded-xl p-3 hover:bg-[#f4f8f7]"
              >
                <div className="flex-1">
                  <div className="text-sm font-semibold">{x.product.name}</div>
                  <div className="text-xs text-[#818981]">
                    {x.product.size} {x.product.color}
                  </div>
                </div>
                <div className="flex items-center rounded-lg border border-[#e2e8f0]">
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() =>
                      setCart((c) =>
                        c.map((i) =>
                          i.product.id === x.product.id
                            ? { ...i, quantity: Math.max(1, i.quantity - 1) }
                            : i,
                        ),
                      )
                    }
                    className="px-2 py-1"
                  >
                    −
                  </button>
                  <span className="min-w-6 text-center text-xs">
                    {x.quantity}
                  </span>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() =>
                      setCart((c) =>
                        c.map((i) =>
                          i.product.id === x.product.id
                            ? {
                                ...i,
                                quantity: Math.min(
                                  i.product.quantity,
                                  i.quantity + 1,
                                ),
                              }
                            : i,
                        ),
                      )
                    }
                    className="px-2 py-1"
                  >
                    +
                  </button>
                </div>
                <div className="w-16 text-right text-sm font-semibold">
                  <Money value={x.product.price * x.quantity} />
                </div>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() =>
                    setCart((c) =>
                      c.filter((i) => i.product.id !== x.product.id),
                    )
                  }
                  className="text-[#a2a8a2] hover:text-[#b45b43]"
                >
                  <Icon name="trash" size={16} />
                </button>
              </div>
            ))
          )}
        </div>
        <div className="border-t border-[#e2e8f0] bg-[#fafbf8] p-5">
          <div className="mb-4 flex items-center justify-between">
            <span className="text-sm text-[#667068]">Discount</span>
            <div className="flex gap-1">
              {[0, 5, 10, 15].map((n) => (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  disabled={!permissions.highDiscount && n > 10}
                  onClick={() => setDiscount(n)}
                  key={n}
                  className={`discount-chip ${discount === n ? "active" : ""}`}
                >
                  {n}%
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-2 border-y border-[#e2e8f0] py-4 text-sm">
            <Summary label="Subtotal" value={<Money value={subtotal} />} />
            {discount > 0 && (
              <Summary
                label={`Discount (${discount}%)`}
                value={<Money value={-(subtotal - total)} />}
              />
            )}
          </div>
          <div className="my-4 flex items-end justify-between">
            <span className="font-medium">Total</span>
            <span className="font-display text-3xl">
              <Money value={total} />
            </span>
          </div>

          <div className="mb-3 grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={() => setMethod("Cash")}
              className={`payment-button px-2! text-xs! ${method === "Cash" ? "active" : ""}`}
            >
              <Icon name="cash" size={15} /> Cash
            </button>
            <button
              type="button"
              onClick={() => setMethod("Card")}
              className={`payment-button px-2! text-xs! ${method === "Card" ? "active" : ""}`}
            >
              <Icon name="card" size={15} /> Card
            </button>
            <button
              type="button"
              onClick={() => {
                setMethod("Credit");
                setShowB2B(true);
              }}
              className={`payment-button px-2! text-xs! ${method === "Credit" ? "active" : ""}`}
            >
              Credit
            </button>
            <button
              type="button"
              onClick={() => setMethod("Split")}
              className={`payment-button px-2! text-xs! ${method === "Split" ? "active" : ""}`}
            >
              Split
            </button>
          </div>

          {method === "Cash" && total > 0 && (
            <div className="mb-3 rounded-xl border border-[#e2e8f0] bg-white p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <label className="field-label flex-1">
                  Cash received (AED)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={cashReceived}
                    onChange={(e) => setCashReceived(e.target.value)}
                    placeholder={total.toFixed(2)}
                  />
                </label>
                <div className="rounded-xl bg-[#e6f4f1] px-3 py-2 text-right">
                  <div className="text-[10px] font-bold uppercase text-[#1F7A6E]">
                    Change to return
                  </div>
                  <div className="mt-0.5 font-display text-lg font-bold text-[#0F292E]">
                    AED {changeDue.toFixed(2)}
                  </div>
                </div>
              </div>

              <div className="mt-2 flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => setCashReceived(total.toFixed(2))}
                  className="rounded-md border border-[#cbd5e1] bg-[#f8fafc] px-2 py-1 text-[11px] font-semibold text-[#334155] hover:border-[#2A9D8F]"
                >
                  Exact
                </button>
                {[50, 100, 200, 500, 1000].map((bill) => (
                  <button
                    key={bill}
                    type="button"
                    onClick={() => setCashReceived(String(bill))}
                    className="rounded-md border border-[#cbd5e1] bg-[#f8fafc] px-2 py-1 text-[11px] font-semibold text-[#334155] hover:border-[#2A9D8F]"
                  >
                    {bill}
                  </button>
                ))}
              </div>

              {cashShortBy > 0 && (
                <p className="mt-2 font-semibold text-[#dc2626]">
                  Short by AED {cashShortBy.toFixed(2)}
                </p>
              )}
            </div>
          )}

          {method === "Split" && (
            <div className="mb-3 grid grid-cols-2 gap-2 rounded-xl border border-[#e2e8f0] bg-white p-3 text-xs">
              <label className="field-label">
                Cash part (AED)
                <input
                  type="number"
                  min="0"
                  max={total}
                  step="0.01"
                  value={splitCash}
                  onChange={(e) => setSplitCash(e.target.value)}
                  placeholder="0.00"
                />
              </label>
              <div className="rounded-lg bg-[#f8fafc] p-2.5">
                <div className="text-[10px] font-bold uppercase text-[#64748b]">
                  Card balance
                </div>
                <div className="mt-1 text-sm font-bold text-[#0f172a]">
                  AED {splitCardNum.toFixed(2)}
                </div>
              </div>
            </div>
          )}

          <div className="mb-3">
            <button
              type="button"
              onClick={() => setShowB2B((v) => !v)}
              className="text-xs font-semibold text-[#1F7A6E] hover:underline"
            >
              {showB2B ? "− Hide" : "+ Add"} Customer / Credit / B2B TRN
            </button>
            {showB2B && (
              <div className="mt-2 space-y-2 rounded-xl border border-[#e2e8f0] bg-white p-3">
                <input
                  className="w-full rounded-lg border border-[#dce1d9] px-2.5 py-1.5 text-xs"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder={
                    method === "Credit"
                      ? "Customer Name (required for Credit)"
                      : "Customer / Company Name"
                  }
                />
                <input
                  className="w-full rounded-lg border border-[#dce1d9] px-2.5 py-1.5 text-xs"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="Customer Phone (optional)"
                />
                <input
                  className="w-full rounded-lg border border-[#dce1d9] px-2.5 py-1.5 text-xs"
                  value={customerAddress}
                  onChange={(e) => setCustomerAddress(e.target.value)}
                  placeholder="Customer Address (optional)"
                />
                <input
                  className="w-full rounded-lg border border-[#dce1d9] px-2.5 py-1.5 font-mono text-xs"
                  maxLength={15}
                  value={customerTrn}
                  onChange={(e) =>
                    setCustomerTrn(e.target.value.replace(/\D/g, ""))
                  }
                  placeholder="Customer 15-digit TRN (for B2B)"
                />
              </div>
            )}
          </div>
          <button
            disabled={!cart.length || paying}
            onClick={checkout}
            className="primary-button glass-button-accent w-full justify-center"
          >
            {paying ? (
              "Processing…"
            ) : method === "Credit" ? (
              <>
                Record Credit <Money value={total} /> <Icon name="arrow" />
              </>
            ) : (
              <>
                Charge <Money value={total} /> <Icon name="arrow" />
              </>
            )}
          </button>
        </div>
      </aside>

      {showToolsModal && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-[#0f172a]/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-start justify-between">
              <div>
                <p className="eyebrow">Counter settings</p>
                <h3 className="font-display text-2xl">POS Tools</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowToolsModal(false)}
                className="icon-button text-lg"
                aria-label="Close"
              >
                ×
              </button>
            </div>

            <div className="space-y-4">
              <label className="field-label">
                Register
                <select
                  value={registerId}
                  onChange={(e) => onRegisterChange(e.target.value)}
                >
                  {REGISTER_OPTIONS.map((reg) => (
                    <option key={reg} value={reg}>
                      {reg}
                    </option>
                  ))}
                  {!REGISTER_OPTIONS.includes(registerId) && (
                    <option value={registerId}>{registerId}</option>
                  )}
                </select>
              </label>

              <label className="field-label">
                Shop / Branch name
                <input
                  value={branchName}
                  onChange={(e) => onBranchChange(e.target.value)}
                  placeholder="Shop / Branch"
                />
              </label>

              <label className="field-label">
                UAE Emirate (VAT)
                <select
                  value={emirate}
                  onChange={(e) => setEmirate(e.target.value)}
                >
                  {UAE_EMIRATES.map((em) => (
                    <option key={em} value={em}>
                      {em} (VAT)
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <button
              type="button"
              onClick={() => setShowToolsModal(false)}
              className="primary-button glass-button-accent mt-6 w-full justify-center"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {showParkedModal && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-[#0f172a]/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-start justify-between">
              <div>
                <p className="eyebrow">{registerId} queue</p>
                <h3 className="font-display text-2xl">Held orders</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowParkedModal(false)}
                className="icon-button text-lg"
              >
                ×
              </button>
            </div>
            {parkedCarts.length ? (
              <div className="divide-y divide-[#f1f5f9]">
                {parkedCarts.map((held) => (
                  <div
                    key={held.id}
                    className="flex items-center justify-between py-3"
                  >
                    <div>
                      <div className="text-sm font-semibold">{held.label}</div>
                      <div className="text-xs text-[#64748b]">
                        {dateTime(held.savedAt)} ·{" "}
                        <Money
                          value={held.items.reduce(
                            (n, x) => n + x.product.price * x.quantity,
                            0,
                          )}
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => resumeParkedCart(held)}
                      className="primary-button glass-button-accent py-1.5! text-xs!"
                    >
                      Resume
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="py-8 text-center text-xs text-[#94a3b8]">
                No orders currently on hold for {registerId}.
              </p>
            )}
          </div>
        </div>
      )}

      {showReturnModal && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-[#0f172a]/60 p-4 backdrop-blur-sm">
          <div className="my-6 w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-start justify-between">
              <div>
                <p className="eyebrow">UAE FTA Credit Note</p>
                <h3 className="font-display text-2xl">Sales return</h3>
                <p className="mt-1 text-xs text-[#64748b]">
                  Select a receipt to restock returned items and reverse VAT.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowReturnModal(false)}
                className="icon-button text-lg"
              >
                ×
              </button>
            </div>

            {!selectedReturnSale ? (
              <div>
                <input
                  autoFocus
                  className="search-input mb-3"
                  value={returnSearch}
                  onChange={(e) => setReturnSearch(e.target.value)}
                  placeholder="Search receipt # or customer name…"
                />
                <div className="max-h-72 divide-y divide-[#f1f5f9] overflow-y-auto rounded-xl border border-[#e2e8f0]">
                  {data.sales
                    .filter(
                      (s) =>
                        s.total > 0 &&
                        `${s.id} ${s.customerName || ""} ${s.cashier}`
                          .toLowerCase()
                          .includes(returnSearch.toLowerCase()),
                    )
                    .slice(0, 12)
                    .map((s) => (
                      <button
                        type="button"
                        key={s.id}
                        onClick={() => {
                          setSelectedReturnSale(s);
                          const init: Record<string, number> = {};
                          s.items.forEach((i) => {
                            init[i.productId] = 0;
                          });
                          setReturnQtys(init);
                        }}
                        className="flex w-full items-center justify-between p-3 text-left text-xs hover:bg-[#f4f8f7]"
                      >
                        <div>
                          <span className="font-bold text-[#0f172a]">
                            {s.id}
                          </span>{" "}
                          · {dateTime(s.at)}
                          {s.customerName && ` · ${s.customerName}`}
                        </div>
                        <span className="font-semibold">
                          <Money value={s.total} />
                        </span>
                      </button>
                    ))}
                </div>
              </div>
            ) : (
              <form onSubmit={submitReturn}>
                <div className="mb-3 flex items-center justify-between rounded-xl bg-[#f8fafc] p-3 text-xs">
                  <span>
                    Receipt <strong>{selectedReturnSale.id}</strong> · Paid via{" "}
                    {selectedReturnSale.method}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedReturnSale(null)}
                    className="font-semibold text-[#1F7A6E]"
                  >
                    Change receipt
                  </button>
                </div>

                <div className="divide-y divide-[#f1f5f9] rounded-xl border border-[#e2e8f0]">
                  {selectedReturnSale.items.map((item) => (
                    <div
                      key={item.productId}
                      className="flex items-center justify-between p-3 text-xs"
                    >
                      <div>
                        <div className="font-semibold">{item.name}</div>
                        <div className="text-[#64748b]">
                          Sold: {item.quantity} × <Money value={item.price} />
                        </div>
                      </div>
                      <label className="flex items-center gap-2">
                        <span>Return qty:</span>
                        <input
                          type="number"
                          min="0"
                          max={item.quantity}
                          value={returnQtys[item.productId] ?? 0}
                          onChange={(e) =>
                            setReturnQtys({
                              ...returnQtys,
                              [item.productId]: Number(e.target.value),
                            })
                          }
                          className="w-16 rounded-lg border border-[#cbd5e1] px-2 py-1 text-right"
                        />
                      </label>
                    </div>
                  ))}
                </div>

                <label className="field-label mt-3">
                  Return reason
                  <input
                    required
                    value={returnReason}
                    onChange={(e) => setReturnReason(e.target.value)}
                    placeholder="e.g. Wrong size / Exchange / Defective"
                  />
                </label>

                <div className="mt-5 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowReturnModal(false)}
                    className="glass-button flex-1 justify-center"
                  >
                    Cancel
                  </button>
                  <button
                    disabled={submittingReturn}
                    className="primary-button glass-button-accent flex-1 justify-center"
                  >
                    {submittingReturn ? "Issuing…" : "Issue Credit Note"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {showSalesLog && (
        <div className="fixed inset-0 z-40 grid place-items-center overflow-y-auto bg-[#0f172a]/60 p-4 backdrop-blur-sm">
          <div className="my-6 w-full max-w-2xl overflow-hidden rounded-3xl bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-[#e2e8f0] p-5 md:p-6">
              <div>
                <p className="eyebrow">
                  {branchName} · {registerId}
                </p>
                <h3 className="font-display text-2xl">
                  Daily sales, X-Report & Z-Report
                </h3>
                <p className="mt-1 text-xs text-[#64748b]">
                  Print a shift Z-Report when a cashier finishes, or run a full
                  Day Close at the end of the day. Sales stay open.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSalesLog(false)}
                className="icon-button text-lg"
                aria-label="Close"
              >
                ×
              </button>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#e2e8f0] bg-[#f8fafc] p-4 md:px-6">
              <label className="field-label w-44">
                Select date
                <input
                  type="date"
                  value={reportDate}
                  onChange={(e) => {
                    if (e.target.value) setReportDate(e.target.value);
                  }}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={printDayBill}
                  className="glass-button"
                >
                  <Icon name="printer" /> X-Report
                </button>
                <button
                  type="button"
                  onClick={downloadDayExcel}
                  className="glass-button"
                >
                  <Icon name="box" /> Excel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZScope("shift");
                    setZCashier(requestStaff.name);
                    const shiftSales = salesForDate.filter(
                      (s) => s.cashier === requestStaff.name,
                    );
                    const cashSales = shiftSales
                      .filter((s) => s.method === "Cash")
                      .reduce((sum, s) => sum + s.total, 0);
                    const expected =
                      (Number(openingFloat) || 0) +
                      cashSales -
                      (Number(cashPaidOut) || 0);
                    setCountedCash(expected.toFixed(2));
                    setShowZModal(true);
                  }}
                  className="primary-button glass-button-accent"
                >
                  Shift Z / Day Close
                </button>
              </div>
            </div>

            <div className="max-h-[420px] overflow-y-auto">
              {salesForDate.length ? (
                <div className="divide-y divide-[#f1f5f9]">
                  {salesForDate.map((s) => (
                    <div
                      key={s.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-4 hover:bg-[#f4f8f7] md:px-6"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[#0f172a]">
                            {s.id}
                          </span>
                          <span
                            className={`badge ${
                              s.method === "Credit" ? "danger" : ""
                            }`}
                          >
                            {s.method}
                            {s.paymentStatus === "open" ? " (Unpaid)" : ""}
                          </span>
                          <span className="text-[11px] text-[#64748b]">
                            {s.branchName || branchName} ·{" "}
                            {s.registerId || "Register 01"}
                          </span>
                        </div>
                        <div className="mt-1 text-xs text-[#64748b]">
                          {dateTime(s.at)} · {s.cashier} ·{" "}
                          {s.items.reduce(
                            (n, i) => n + Math.abs(i.quantity),
                            0,
                          )}{" "}
                          items
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[#0f172a]">
                          <Money value={s.total} />
                        </span>
                        {canCorrectPayment && s.total > 0 && (
                          <button
                            type="button"
                            onClick={() => setEditingSalePayment(s)}
                            className="rounded-lg border border-[#e2e8f0] px-2.5 py-1.5 text-[11px] font-semibold text-[#475569] hover:border-[#2A9D8F] hover:text-[#1F7A6E]"
                          >
                            Edit pay
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setLastTender(null);
                            setReceipt(s);
                          }}
                          className="glass-button py-1.5! text-xs!"
                        >
                          <Icon name="printer" size={15} /> View
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-12 text-center text-sm text-[#64748b]">
                  No sales recorded on {reportDate}.
                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-[#e2e8f0] bg-[#f8fafc] px-6 py-3.5 text-xs">
              <span className="text-[#64748b]">
                {salesForDate.length} receipt
                {salesForDate.length === 1 ? "" : "s"} on {reportDate}
              </span>
              <span className="font-bold text-[#0f172a]">
                Day total:{" "}
                <Money
                  value={salesForDate.reduce((sum, s) => sum + s.total, 0)}
                />
              </span>
            </div>
          </div>
        </div>
      )}

      {editingSalePayment && (
        <EditSalePaymentModal
          sale={editingSalePayment}
          role={role}
          onClose={() => setEditingSalePayment(null)}
          onData={onData}
          notify={notify}
        />
      )}

      {showZModal &&
        (() => {
          const hw = loadHardwareSettings();
          const vatRate = hw.showVat && hw.vatRate > 0 ? hw.vatRate : 0;
          const grossSales = zScopedSales.reduce(
            (sum, s) => sum + s.subtotal,
            0,
          );
          const totalSales = zScopedSales.reduce((sum, s) => sum + s.total, 0);
          const discounts = Math.max(0, grossSales - totalSales);
          const vatCollected =
            vatRate > 0
              ? Math.round(
                  (totalSales - totalSales / (1 + vatRate / 100)) * 100,
                ) / 100
              : 0;
          const netTaxable =
            Math.round((totalSales - vatCollected) * 100) / 100;
          const cashSales = zScopedSales
            .filter((s) => s.method === "Cash")
            .reduce((sum, s) => sum + s.total, 0);
          const cardSales = zScopedSales
            .filter((s) => s.method === "Card")
            .reduce((sum, s) => sum + s.total, 0);
          const creditSales = zScopedSales
            .filter((s) => s.method === "Credit")
            .reduce((sum, s) => sum + s.total, 0);
          const expectedCash =
            (Number(openingFloat) || 0) +
            cashSales -
            (Number(cashPaidOut) || 0);
          const variance = (Number(countedCash) || 0) - expectedCash;
          const orderedReceipts = [...zScopedSales].sort((a, b) =>
            a.at.localeCompare(b.at),
          );
          const cashierOptions = Array.from(
            new Set([
              requestStaff.name,
              ...salesForDate.map((s) => s.cashier),
              ...data.staff.map((st) => st.name),
            ]),
          );

          async function submitZReport(e: FormEvent) {
            e.preventDefault();
            setClosingDay(true);
            try {
              const res = await request("/z-reports", role, {
                method: "POST",
                body: JSON.stringify({
                  reportDate,
                  reportScope: zScope,
                  cashierName: zScope === "shift" ? zCashier : "All Cashiers",
                  registerId,
                  branchName,
                  firstReceipt: orderedReceipts[0]?.id || null,
                  lastReceipt:
                    orderedReceipts[orderedReceipts.length - 1]?.id || null,
                  receiptCount: zScopedSales.length,
                  grossSales,
                  discounts,
                  netTaxable,
                  vatCollected,
                  totalSales,
                  cashSales,
                  cardSales,
                  openingFloat: Number(openingFloat) || 0,
                  cashPaidOut: Number(cashPaidOut) || 0,
                  countedCash: Number(countedCash) || 0,
                  notes:
                    zNotes ||
                    (zScope === "shift"
                      ? `Shift Z-Report · ${zCashier} (${branchName} · ${registerId})`
                      : `Full Day Close (${branchName} · ${registerId})`),
                }),
              });
              onData(res.state);
              setShowZModal(false);
              setZNotes("");
              setActiveZReport(res.report);
              notify(
                zScope === "shift"
                  ? `${res.report.zNumber} shift report saved for ${zCashier}`
                  : `${res.report.zNumber} day close saved`,
              );
              try {
                await printZReport(res.report, hw);
              } catch {
                // Local printer optional
              }
            } catch (err) {
              notify((err as Error).message);
            } finally {
              setClosingDay(false);
            }
          }

          return (
            <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-[#0f172a]/70 p-4 backdrop-blur-sm">
              <form
                onSubmit={submitZReport}
                className="my-6 w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl"
              >
                <div className="mb-4 flex items-start justify-between">
                  <div>
                    <p className="eyebrow">
                      {branchName} · {registerId}
                    </p>
                    <h3 className="font-display text-2xl">
                      {zScope === "shift" ? "Shift Z-Report" : "Day Close"} ·{" "}
                      {reportDate}
                    </h3>
                    <p className="mt-1 text-xs text-[#64748b]">
                      {zScope === "shift"
                        ? "Prints one cashier's shift totals so they can sign off while other cashiers keep selling."
                        : "Summarizes the full day across all cashiers. Sales remain open."}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowZModal(false)}
                    className="icon-button text-lg"
                  >
                    ×
                  </button>
                </div>

                <div className="mb-3 grid grid-cols-2 rounded-xl bg-[#f1f5f9] p-1 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setZScope("shift")}
                    className={`rounded-lg py-2 ${
                      zScope === "shift"
                        ? "bg-white text-[#0f172a] shadow-xs"
                        : "text-[#64748b]"
                    }`}
                  >
                    Shift Z-Report
                  </button>
                  <button
                    type="button"
                    onClick={() => setZScope("day")}
                    className={`rounded-lg py-2 ${
                      zScope === "day"
                        ? "bg-white text-[#0f172a] shadow-xs"
                        : "text-[#64748b]"
                    }`}
                  >
                    Day Close (All)
                  </button>
                </div>

                {zScope === "shift" && (
                  <label className="field-label mb-3">
                    Cashier shift
                    <select
                      value={zCashier}
                      onChange={(e) => setZCashier(e.target.value)}
                    >
                      {cashierOptions.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <div className="mb-4 space-y-1.5 rounded-2xl bg-[#f8fafc] p-4 text-xs">
                  <Summary label="Receipts" value={`${zScopedSales.length}`} />
                  <Summary
                    label="Cash sales"
                    value={<Money value={cashSales} />}
                  />
                  <Summary
                    label="Card sales"
                    value={<Money value={cardSales} />}
                  />
                  {creditSales > 0 && (
                    <Summary
                      label="Credit sales (unpaid)"
                      value={<Money value={creditSales} />}
                    />
                  )}
                  <Summary
                    label="Output VAT"
                    value={<Money value={vatCollected} />}
                  />
                  <Summary
                    label="Total sales"
                    value={<Money value={totalSales} />}
                    strong
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="field-label">
                    Opening float
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={openingFloat}
                      onChange={(e) => setOpeningFloat(e.target.value)}
                    />
                  </label>
                  <label className="field-label">
                    Cash paid out
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={cashPaidOut}
                      onChange={(e) => setCashPaidOut(e.target.value)}
                    />
                  </label>
                  <label className="field-label col-span-2">
                    Actual counted cash in drawer
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      value={countedCash}
                      onChange={(e) => setCountedCash(e.target.value)}
                    />
                  </label>
                  <label className="field-label col-span-2">
                    Closeout notes (optional)
                    <input
                      value={zNotes}
                      onChange={(e) => setZNotes(e.target.value)}
                      placeholder="e.g. Shift handover / deposited to safe"
                    />
                  </label>
                </div>

                <div className="mt-4 flex items-center justify-between rounded-xl bg-[#e6f4f1] px-3.5 py-2.5 text-xs">
                  <span className="text-[#475569]">
                    Expected: <strong>{moneyText(expectedCash)}</strong>
                  </span>
                  <span
                    className={`font-bold ${
                      variance === 0
                        ? "text-[#1F7A6E]"
                        : variance > 0
                          ? "text-[#1d4ed8]"
                          : "text-[#dc2626]"
                    }`}
                  >
                    {variance === 0
                      ? "Balanced (0.00)"
                      : variance > 0
                        ? `Over: +${moneyText(variance)}`
                        : `Short: −${moneyText(Math.abs(variance))}`}
                  </span>
                </div>

                <div className="mt-5 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowZModal(false)}
                    className="glass-button flex-1 justify-center"
                  >
                    Cancel
                  </button>
                  <button
                    disabled={closingDay}
                    className="primary-button glass-button-accent flex-1 justify-center"
                  >
                    {closingDay
                      ? "Saving…"
                      : zScope === "shift"
                        ? "Print Shift Z"
                        : "Close day & print Z"}
                  </button>
                </div>
              </form>
            </div>
          );
        })()}

      {activeZReport && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-[#0f172a]/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-start justify-between">
              <div>
                <p className="eyebrow">
                  {activeZReport.branchName || branchName} ·{" "}
                  {activeZReport.registerId}
                </p>
                <h3 className="font-display text-2xl">
                  {activeZReport.zNumber} · {activeZReport.reportDate}
                </h3>
                <p className="text-xs text-[#64748b]">
                  Closed by {activeZReport.closedBy}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveZReport(null)}
                className="icon-button text-lg"
              >
                ×
              </button>
            </div>

            <div className="space-y-2 rounded-2xl bg-[#f8fafc] p-4 text-xs">
              <Summary
                label="Receipts"
                value={`${activeZReport.receiptCount}`}
              />
              <Summary
                label="Net taxable (Ex-VAT)"
                value={<Money value={activeZReport.netTaxable} />}
              />
              <Summary
                label="Output VAT"
                value={<Money value={activeZReport.vatCollected} />}
              />
              <Summary
                label="Total sales"
                value={<Money value={activeZReport.totalSales} />}
                strong
              />
              <div className="border-t border-[#e2e8f0] pt-2" />
              <Summary
                label="Cash sales"
                value={<Money value={activeZReport.cashSales} />}
              />
              <Summary
                label="Card sales"
                value={<Money value={activeZReport.cardSales} />}
              />
              <Summary
                label="Expected cash"
                value={<Money value={activeZReport.expectedCash} />}
              />
              <Summary
                label="Counted cash"
                value={<Money value={activeZReport.countedCash} />}
              />
              <Summary
                label="Cash variance"
                value={<Money value={activeZReport.cashVariance} />}
                strong
              />
            </div>

            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => printBrowserZReport(activeZReport)}
                className="glass-button flex-1 justify-center"
              >
                <Icon name="printer" /> Print / PDF
              </button>
              <button
                type="button"
                onClick={() => setActiveZReport(null)}
                className="primary-button glass-button-accent flex-1 justify-center"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {receipt &&
        (() => {
          const hw = loadHardwareSettings();
          const discountAmount = Math.max(0, receipt.subtotal - receipt.total);
          const vatIncluded =
            hw.showVat && hw.vatRate > 0
              ? receipt.vatAmount && receipt.vatAmount > 0
                ? receipt.vatAmount
                : receipt.total - receipt.total / (1 + hw.vatRate / 100)
              : 0;
          const totalUnits = receipt.items.reduce(
            (sum, i) => sum + Math.abs(i.quantity),
            0,
          );
          const formattedDate = new Intl.DateTimeFormat("en-GB", {
            day: "2-digit",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          }).format(new Date(receipt.at));

          return (
            <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-[#0F292E]/60 p-4 backdrop-blur-sm">
              <div className="w-full max-w-[360px] rounded-2xl bg-white p-5 shadow-2xl">
                <div className="rounded-xl border border-[#e2e8f0] bg-[#fcfcfc] p-4 font-mono text-[12px] leading-relaxed text-[#0f172a]">
                  <div className="text-center">
                    <div className="text-base font-bold tracking-wider">
                      {hw.shopName || "Mewi Trading LLC"}
                    </div>
                    {receipt.branchName && (
                      <div className="text-[11px] text-[#475569]">
                        {receipt.branchName} ·{" "}
                        {receipt.registerId || "Register 01"}
                      </div>
                    )}
                    {hw.shopAddress && (
                      <div className="text-[11px] text-[#475569]">
                        {hw.shopAddress}
                      </div>
                    )}
                    {hw.shopPhone && (
                      <div className="text-[11px] text-[#475569]">
                        Tel: {hw.shopPhone}
                      </div>
                    )}
                    {hw.trn && (
                      <div className="text-[11px] text-[#475569]">
                        TRN: {hw.trn}
                      </div>
                    )}
                    <div className="mt-1 text-[11px] font-bold tracking-widest">
                      {receipt.total < 0
                        ? "TAX CREDIT NOTE"
                        : hw.showVat
                          ? receipt.customerTrn
                            ? "FULL TAX INVOICE"
                            : "TAX INVOICE"
                          : "SALES RECEIPT"}
                    </div>
                  </div>

                  <div className="my-2.5 border-t-2 border-[#0f172a]" />

                  <div className="space-y-0.5 text-[11px]">
                    <div className="flex justify-between">
                      <span>Invoice #:</span>
                      <span className="font-semibold">{receipt.id}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Date:</span>
                      <span>{formattedDate}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Cashier:</span>
                      <span>{receipt.cashier}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Payment:</span>
                      <span>
                        {receipt.method}
                        {receipt.paymentStatus === "open" ? " (UNPAID)" : ""}
                      </span>
                    </div>
                    {receipt.emirate && (
                      <div className="flex justify-between">
                        <span>Emirate:</span>
                        <span>{receipt.emirate}</span>
                      </div>
                    )}
                  </div>

                  {(receipt.customerName || receipt.customerTrn) && (
                    <>
                      <div className="my-2 border-t border-dashed border-[#94a3b8]" />
                      <div className="space-y-0.5 text-[11px]">
                        <div className="font-bold">BILL TO:</div>
                        {receipt.customerName && (
                          <div>{receipt.customerName}</div>
                        )}
                        {receipt.customerAddress && (
                          <div className="text-[#475569]">
                            {receipt.customerAddress}
                          </div>
                        )}
                        {receipt.customerTrn && (
                          <div className="font-semibold">
                            Customer TRN: {receipt.customerTrn}
                          </div>
                        )}
                      </div>
                    </>
                  )}

                  <div className="my-2.5 border-t border-dashed border-[#94a3b8]" />

                  <div className="space-y-2">
                    {receipt.items.map((i) => (
                      <div key={i.productId}>
                        <div className="font-bold">{i.name}</div>
                        <div className="flex justify-between text-[11px] text-[#475569]">
                          <span>
                            {i.quantity} × {i.price.toFixed(2)}
                          </span>
                          <span className="font-medium text-[#0f172a]">
                            AED {(i.quantity * i.price).toFixed(2)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="my-2.5 border-t border-dashed border-[#94a3b8]" />

                  <div className="space-y-1 text-[11px]">
                    <div className="flex justify-between">
                      <span>Items:</span>
                      <span>{totalUnits}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Subtotal:</span>
                      <span>AED {receipt.subtotal.toFixed(2)}</span>
                    </div>
                    {discountAmount > 0 && (
                      <div className="flex justify-between">
                        <span>Discount ({receipt.discount}%):</span>
                        <span>-AED {discountAmount.toFixed(2)}</span>
                      </div>
                    )}
                    {hw.showVat && (
                      <>
                        <div className="flex justify-between">
                          <span>Taxable Amount (Ex-VAT):</span>
                          <span>
                            AED {(receipt.total - vatIncluded).toFixed(2)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>VAT ({hw.vatRate}% incl.):</span>
                          <span>AED {vatIncluded.toFixed(2)}</span>
                        </div>
                      </>
                    )}
                  </div>

                  <div className="my-2.5 border-t-2 border-[#0f172a]" />

                  <div className="flex justify-between text-base font-bold">
                    <span>TOTAL:</span>
                    <span>AED {receipt.total.toFixed(2)}</span>
                  </div>

                  {receipt.method === "Cash" &&
                    lastTender &&
                    lastTender.tendered > 0 && (
                      <div className="mt-2 space-y-0.5 text-[11px] text-[#475569]">
                        <div className="flex justify-between">
                          <span>Cash Tendered:</span>
                          <span>AED {lastTender.tendered.toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between font-bold text-[#0f172a]">
                          <span>Change Returned:</span>
                          <span>AED {lastTender.change.toFixed(2)}</span>
                        </div>
                      </div>
                    )}

                  <div className="my-2.5 border-t-2 border-[#0f172a]" />

                  <div className="mt-2 whitespace-pre-line text-center text-[11px] text-[#475569]">
                    <div className="font-bold text-[#0f172a]">
                      Thank you for shopping with Mewi Trading!
                    </div>
                    {hw.receiptFooter && (
                      <div className="mt-0.5">{hw.receiptFooter}</div>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    onClick={printCurrentReceipt}
                    className="glass-button flex-1 justify-center"
                  >
                    <Icon name="printer" /> Print
                  </button>
                  {receipt.method === "Cash" &&
                    permissions.screens.includes("hardware") && (
                      <button
                        onClick={manuallyOpenDrawer}
                        className="glass-button flex-1 justify-center"
                      >
                        <Icon name="cash" /> Open drawer
                      </button>
                    )}
                  <button
                    onClick={() => setReceipt(null)}
                    className="primary-button glass-button-accent flex-1 justify-center"
                  >
                    Done
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
    </div>
  );
}
function EditSalePaymentModal({
  sale,
  role,
  onClose,
  onData,
  notify,
}: {
  sale: Sale;
  role: Role;
  onClose: () => void;
  onData: (d: State) => void;
  notify: (msg: string) => void;
}) {
  const [nextMethod, setNextMethod] = useState<"Cash" | "Card" | "Credit">(
    (sale.method as "Cash" | "Card" | "Credit") || "Cash",
  );
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  async function saveChange(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const result = await request(`/sales/${sale.id}/payment`, role, {
        method: "PUT",
        body: JSON.stringify({
          method: nextMethod,
          paymentStatus: nextMethod === "Credit" ? "open" : "paid",
          reason: reason.trim() || "Payment method corrected",
        }),
      });
      onData(result.state);
      notify(`Updated ${sale.id} to ${nextMethod}`);
      onClose();
    } catch (err) {
      notify((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-[#0f172a]/60 p-4 backdrop-blur-sm">
      <form
        onSubmit={saveChange}
        className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl"
      >
        <p className="eyebrow">Manager / Owner correction</p>
        <h3 className="font-display text-2xl">Change payment type</h3>
        <p className="mt-1 text-xs text-[#64748b]">
          Receipt <strong>{sale.id}</strong> · Total{" "}
          <strong>{moneyText(sale.total)}</strong>
        </p>

        <div className="mt-4 space-y-3">
          <label className="field-label">
            Payment method
            <select
              value={nextMethod}
              onChange={(e) =>
                setNextMethod(e.target.value as "Cash" | "Card" | "Credit")
              }
            >
              <option value="Cash">Cash</option>
              <option value="Card">Card</option>
              <option value="Credit">Credit (Unpaid customer balance)</option>
            </select>
          </label>
          <label className="field-label">
            Reason / note (optional)
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Cashier tapped Card instead of Cash"
            />
          </label>
        </div>

        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="glass-button flex-1 justify-center"
          >
            Cancel
          </button>
          <button
            disabled={saving}
            className="primary-button glass-button-accent flex-1 justify-center"
          >
            {saving ? "Saving…" : "Save payment"}
          </button>
        </div>
      </form>
    </div>
  );
}

function ActivityHistory({
  data,
  role,
  permissions,
  onData,
  notify,
}: {
  data: State;
  role: Role;
  permissions: StaffPermissions;
  onData: (d: State) => void;
  notify: (msg: string) => void;
}) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("All");
  const [editingSale, setEditingSale] = useState<Sale | null>(null);

  const canCorrectPayment =
    role === "developer" ||
    role === "owner" ||
    role === "manager" ||
    permissions.viewFinancials ||
    permissions.manageExpenses;

  const operationalHistory = useMemo(
    () => data.history.filter((h) => h.type !== "Login"),
    [data.history],
  );

  const types = [
    "All",
    ...Array.from(new Set(operationalHistory.map((h) => h.type))),
  ];

  const entries = operationalHistory.filter(
    (h) =>
      (typeFilter === "All" || h.type === typeFilter) &&
      `${h.title} ${h.detail} ${h.actor || ""} ${h.type}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );

  return (
    <div className="mx-auto max-w-[1300px]">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">{t("Records")}</p>
          <h2 className="font-display text-3xl">{t("Activity history")}</h2>
          <p className="mt-2 text-sm text-[#687168]">
            Operational movement trail across sales, Z-Reports, stock
            deliveries, and expenses.
          </p>
        </div>
        <span className="badge">{entries.length} events</span>
      </div>

      <div className="card overflow-hidden">
        <div className="flex flex-wrap gap-3 border-b border-[#e2e8f0] p-4 md:p-5">
          <div className="relative min-w-[220px] flex-1">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#788078]">
              <Icon name="search" size={17} />
            </span>
            <input
              className="search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search receipt, item, staff member…"
            />
          </div>
          <select
            className="filter-select"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
          >
            {types.map((type) => (
              <option key={type}>{type}</option>
            ))}
          </select>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Event</th>
                <th>Date & time</th>
                <th>Details</th>
                <th>Staff member</th>
                <th className="text-right">Amount</th>
                {canCorrectPayment && <th />}
              </tr>
            </thead>
            <tbody>
              {entries.map((h) => {
                const receiptMatch = /^Receipt (R-[^\s·]+)/.exec(h.title);
                const matchedSale = receiptMatch
                  ? data.sales.find((s) => s.id === receiptMatch[1])
                  : undefined;

                return (
                  <tr key={h.id}>
                    <td>
                      <span
                        className={`badge ${
                          h.type === "Receiving" || h.type === "Z-Report"
                            ? "success"
                            : h.type === "Payment" || h.type === "Merchant"
                              ? "purple"
                              : h.type === "Adjustment" || h.type === "Deleted"
                                ? "danger"
                                : ""
                        }`}
                      >
                        {h.type}
                      </span>
                    </td>
                    <td>{dateTime(h.at)}</td>
                    <td>
                      <div className="font-semibold">{h.title}</div>
                      <div className="text-xs text-[#858d86]">{h.detail}</div>
                    </td>
                    <td>
                      <div className="flex items-center gap-2">
                        <span className="grid h-7 w-7 place-items-center rounded-full bg-[#e2e8f0] text-[9px] font-bold text-[#475569]">
                          {(h.actor || "System")
                            .split(" ")
                            .map((part) => part[0])
                            .slice(0, 2)
                            .join("")}
                        </span>
                        <span className="text-xs font-medium">
                          {h.actor || "System"}
                        </span>
                      </div>
                    </td>
                    <td className="text-right font-semibold">
                      {h.amount ? <Money value={h.amount} /> : "—"}
                    </td>
                    {canCorrectPayment && (
                      <td className="text-right">
                        {matchedSale && matchedSale.total > 0 && (
                          <button
                            type="button"
                            onClick={() => setEditingSale(matchedSale)}
                            className="rounded-lg border border-[#e2e8f0] px-2.5 py-1 text-[11px] font-semibold text-[#475569] hover:border-[#2A9D8F] hover:text-[#1F7A6E]"
                          >
                            Edit payment
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!entries.length && (
            <div className="p-12 text-center text-sm text-[#7a827b]">
              No activity matches that filter.
            </div>
          )}
        </div>
      </div>

      {editingSale && (
        <EditSalePaymentModal
          sale={editingSale}
          role={role}
          onClose={() => setEditingSale(null)}
          onData={onData}
          notify={notify}
        />
      )}
    </div>
  );
}

function Expenses({
  data,
  role,
  permissions,
  onData,
  notify,
}: {
  data: State;
  role: Role;
  permissions: StaffPermissions;
  onData: (data: State) => void;
  notify: (message: string) => void;
}) {
  const { t } = useI18n();
  const canManageExpenses = permissions.manageExpenses;
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(
    today.getDate(),
  ).padStart(2, "0")}`;
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    date: todayKey,
    description: "",
    category: "Rent",
    merchant: "",
    amount: "",
    vatAmount: "0",
    method: "Card",
    expenseType: "indirect" as "direct" | "indirect" | "rent_hold",
    receiptNumber: "",
    notes: "",
  });

  const operatingTotal = data.expenses
    .filter((expense) => expense.status === "approved")
    .reduce((sum, expense) => sum + expense.amount, 0);
  const pendingCount = data.expenses.filter(
    (expense) => expense.status === "pending",
  ).length;

  async function recordExpense(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const result = await request("/expenses", role, {
        method: "POST",
        body: JSON.stringify({ ...form, classification: "operating" }),
      });
      onData(result.state);
      setShowForm(false);
      setForm({
        date: todayKey,
        description: "",
        category: "Office supplies",
        merchant: "",
        amount: "",
        vatAmount: "0",
        method: "Card",
        expenseType: "indirect",
        receiptNumber: "",
        notes: "",
      });
      notify(
        canManageExpenses
          ? `${result.expense.description} recorded`
          : "Expense submitted for approval",
      );
    } catch (error) {
      notify((error as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function approveExpense(expense: Expense) {
    try {
      const result = await request(`/expenses/${expense.id}/approve`, role, {
        method: "PUT",
      });
      onData(result.state);
      notify(`${expense.description} approved`);
    } catch (error) {
      notify((error as Error).message);
    }
  }

  async function deleteExpense(expense: Expense) {
    try {
      const result = await request(`/expenses/${expense.id}`, role, {
        method: "DELETE",
      });
      onData(result.state);
      notify(`${expense.description} removed`);
    } catch (error) {
      notify((error as Error).message);
    }
  }

  const categories =
    form.expenseType === "rent_hold"
      ? ["Rent Hold / Prepaid Rent"]
      : form.expenseType === "direct"
        ? [
            "Freight inward",
            "Customs & clearance",
            "Direct packaging",
            "Other direct",
          ]
        : [
            "Rent",
            "Utilities",
            "Office supplies",
            "Repairs & maintenance",
            "Staff expenses",
            "Marketing",
            "Transport",
            "Other",
          ];

  return (
    <div className="mx-auto max-w-[1400px]">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">{t("Shop spending")}</p>
          <h2 className="font-display text-3xl">{t("Expenses")}</h2>
          <p className="mt-2 text-sm text-[#687168]">
            Track Direct expenses, Indirect expenses, and Rent Hold for your
            accountant.
          </p>
        </div>
        <button
          onClick={() => setShowForm(true)}
          className="primary-button glass-button-accent"
        >
          <Icon name="plus" /> {t("Record purchase")}
        </button>
      </div>

      <div className="mb-5 grid gap-4 sm:grid-cols-2">
        <Metric
          label="Operating expenses"
          value={<Money value={operatingTotal} />}
          note="Direct, Indirect & Rent Hold"
          icon="expenses"
        />
        <Metric
          label="Awaiting approval"
          value={`${pendingCount}`}
          note={
            canManageExpenses
              ? "Review pending submissions"
              : "Submitted for approval"
          }
          icon="bell"
          warning={pendingCount > 0}
        />
      </div>

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#e2e8f0] p-5 md:px-6">
          <div>
            <h3 className="section-title">{t("Operating expense ledger")}</h3>
            <p className="mt-1 text-xs text-[#7c847e]">
              Direct, indirect, and rent hold entries
            </p>
          </div>
          <span className="badge">{data.expenses.length} records</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Expense</th>
                <th>Type</th>
                <th>Date</th>
                <th>Category</th>
                <th>Merchant / payment</th>
                <th>Status</th>
                <th className="text-right">Amount</th>
                {canManageExpenses && <th />}
              </tr>
            </thead>
            <tbody>
              {data.expenses.map((expense) => (
                <tr key={expense.id}>
                  <td>
                    <div className="font-semibold text-[#0f172a]">
                      {expense.description}
                    </div>
                    <div className="text-xs text-[#94a3b8]">
                      {expense.receiptNumber
                        ? `Receipt ${expense.receiptNumber}`
                        : "No receipt number"}
                    </div>
                  </td>
                  <td>
                    <span className="badge">
                      {expense.expenseType === "direct"
                        ? "Direct"
                        : expense.expenseType === "rent_hold"
                          ? "Rent Hold"
                          : "Indirect"}
                    </span>
                  </td>
                  <td>
                    {new Intl.DateTimeFormat("en-US", {
                      dateStyle: "medium",
                    }).format(new Date(`${expense.date}T00:00:00`))}
                  </td>
                  <td>{expense.category}</td>
                  <td>
                    <div className="font-medium">
                      {expense.merchant || "No merchant"}
                    </div>
                    <div className="text-xs text-[#94a3b8]">
                      {expense.method}
                    </div>
                  </td>
                  <td>
                    <span
                      className={`badge ${expense.status === "approved" ? "success" : "purple"}`}
                    >
                      {expense.status}
                    </span>
                  </td>
                  <td className="text-right font-semibold">
                    <Money value={expense.amount} />
                  </td>
                  {canManageExpenses && (
                    <td>
                      <div className="flex justify-end gap-1">
                        {expense.status === "pending" && (
                          <button
                            onClick={() => approveExpense(expense)}
                            className="rounded-lg bg-[#e6f4f1] px-2.5 py-1.5 text-[10px] font-bold text-[#1F7A6E]"
                          >
                            Approve
                          </button>
                        )}
                        <button
                          onClick={() => deleteExpense(expense)}
                          className="grid h-7 w-7 place-items-center rounded-lg text-[#94a3b8] hover:bg-[#fef2f2] hover:text-[#dc2626]"
                          aria-label={`Delete ${expense.description}`}
                        >
                          <Icon name="trash" size={14} />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {!data.expenses.length && (
            <div className="grid min-h-64 place-items-center p-8 text-center">
              <div>
                <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-[#f1f5f9] text-[#94a3b8]">
                  <Icon name="expenses" />
                </div>
                <p className="text-sm font-semibold">No expenses recorded</p>
                <p className="mt-1 text-xs text-[#94a3b8]">
                  Use Record purchase to add the first one.
                </p>
              </div>
            </div>
          )}
        </div>
      </section>

      {showForm && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-[#0f172a]/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={recordExpense}
            className="my-5 w-full max-w-2xl overflow-hidden rounded-3xl bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between border-b border-[#e2e8f0] p-5 md:p-6">
              <div>
                <p className="eyebrow">New purchase</p>
                <h3 className="font-display text-2xl">Record shop spending</h3>
                <p className="mt-1 text-xs text-[#7c847e]">
                  Merchandise for resale should still be entered through
                  Receiving.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="icon-button text-lg"
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <div className="grid gap-4 p-5 md:grid-cols-2 md:p-6">
              <label className="field-label md:col-span-2">
                Accounting classification (Direct / Indirect / Rent Hold)
                <select
                  value={form.expenseType}
                  onChange={(event) => {
                    const expenseType = event.target.value as
                      | "direct"
                      | "indirect"
                      | "rent_hold";
                    setForm({
                      ...form,
                      expenseType,
                      category:
                        expenseType === "rent_hold"
                          ? "Rent Hold / Prepaid Rent"
                          : expenseType === "direct"
                            ? "Freight inward"
                            : "Rent",
                    });
                  }}
                >
                  <option value="indirect">
                    Indirect Expense — rent, utilities, admin, supplies (below
                    Gross Profit)
                  </option>
                  <option value="direct">
                    Direct Expense — freight, customs, direct handling (in Cost
                    of Sales)
                  </option>
                  <option value="rent_hold">
                    Rent Hold / Prepaid Rent — held on Balance Sheet until
                    released
                  </option>
                </select>
              </label>
              <label className="field-label md:col-span-2">
                Description
                <input
                  autoFocus
                  required
                  value={form.description}
                  onChange={(event) =>
                    setForm({ ...form, description: event.target.value })
                  }
                  placeholder="e.g. Q1 Rent Cheque / DEWA / Shipping"
                />
              </label>
              <label className="field-label">
                Purchase date
                <input
                  type="date"
                  required
                  value={form.date}
                  onChange={(event) =>
                    setForm({ ...form, date: event.target.value })
                  }
                />
              </label>
              <label className="field-label">
                Category
                <select
                  value={form.category}
                  onChange={(event) =>
                    setForm({ ...form, category: event.target.value })
                  }
                >
                  {categories.map((category) => (
                    <option key={category}>{category}</option>
                  ))}
                </select>
              </label>
              <label className="field-label">
                Merchant or store
                <input
                  list="expense-merchants"
                  value={form.merchant}
                  onChange={(event) =>
                    setForm({ ...form, merchant: event.target.value })
                  }
                  placeholder="Optional supplier"
                />
                <datalist id="expense-merchants">
                  {data.merchants.map((merchant) => (
                    <option key={merchant.id} value={merchant.name} />
                  ))}
                </datalist>
              </label>
              <label className="field-label">
                Amount (AED)
                <input
                  type="number"
                  min=".01"
                  step=".01"
                  required
                  value={form.amount}
                  onChange={(event) =>
                    setForm({ ...form, amount: event.target.value })
                  }
                  placeholder="0.00"
                />
              </label>
              <label className="field-label">
                Input VAT included (AED)
                <input
                  type="number"
                  min="0"
                  step=".01"
                  value={form.vatAmount}
                  onChange={(event) =>
                    setForm({ ...form, vatAmount: event.target.value })
                  }
                  placeholder="0.00"
                />
              </label>
              <label className="field-label">
                Payment method
                <select
                  value={form.method}
                  onChange={(event) =>
                    setForm({ ...form, method: event.target.value })
                  }
                >
                  <option>Cash</option>
                  <option>Card</option>
                  <option>Bank transfer</option>
                </select>
              </label>
              <label className="field-label md:col-span-2">
                Receipt or invoice number
                <input
                  value={form.receiptNumber}
                  onChange={(event) =>
                    setForm({ ...form, receiptNumber: event.target.value })
                  }
                  placeholder="Optional"
                />
              </label>
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-[#e2e8f0] bg-[#f8fafc] p-4 md:px-6">
              <p className="hidden text-[11px] text-[#64748b] sm:block">
                {canManageExpenses
                  ? "Entries are approved immediately."
                  : "This will require approval."}
              </p>
              <div className="ml-auto flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="glass-button"
                >
                  Cancel
                </button>
                <button
                  disabled={saving}
                  className="primary-button glass-button-accent"
                >
                  {saving ? "Saving…" : "Record purchase"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function Merchants({
  data,
  role,
  onData,
  notify,
}: {
  data: State;
  role: Role;
  onData: (data: State) => void;
  notify: (message: string) => void;
}) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const [selectedMerchantId, setSelectedMerchantId] = useState<string | null>(
    null,
  );
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: "",
    contact: "",
    phone: "",
    trn: "",
    address: "",
    paymentTerms: "Due on receipt",
    balance: "",
    notes: "",
  });

  const filtered = data.merchants.filter((m) =>
    `${m.name} ${m.contact} ${m.phone} ${m.trn || ""} ${m.address || ""}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );

  const selectedMerchant =
    data.merchants.find((m) => m.id === selectedMerchantId) || null;

  const merchantProducts = useMemo(() => {
    if (!selectedMerchant) return [];
    return data.products.filter((p) => p.merchantId === selectedMerchant.id);
  }, [data.products, selectedMerchant]);

  const merchantActivity = useMemo(() => {
    if (!selectedMerchant) return [];
    const nameLower = selectedMerchant.name.toLowerCase();
    return data.history.filter(
      (h) =>
        h.type !== "Login" &&
        `${h.title} ${h.detail}`.toLowerCase().includes(nameLower),
    );
  }, [data.history, selectedMerchant]);

  async function registerMerchant(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const result = await request("/merchants", role, {
        method: "POST",
        body: JSON.stringify(form),
      });
      onData(result.state);
      setForm({
        name: "",
        contact: "",
        phone: "",
        trn: "",
        address: "",
        paymentTerms: "Due on receipt",
        balance: "",
        notes: "",
      });
      setShowForm(false);
      setSelectedMerchantId(result.merchant.id);
      notify(`${result.merchant.name} registered`);
    } catch (error) {
      notify((error as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1350px]">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">{t("Records")}</p>
          <h2 className="font-display text-3xl">{t("Merchants")}</h2>
          <p className="mt-1 text-sm text-[#687168]">
            Click any supplier row to view full contact, TRN, balance, and stock
            details.
          </p>
        </div>
        <button
          onClick={() => setShowForm(true)}
          className="primary-button glass-button-accent"
        >
          <Icon name="plus" /> {t("Register merchant")}
        </button>
      </div>

      <div className="overflow-hidden rounded-xl border border-[#e2e8f0] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e8f0] p-4">
          <div className="relative min-w-[240px] max-w-md flex-1">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#788078]">
              <Icon name="search" size={17} />
            </span>
            <input
              className="search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search supplier name, contact, phone, or TRN…"
            />
          </div>
          <span className="badge">{filtered.length} merchants</span>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Merchant</th>
                <th>Contact</th>
                <th>Phone</th>
                <th>UAE TRN</th>
                <th>Terms</th>
                <th className="text-right">Total Paid</th>
                <th className="text-right">Outstanding</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((m) => (
                <tr
                  key={m.id}
                  onClick={() => setSelectedMerchantId(m.id)}
                  className={`cursor-pointer transition hover:bg-[#f4f8f7] ${
                    selectedMerchantId === m.id ? "bg-[#e6f4f1]" : ""
                  }`}
                >
                  <td>
                    <div className="font-semibold text-[#0f172a]">{m.name}</div>
                    {m.address && (
                      <div className="text-xs text-[#64748b]">{m.address}</div>
                    )}
                  </td>
                  <td className="text-xs">{m.contact}</td>
                  <td className="text-xs">{m.phone}</td>
                  <td className="font-mono text-xs">{m.trn || "—"}</td>
                  <td className="text-xs">
                    {m.paymentTerms || "Due on receipt"}
                  </td>
                  <td className="text-right text-xs font-medium">
                    <Money value={m.paid} />
                  </td>
                  <td
                    className={`text-right text-xs font-bold ${
                      m.balance > 0 ? "text-[#dc2626]" : "text-[#1F7A6E]"
                    }`}
                  >
                    <Money value={m.balance} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!filtered.length && (
            <div className="p-12 text-center text-sm text-[#7a827b]">
              No merchants found.
            </div>
          )}
        </div>
      </div>

      {selectedMerchant && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#0f172a]/50 backdrop-blur-xs"
          onClick={() => setSelectedMerchantId(null)}
        >
          <div
            className="flex h-full w-full max-w-lg flex-col overflow-y-auto bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-[#e2e8f0] pb-4">
              <div>
                <p className="eyebrow">Merchant profile</p>
                <h3 className="font-display text-2xl text-[#0f172a]">
                  {selectedMerchant.name}
                </h3>
                <p className="mt-1 text-xs text-[#64748b]">
                  {selectedMerchant.contact} · {selectedMerchant.phone}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMerchantId(null)}
                className="icon-button text-lg"
                aria-label="Close merchant details"
              >
                ×
              </button>
            </div>

            <div className="my-5 grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-4">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748b]">
                  Total Paid
                </p>
                <p className="mt-1 text-base font-bold text-[#0f172a]">
                  <Money value={selectedMerchant.paid} />
                </p>
              </div>
              <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-4">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748b]">
                  Outstanding Balance
                </p>
                <p
                  className={`mt-1 text-base font-bold ${
                    selectedMerchant.balance > 0
                      ? "text-[#dc2626]"
                      : "text-[#1F7A6E]"
                  }`}
                >
                  <Money value={selectedMerchant.balance} />
                </p>
              </div>
            </div>

            <div className="space-y-2.5 rounded-xl border border-[#e2e8f0] p-4 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-[#64748b]">Contact person</span>
                <span className="font-medium text-[#0f172a]">
                  {selectedMerchant.contact || "—"}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748b]">Phone</span>
                <span className="font-medium text-[#0f172a]">
                  {selectedMerchant.phone || "—"}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748b]">UAE TRN</span>
                <span className="font-mono font-medium text-[#0f172a]">
                  {selectedMerchant.trn || "Not set"}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748b]">Payment terms</span>
                <span className="font-medium text-[#0f172a]">
                  {selectedMerchant.paymentTerms || "Due on receipt"}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748b]">Address</span>
                <span className="text-right font-medium text-[#0f172a]">
                  {selectedMerchant.address || "—"}
                </span>
              </div>
              {selectedMerchant.notes && (
                <div className="border-t border-[#f1f5f9] pt-2.5">
                  <div className="mb-1 text-[#64748b]">Notes</div>
                  <div className="whitespace-pre-line text-[#0f172a]">
                    {selectedMerchant.notes}
                  </div>
                </div>
              )}
            </div>

            <div className="mt-6">
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-[#475569]">
                Supplied Items ({merchantProducts.length})
              </h4>
              {merchantProducts.length ? (
                <div className="divide-y divide-[#f1f5f9] rounded-xl border border-[#e2e8f0]">
                  {merchantProducts.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-[#0f172a]">
                          {p.name}
                        </div>
                        <div className="text-[11px] text-[#64748b]">
                          {p.barcode} · {p.quantity} {p.unit || "pcs"} in stock
                        </div>
                      </div>
                      <div className="font-semibold text-[#0f172a]">
                        <Money value={p.price} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="rounded-xl border border-[#e2e8f0] p-4 text-center text-xs text-[#94a3b8]">
                  No inventory items linked to this merchant yet.
                </p>
              )}
            </div>

            <div className="mt-6">
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-[#475569]">
                Recent Receiving & Activity ({merchantActivity.length})
              </h4>
              {merchantActivity.length ? (
                <div className="divide-y divide-[#f1f5f9] rounded-xl border border-[#e2e8f0]">
                  {merchantActivity.slice(0, 8).map((ev) => (
                    <div key={ev.id} className="px-3.5 py-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#0f172a]">
                          {ev.title}
                        </span>
                        <span className="text-[11px] text-[#64748b]">
                          {dateTime(ev.at)}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#64748b]">
                        {ev.detail}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="rounded-xl border border-[#e2e8f0] p-4 text-center text-xs text-[#94a3b8]">
                  No activity recorded for this merchant yet.
                </p>
              )}
            </div>

            <div className="mt-auto pt-6">
              <button
                type="button"
                onClick={() => setSelectedMerchantId(null)}
                className="glass-button w-full justify-center"
              >
                Close details
              </button>
            </div>
          </div>
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-[#0f172a]/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={registerMerchant}
            className="my-6 w-full max-w-2xl rounded-3xl bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between border-b border-[#e2e8f0] p-5 md:p-6">
              <div>
                <p className="eyebrow">New supplier</p>
                <h3 className="font-display text-2xl">Register a merchant</h3>
                <p className="mt-1 text-xs text-[#7c847e]">
                  This merchant will immediately appear in Receiving.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="icon-button text-lg"
                aria-label="Close merchant form"
              >
                ×
              </button>
            </div>
            <div className="grid gap-4 p-5 md:grid-cols-2 md:p-6">
              <label className="field-label md:col-span-2">
                Business or merchant name
                <input
                  autoFocus
                  required
                  value={form.name}
                  onChange={(event) =>
                    setForm({ ...form, name: event.target.value })
                  }
                  placeholder="e.g. Harbor Textile Company"
                />
              </label>
              <label className="field-label">
                Contact person
                <input
                  required
                  value={form.contact}
                  onChange={(event) =>
                    setForm({ ...form, contact: event.target.value })
                  }
                  placeholder="Full name"
                />
              </label>
              <label className="field-label">
                Phone number
                <input
                  required
                  type="tel"
                  value={form.phone}
                  onChange={(event) =>
                    setForm({ ...form, phone: event.target.value })
                  }
                  placeholder="+971 50 000 0000"
                />
              </label>
              <label className="field-label md:col-span-2">
                UAE TRN (15 digits, optional for non-VAT suppliers)
                <input
                  value={form.trn}
                  maxLength={15}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      trn: event.target.value.replace(/\D/g, ""),
                    })
                  }
                  placeholder="100XXXXXXXXXXXX"
                />
              </label>
              <label className="field-label md:col-span-2">
                Business address
                <input
                  value={form.address}
                  onChange={(event) =>
                    setForm({ ...form, address: event.target.value })
                  }
                  placeholder="Street, city, region"
                />
              </label>
              <label className="field-label">
                Payment terms
                <select
                  value={form.paymentTerms}
                  onChange={(event) =>
                    setForm({ ...form, paymentTerms: event.target.value })
                  }
                >
                  <option>Due on receipt</option>
                  <option>Net 7 days</option>
                  <option>Net 15 days</option>
                  <option>Net 30 days</option>
                  <option>Pay on delivery</option>
                </select>
              </label>
              <label className="field-label">
                Opening balance
                <input
                  type="number"
                  min="0"
                  step=".01"
                  value={form.balance}
                  onChange={(event) =>
                    setForm({ ...form, balance: event.target.value })
                  }
                  placeholder="0.00"
                />
              </label>
              <label className="field-label md:col-span-2">
                Notes
                <textarea
                  className="min-h-24 w-full resize-none rounded-xl border border-[#dce1d9] bg-[#fbfcfa] p-3 text-[13px] font-normal text-[#243229] focus:outline-2 focus:outline-[#2A9D8F]"
                  value={form.notes}
                  onChange={(event) =>
                    setForm({ ...form, notes: event.target.value })
                  }
                  placeholder="Products supplied, delivery schedule, or other details…"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-[#e2e8f0] bg-[#f8fafc] p-4 md:px-6">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="glass-button"
              >
                Cancel
              </button>
              <button
                disabled={saving}
                className="primary-button glass-button-accent"
              >
                {saving ? (
                  "Saving merchant…"
                ) : (
                  <>
                    <Icon name="check" /> Register merchant
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function HardwareSetup({
  role,
  registerId,
  branchName,
  onRegisterChange,
  onBranchChange,
  notify,
}: {
  role: Role;
  registerId: string;
  branchName: string;
  onRegisterChange: (r: string) => void;
  onBranchChange: (b: string) => void;
  notify: (message: string) => void;
}) {
  const { t } = useI18n();
  const [settings, setSettings] = useState<HardwareSettings>(() =>
    loadHardwareSettings(),
  );
  const [printers, setPrinters] = useState<string[]>([]);
  const [connected, setConnected] = useState(hardwareConnected());
  const [working, setWorking] = useState("");

  async function connect() {
    setWorking("connect");
    try {
      const found = await connectHardware();
      setPrinters(found);
      setConnected(true);
      setSettings((current) => ({
        ...current,
        receiptPrinter:
          current.receiptPrinter ||
          found.find((name) => /receipt|pos|ipr|ice|80/i.test(name)) ||
          "",
        labelPrinter:
          current.labelPrinter ||
          found.find((name) => /zebra|zd220|label/i.test(name)) ||
          "",
      }));
      notify(`${found.length} printer${found.length === 1 ? "" : "s"} found`);
    } catch {
      setConnected(false);
      notify("QZ Tray is not running on this computer");
    } finally {
      setWorking("");
    }
  }

  function save() {
    saveHardwareSettings(settings);
    notify("Register, branch, and hardware settings saved");
  }

  async function testReceipt() {
    setWorking("receipt");
    try {
      saveHardwareSettings(settings);
      await printReceipt({
        id: "TEST-001",
        at: new Date().toISOString(),
        cashier: "Hardware test",
        method: "Cash",
        subtotal: 10,
        discount: 0,
        total: 10,
        items: [{ name: "Receipt printer test", quantity: 1, price: 10 }],
      });
      notify("Test receipt sent to printer");
    } catch (error) {
      notify((error as Error).message || "Receipt printer test failed");
    } finally {
      setWorking("");
    }
  }

  async function testLabel() {
    setWorking("label");
    try {
      saveHardwareSettings(settings);
      await printProductLabels(
        {
          name: "Zebra label test",
          barcode: "59019999",
          price: 25,
          size: "M",
          color: "Black",
        },
        1,
        settings,
      );
      notify("Test label sent to Zebra printer");
    } catch (error) {
      notify((error as Error).message || "Label printer test failed");
    } finally {
      setWorking("");
    }
  }

  async function testDrawer() {
    setWorking("drawer");
    try {
      saveHardwareSettings(settings);
      await openCashDrawer(settings);
      request("/hardware-events", role, {
        method: "POST",
        body: JSON.stringify({
          reason: `Opened from Hardware settings (${branchName} · ${registerId})`,
        }),
      }).catch(() => undefined);
      notify("Cash drawer pulse sent");
    } catch (error) {
      notify((error as Error).message || "Cash drawer did not respond");
    } finally {
      setWorking("");
    }
  }

  return (
    <div className="mx-auto max-w-[1200px]">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">
            {branchName} · {registerId}
          </p>
          <h2 className="font-display text-3xl">{t("Hardware")}</h2>
          <p className="mt-2 text-sm text-[#687168]">
            Assign this device’s Shop/Branch and Register number, configure UAE
            Tax Invoice details, and connect printers.
          </p>
        </div>
        <div
          className={`flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold ${
            connected
              ? "bg-[#e6f4f1] text-[#1F7A6E]"
              : "bg-[#f1f5f9] text-[#64748b]"
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${connected ? "bg-[#2A9D8F]" : "bg-[#94a3b8]"}`}
          />
          {connected ? "QZ Tray connected" : "QZ Tray disconnected"}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[.8fr_1.2fr]">
        <div className="space-y-5">
          <section className="card p-5">
            <div className="mb-4 flex items-center gap-3">
              <div className="grid h-11 w-11 place-items-center rounded-xl bg-[#e6f4f1] text-[#1F7A6E]">
                <Icon name="hardware" />
              </div>
              <div>
                <h3 className="section-title">Local print bridge</h3>
                <p className="mt-0.5 text-xs text-[#7c847e]">
                  Required on this POS computer
                </p>
              </div>
            </div>
            <ol className="space-y-3 text-xs leading-relaxed text-[#475569]">
              <li className="flex gap-2">
                <span className="font-bold text-[#2A9D8F]">1.</span> Install and
                start QZ Tray on the POS computer.
              </li>
              <li className="flex gap-2">
                <span className="font-bold text-[#2A9D8F]">2.</span> Install the
                Zebra ZD220 and receipt-printer Windows drivers.
              </li>
              <li className="flex gap-2">
                <span className="font-bold text-[#2A9D8F]">3.</span> Connect the
                cash drawer to the receipt printer’s DK/DRAWER port.
              </li>
            </ol>
            <button
              onClick={connect}
              disabled={working === "connect"}
              className="primary-button glass-button-accent mt-5 w-full justify-center"
            >
              <Icon name="hardware" />
              {working === "connect"
                ? "Connecting…"
                : "Connect & find printers"}
            </button>
            {connected && (
              <button
                onClick={async () => {
                  await disconnectHardware();
                  setConnected(false);
                  setPrinters([]);
                }}
                className="mt-3 w-full text-center text-[11px] font-semibold text-[#64748b]"
              >
                Disconnect QZ Tray
              </button>
            )}
          </section>

          <section className="card p-5">
            <h3 className="section-title">Barcode scanner</h3>
            <p className="mt-2 text-xs leading-relaxed text-[#64748b]">
              Your USB scanner works as a keyboard. No QZ configuration is
              required. Configure its suffix to send Enter after each barcode.
            </p>
            <div className="mt-4 flex items-center gap-2 rounded-xl bg-[#e6f4f1] p-3 text-xs font-semibold text-[#1F7A6E]">
              <Icon name="check" size={16} /> USB HID mode supported
            </div>
          </section>
        </div>

        <section className="card h-fit p-5 md:p-6">
          <div className="mb-6">
            <h3 className="section-title">
              Station Identity, Tax Invoice & Printers
            </h3>
            <p className="mt-1 text-xs text-[#7c847e]">
              Station and printer settings are stored per device.
            </p>
          </div>
          <div className="space-y-6">
            <div className="rounded-2xl border border-[#e2e8f0] p-4">
              <div className="mb-4 flex items-start justify-between">
                <div>
                  <h4 className="text-sm font-bold">
                    Shop / Branch & Register Assignment
                  </h4>
                  <p className="mt-1 text-[11px] text-[#64748b]">
                    Identifies this counter or shop on receipts, shift
                    Z-Reports, and held carts
                  </p>
                </div>
                <span className="badge success">Multi-Station</span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="field-label">
                  Shop / Branch Name
                  <input
                    value={branchName}
                    onChange={(e) => onBranchChange(e.target.value)}
                    placeholder="e.g. Mewi Trading · Dubai"
                  />
                </label>
                <label className="field-label">
                  Register Number
                  <input
                    list="register-id-list"
                    value={registerId}
                    onChange={(e) => onRegisterChange(e.target.value)}
                    placeholder="Register 01, Register 02, Register 03…"
                  />
                  <datalist id="register-id-list">
                    {REGISTER_OPTIONS.map((reg) => (
                      <option key={reg} value={reg} />
                    ))}
                  </datalist>
                </label>
              </div>
            </div>

            <div className="rounded-2xl border border-[#e2e8f0] p-4">
              <div className="mb-4 flex items-start justify-between">
                <div>
                  <h4 className="text-sm font-bold">
                    UAE Tax Invoice & VAT Settings
                  </h4>
                  <p className="mt-1 text-[11px] text-[#64748b]">
                    Printed on every customer receipt and used in VAT &
                    Z-Reports
                  </p>
                </div>
                <span className="badge success">UAE FTA</span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="field-label sm:col-span-2">
                  Company Name (Legal)
                  <input
                    value={settings.shopName}
                    onChange={(e) =>
                      setSettings({ ...settings, shopName: e.target.value })
                    }
                    placeholder="Mewi Trading LLC"
                  />
                </label>
                <label className="field-label">
                  Company TRN (15 digits)
                  <input
                    maxLength={15}
                    value={settings.trn}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        trn: e.target.value.replace(/\D/g, ""),
                      })
                    }
                    placeholder="100XXXXXXXXXXXX"
                  />
                </label>
                <label className="field-label">
                  VAT Rate (%)
                  <input
                    type="number"
                    min="0"
                    max="25"
                    step="0.5"
                    value={settings.vatRate}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        vatRate: Number(e.target.value),
                      })
                    }
                  />
                </label>
                <label className="field-label">
                  Shop Address
                  <input
                    value={settings.shopAddress}
                    onChange={(e) =>
                      setSettings({ ...settings, shopAddress: e.target.value })
                    }
                    placeholder="Dubai, UAE"
                  />
                </label>
                <label className="field-label">
                  Shop Phone
                  <input
                    value={settings.shopPhone}
                    onChange={(e) =>
                      setSettings({ ...settings, shopPhone: e.target.value })
                    }
                    placeholder="+971 ..."
                  />
                </label>
                <label className="flex items-center gap-3 rounded-xl bg-[#f8fafc] p-3 text-xs font-medium sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={settings.showVat}
                    onChange={(e) =>
                      setSettings({ ...settings, showVat: e.target.checked })
                    }
                  />
                  Enable UAE Tax Invoice format (show 5% VAT & Taxable Amount)
                </label>
              </div>
            </div>

            <div className="rounded-2xl border border-[#e2e8f0] p-4">
              <div className="mb-4 flex items-start justify-between">
                <div>
                  <h4 className="text-sm font-bold">80 mm receipt printer</h4>
                  <p className="mt-1 text-[11px] text-[#64748b]">
                    ESC/POS · USB or Ethernet · drawer output
                  </p>
                </div>
                <span className="badge">iPR-200</span>
              </div>
              <label className="field-label">
                Windows printer name
                <select
                  value={settings.receiptPrinter}
                  onChange={(event) =>
                    setSettings({
                      ...settings,
                      receiptPrinter: event.target.value,
                    })
                  }
                >
                  <option value="">Choose receipt printer</option>
                  {printers.map((printer) => (
                    <option key={printer}>{printer}</option>
                  ))}
                  {settings.receiptPrinter &&
                    !printers.includes(settings.receiptPrinter) && (
                      <option>{settings.receiptPrinter}</option>
                    )}
                </select>
              </label>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                <label className="flex items-center gap-3 rounded-xl bg-[#f8fafc] p-3 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={settings.autoPrintReceipt}
                    onChange={(event) =>
                      setSettings({
                        ...settings,
                        autoPrintReceipt: event.target.checked,
                      })
                    }
                  />
                  Auto-print receipts
                </label>
                <label className="flex items-center gap-3 rounded-xl bg-[#f8fafc] p-3 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={settings.autoOpenDrawer}
                    onChange={(event) =>
                      setSettings({
                        ...settings,
                        autoOpenDrawer: event.target.checked,
                      })
                    }
                  />
                  Open drawer for cash
                </label>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  onClick={testReceipt}
                  disabled={!settings.receiptPrinter || working === "receipt"}
                  className="glass-button"
                >
                  <Icon name="printer" />{" "}
                  {working === "receipt" ? "Printing…" : "Test receipt"}
                </button>
                <button
                  onClick={testDrawer}
                  disabled={!settings.receiptPrinter || working === "drawer"}
                  className="glass-button"
                >
                  <Icon name="cash" />{" "}
                  {working === "drawer" ? "Opening…" : "Open drawer"}
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-[#e2e8f0] p-4">
              <div className="mb-4 flex items-start justify-between">
                <div>
                  <h4 className="text-sm font-bold">Barcode label printer</h4>
                  <p className="mt-1 text-[11px] text-[#64748b]">
                    ZPL · USB · 203 DPI
                  </p>
                </div>
                <span className="badge success">Zebra ZD220</span>
              </div>
              <label className="field-label">
                Windows printer name
                <select
                  value={settings.labelPrinter}
                  onChange={(event) =>
                    setSettings({
                      ...settings,
                      labelPrinter: event.target.value,
                    })
                  }
                >
                  <option value="">Choose Zebra printer</option>
                  {printers.map((printer) => (
                    <option key={printer}>{printer}</option>
                  ))}
                  {settings.labelPrinter &&
                    !printers.includes(settings.labelPrinter) && (
                      <option>{settings.labelPrinter}</option>
                    )}
                </select>
              </label>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <label className="field-label">
                  Label width (mm)
                  <input
                    type="number"
                    min="20"
                    max="104"
                    value={settings.labelWidthMm}
                    onChange={(event) =>
                      setSettings({
                        ...settings,
                        labelWidthMm: Number(event.target.value),
                      })
                    }
                  />
                </label>
                <label className="field-label">
                  Label height (mm)
                  <input
                    type="number"
                    min="15"
                    max="100"
                    value={settings.labelHeightMm}
                    onChange={(event) =>
                      setSettings({
                        ...settings,
                        labelHeightMm: Number(event.target.value),
                      })
                    }
                  />
                </label>
              </div>
              <button
                onClick={testLabel}
                disabled={!settings.labelPrinter || working === "label"}
                className="glass-button mt-4"
              >
                <Icon name="printer" />{" "}
                {working === "label" ? "Printing…" : "Test Zebra label"}
              </button>
            </div>
          </div>
          <div className="mt-5 flex items-center justify-between gap-3 border-t border-[#e2e8f0] pt-5">
            <p className="text-[11px] text-[#64748b]">
              Manual drawer opening is available to{" "}
              {role === "owner" ? "owners" : "managers"} from this screen.
            </p>
            <button
              onClick={save}
              className="primary-button glass-button-accent flex-none"
            >
              <Icon name="check" /> Save hardware
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

function SessionControl({
  data,
  onSwitch,
  onSignOut,
}: {
  data: State;
  onSwitch: () => void;
  onSignOut: () => void;
}) {
  const { t } = useI18n();
  const loginHistory = data.history
    .filter((entry) => entry.type === "Login")
    .slice(0, 20);

  return (
    <div className="mx-auto max-w-[1200px]">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">{t("Session control")}</p>
          <h2 className="font-display text-3xl">{t("Login history")}</h2>
          <p className="mt-2 text-sm text-[#687168]">
            Switch staff account, sign out, or review recent sign-in sessions.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onSwitch}
            className="primary-button glass-button-accent"
          >
            <Icon name="user" /> {t("Switch account")}
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="glass-button text-[#dc2626]!"
          >
            <Icon name="logout" /> {t("Sign out")}
          </button>
        </div>
      </div>

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#e2e8f0] p-5 md:px-6">
          <div>
            <h3 className="section-title">{t("Login history")}</h3>
            <p className="mt-1 text-xs text-[#7c847e]">
              Successful staff sessions recorded by the system.
            </p>
          </div>
          <span className="badge">{loginHistory.length} sessions</span>
        </div>
        {loginHistory.length ? (
          <div className="divide-y divide-[#f1f5f9]">
            {loginHistory.map((entry) => (
              <div
                key={entry.id}
                className="flex items-center gap-3 p-4 md:px-6"
              >
                <div className="grid h-10 w-10 place-items-center rounded-full bg-[#f1f5f9] text-xs font-bold text-[#475569]">
                  {(entry.actor || "Staff")
                    .split(" ")
                    .map((part) => part[0])
                    .slice(0, 2)
                    .join("")}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">
                    {entry.title}
                  </div>
                  <div className="mt-0.5 text-xs text-[#94a3b8]">
                    {entry.detail}
                  </div>
                </div>
                <div className="text-right text-[11px] text-[#64748b]">
                  {dateTime(entry.at)}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="grid min-h-72 place-items-center p-8 text-center">
            <div>
              <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-[#f1f5f9] text-[#94a3b8]">
                <Icon name="sessions" />
              </div>
              <p className="text-sm font-semibold">No login history yet</p>
              <p className="mt-1 text-xs text-[#94a3b8]">
                New staff sign-ins will appear here.
              </p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

const PERMISSION_SCREENS: { id: Screen; label: string }[] = [
  { id: "dashboard", label: "Overview" },
  { id: "receiving", label: "Receiving" },
  { id: "inventory", label: "Inventory" },
  { id: "categories", label: "Categories" },
  { id: "cashier", label: "Point of sale" },
  { id: "expenses", label: "Expenses" },
  { id: "merchants", label: "Merchants" },
  { id: "reports", label: "Reports (IFRS & MIS)" },
  { id: "history", label: "Activity history" },
  { id: "staff", label: "Staff management" },
  { id: "hardware", label: "Hardware" },
];

function PermissionChecklist({
  value,
  onChange,
}: {
  value: StaffPermissions;
  onChange: (next: StaffPermissions) => void;
}) {
  function toggleScreen(screenId: Screen) {
    const exists = value.screens.includes(screenId);
    const screens = exists
      ? value.screens.filter((s) => s !== screenId)
      : [...value.screens, screenId];
    onChange({
      ...value,
      screens: Array.from(new Set([...screens, "sessions"])),
    });
  }

  return (
    <div className="space-y-4">
      <div>
        <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#64748b]">
          Allowed screens
        </p>
        <div className="grid grid-cols-2 gap-2">
          {PERMISSION_SCREENS.map((item) => {
            const checked = value.screens.includes(item.id);
            return (
              <label
                key={item.id}
                className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                  checked
                    ? "border-[#2A9D8F] bg-[#e6f4f1] text-[#1F7A6E]"
                    : "border-[#e2e8f0] bg-[#f8fafc] text-[#475569]"
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleScreen(item.id)}
                />
                <span className="truncate">{item.label}</span>
              </label>
            );
          })}
        </div>
      </div>

      <div>
        <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#64748b]">
          Sensitive controls
        </p>
        <div className="space-y-2">
          {[
            {
              key: "viewFinancials" as const,
              label: "View buying costs, profit & balances",
            },
            { key: "editPrices" as const, label: "Edit selling prices" },
            {
              key: "manageExpenses" as const,
              label: "Approve & delete expenses",
            },
            {
              key: "highDiscount" as const,
              label: "Apply discounts over 10%",
            },
          ].map((ctrl) => (
            <label
              key={ctrl.key}
              className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3 py-2 text-xs font-medium text-[#334155]"
            >
              <input
                type="checkbox"
                checked={value[ctrl.key]}
                onChange={(e) =>
                  onChange({ ...value, [ctrl.key]: e.target.checked })
                }
              />
              <span>{ctrl.label}</span>
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}

function StaffAccounts({
  data,
  role,
  onData,
  notify,
}: {
  data: State;
  role: Role;
  onData: (data: State) => void;
  notify: (message: string) => void;
}) {
  const { t } = useI18n();
  const [form, setForm] = useState({
    name: "",
    email: "",
    role: "cashier" as Role,
  });
  const [newPerms, setNewPerms] = useState<StaffPermissions>(() =>
    defaultPermissionsForRole("cashier"),
  );
  const [saving, setSaving] = useState(false);
  const [credentials, setCredentials] = useState<{
    username: string;
    temporaryPin: string;
  } | null>(null);
  const [editingMember, setEditingMember] = useState<StaffMember | null>(null);
  const [editPerms, setEditPerms] = useState<StaffPermissions>(() =>
    defaultPermissionsForRole("cashier"),
  );
  const [updatingAccess, setUpdatingAccess] = useState(false);

  async function createAccount(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const result = await request("/staff", role, {
        method: "POST",
        body: JSON.stringify({ ...form, permissions: newPerms }),
      });
      onData(result.state);
      setCredentials(result.credentials);
      setForm({ name: "", email: "", role: "cashier" });
      setNewPerms(defaultPermissionsForRole("cashier"));
      notify("Staff account created");
    } catch (error) {
      notify((error as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function saveMemberAccess(event: FormEvent) {
    event.preventDefault();
    if (!editingMember) return;
    setUpdatingAccess(true);
    try {
      const result = await request(
        `/staff/${editingMember.id}/permissions`,
        role,
        {
          method: "PUT",
          body: JSON.stringify({ permissions: editPerms }),
        },
      );
      onData(result.state);
      setEditingMember(null);
      notify(`${editingMember.name} access updated`);
    } catch (error) {
      notify((error as Error).message);
    } finally {
      setUpdatingAccess(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1300px]">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">{t("Owner controls")}</p>
          <h2 className="font-display text-3xl">{t("Staff accounts")}</h2>
          <p className="mt-2 text-sm text-[#687168]">
            Create accounts and customize exactly which screens and controls
            each person can access.
          </p>
        </div>
        <div className="rounded-xl border border-[#2A9D8F]/30 bg-[#e6f4f1] px-4 py-2.5 text-xs font-semibold text-[#1F7A6E]">
          {data.staff.filter((member) => member.status === "active").length}{" "}
          active accounts
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_420px]">
        <section className="card overflow-hidden">
          <div className="border-b border-[#e2e8f0] p-5 md:px-6">
            <h3 className="section-title">Your team</h3>
            <p className="mt-1 text-xs text-[#7c847e]">
              Click Edit access on any staff member to update their permissions.
            </p>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Team member</th>
                  <th>Role</th>
                  <th>Access</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.staff.map((member) => {
                  const memberPerms = normalizePermissions(
                    member.role,
                    member.permissions,
                  );
                  return (
                    <tr key={member.id}>
                      <td>
                        <div className="flex items-center gap-3">
                          <div className="grid h-9 w-9 place-items-center rounded-full bg-[#e2e8f0] text-xs font-bold text-[#334155]">
                            {member.name
                              .split(" ")
                              .map((part) => part[0])
                              .slice(0, 2)
                              .join("")}
                          </div>
                          <div>
                            <div className="font-semibold text-[#0f172a]">
                              {member.name}
                            </div>
                            <div className="text-xs text-[#8a918b]">
                              @{member.username}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span
                          className={`badge ${member.role === "manager" ? "purple" : member.role === "owner" ? "success" : ""}`}
                        >
                          {member.role}
                        </span>
                      </td>
                      <td className="text-xs text-[#64748b]">
                        {member.role === "owner"
                          ? "Full access"
                          : `${memberPerms.screens.length} screens`}
                      </td>
                      <td>
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-medium ${member.status === "active" ? "text-[#1F7A6E]" : "text-[#a16207]"}`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${member.status === "active" ? "bg-[#2A9D8F]" : "bg-[#eab308]"}`}
                          />
                          {member.status === "active"
                            ? "Active"
                            : "Invite pending"}
                        </span>
                      </td>
                      <td className="text-right">
                        {member.role !== "owner" && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMember(member);
                              setEditPerms(memberPerms);
                            }}
                            className="rounded-lg border border-[#e2e8f0] px-2.5 py-1.5 text-[11px] font-semibold text-[#334155] hover:border-[#2A9D8F] hover:text-[#1F7A6E]"
                          >
                            Edit access
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <form onSubmit={createAccount} className="card h-fit p-5 md:p-6">
          <div className="mb-5 flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-xl bg-[#e6f4f1] text-[#1F7A6E]">
              <Icon name="staff" />
            </div>
            <div>
              <h3 className="section-title">{t("Create an account")}</h3>
              <p className="mt-1 text-xs text-[#7c847e]">
                Pick a role preset, then customize checkboxes below.
              </p>
            </div>
          </div>
          <div className="space-y-4">
            <label className="field-label">
              Staff name
              <input
                value={form.name}
                onChange={(event) =>
                  setForm({ ...form, name: event.target.value })
                }
                placeholder="e.g. Jordan Lee"
                required
              />
            </label>
            <label className="field-label">
              Email address
              <input
                type="email"
                value={form.email}
                onChange={(event) =>
                  setForm({ ...form, email: event.target.value })
                }
                placeholder="staff@example.com"
                required
              />
            </label>
            <label className="field-label">
              Role preset
              <select
                value={form.role}
                onChange={(event) => {
                  const nextRole = event.target.value as Role;
                  setForm({ ...form, role: nextRole });
                  setNewPerms(defaultPermissionsForRole(nextRole));
                }}
              >
                <option value="cashier">Cashier — checkout preset</option>
                <option value="manager">Manager — full access preset</option>
              </select>
            </label>

            <PermissionChecklist value={newPerms} onChange={setNewPerms} />
          </div>
          <div className="mt-5 rounded-xl bg-[#f8fafc] p-3.5 text-[11px] leading-relaxed text-[#64748b]">
            A temporary password will be generated once. Give it directly to the
            staff member so they can sign in.
          </div>
          <button
            disabled={saving}
            className="primary-button glass-button-accent mt-5 w-full justify-center"
          >
            {saving ? (
              "Creating account…"
            ) : (
              <>
                <Icon name="plus" /> {t("Create staff account")}
              </>
            )}
          </button>
        </form>
      </div>

      {editingMember && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-[#0f172a]/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={saveMemberAccess}
            className="my-6 w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl"
          >
            <div className="mb-5 flex items-start justify-between">
              <div>
                <p className="eyebrow">Custom access</p>
                <h3 className="font-display text-2xl">{editingMember.name}</h3>
                <p className="mt-1 text-xs text-[#64748b]">
                  @{editingMember.username} · {editingMember.role}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="icon-button text-lg"
                aria-label="Close"
              >
                ×
              </button>
            </div>

            <PermissionChecklist value={editPerms} onChange={setEditPerms} />

            <div className="mt-6 flex gap-2">
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="glass-button flex-1 justify-center"
              >
                Cancel
              </button>
              <button
                disabled={updatingAccess}
                className="primary-button glass-button-accent flex-1 justify-center"
              >
                {updatingAccess ? "Saving…" : "Save access"}
              </button>
            </div>
          </form>
        </div>
      )}

      {credentials && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-[#0f172a]/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-full bg-[#e6f4f1] text-[#1F7A6E]">
              <Icon name="check" size={24} />
            </div>
            <h3 className="text-center font-display text-2xl">Account ready</h3>
            <p className="mx-auto mt-2 max-w-xs text-center text-sm leading-relaxed text-[#64748b]">
              Share these sign-in details securely. The temporary password is
              only shown now.
            </p>
            <div className="my-5 space-y-3">
              <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-4">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#94a3b8]">
                  Email
                </p>
                <p className="mt-1 font-semibold">{credentials.username}</p>
              </div>
              <div className="rounded-xl border border-[#2A9D8F]/30 bg-[#e6f4f1] p-4">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#2A9D8F]">
                  Temporary password
                </p>
                <p className="mt-1 font-mono text-lg font-bold tracking-wider text-[#1F7A6E]">
                  {credentials.temporaryPin}
                </p>
              </div>
            </div>
            <button
              onClick={() => setCredentials(null)}
              className="primary-button glass-button-accent w-full justify-center"
            >
              I saved the details
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
