import qz from "qz-tray";
import type { ZReport } from "./api";

export type HardwareSettings = {
  receiptPrinter: string;
  labelPrinter: string;
  autoPrintReceipt: boolean;
  autoOpenDrawer: boolean;
  labelWidthMm: number;
  labelHeightMm: number;
  shopName: string;
  shopAddress: string;
  shopPhone: string;
  trn: string;
  showVat: boolean;
  vatRate: number;
  receiptFooter: string;
};

export type ReceiptData = {
  id: string;
  at: string;
  cashier: string;
  method: string;
  subtotal: number;
  discount: number;
  total: number;
  vatAmount?: number;
  customerName?: string;
  customerAddress?: string;
  customerTrn?: string;
  items: { name: string; quantity: number; price: number }[];
};

export type LabelData = {
  name: string;
  barcode: string;
  price: number;
  size?: string;
  color?: string;
};

type QzSecurity = {
  setCertificatePromise(
    handler: (
      resolve: (certificate: string) => void,
      reject: (error?: unknown) => void,
    ) => void,
  ): void;
  setSignatureAlgorithm(algorithm: string): void;
  setSignaturePromise(
    handler: (
      toSign: string,
    ) => (
      resolve: (signature: string) => void,
      reject: (error?: unknown) => void,
    ) => void,
  ): void;
};

const storageKey = "mewi-trading-hardware";
const DRAWER_KICK_HEX = "1B700019FA1B700119FA";

export const defaultHardwareSettings: HardwareSettings = {
  receiptPrinter: "",
  labelPrinter: "",
  autoPrintReceipt: true,
  autoOpenDrawer: true,
  labelWidthMm: 50,
  labelHeightMm: 30,
  shopName: "Mewi General Trading LLC",
  shopAddress: "K.M Trading Building, Dubai",
  shopPhone: "+971556656850",
  trn: "",
  showVat: false,
  vatRate: 5,
  receiptFooter: "",
};

export function loadHardwareSettings(): HardwareSettings {
  try {
    return {
      ...defaultHardwareSettings,
      ...JSON.parse(localStorage.getItem(storageKey) || "{}"),
    };
  } catch {
    return defaultHardwareSettings;
  }
}

export function saveHardwareSettings(settings: HardwareSettings) {
  localStorage.setItem(storageKey, JSON.stringify(settings));
}

export function hardwareConnected() {
  return qz.websocket.isActive();
}

let securityConfigured = false;

function configureQzSecurity() {
  if (securityConfigured) return;
  securityConfigured = true;

  const security = (qz as typeof qz & { security: QzSecurity }).security;

  security.setCertificatePromise((resolve, reject) => {
    fetch("/digital-certificate.txt", {
      cache: "no-store",
      headers: { "Content-Type": "text/plain" },
    })
      .then((res) => {
        if (!res.ok) throw new Error(res.statusText || "Certificate not found");
        return res.text();
      })
      .then((text) => {
        if (!text.includes("BEGIN CERTIFICATE")) {
          throw new Error("digital-certificate.txt is missing or invalid");
        }
        resolve(text);
      })
      .catch(reject);
  });

  security.setSignatureAlgorithm("SHA512"); // For QZ Tray 2.1+

  security.setSignaturePromise((toSign) => (resolve, reject) => {
    fetch("/api/qz-sign", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ request: toSign }),
    })
      .then((res) => {
        if (!res.ok) throw new Error(res.statusText || "Signing failed");
        return res.text();
      })
      .then((sig) => resolve(sig.trim()))
      .catch(reject);
  });
}

export async function connectHardware() {
  configureQzSecurity();
  if (!qz.websocket.isActive()) {
    await qz.websocket.connect({ retries: 2, delay: 1 });
  }
  const found = await qz.printers.find();
  return Array.isArray(found) ? found : [found];
}

export async function disconnectHardware() {
  if (qz.websocket.isActive()) await qz.websocket.disconnect();
}

export async function autoConnectHardware() {
  const found = await connectHardware();
  const current = loadHardwareSettings();
  const next: HardwareSettings = {
    ...current,
    receiptPrinter:
      current.receiptPrinter ||
      found.find((name) =>
        /generic|text only|receipt|pos|ipr|ice|80/i.test(name),
      ) ||
      "",
    labelPrinter:
      current.labelPrinter ||
      found.find((name) => /zebra|zd220|label/i.test(name)) ||
      "",
  };
  saveHardwareSettings(next);
  return { printers: found, settings: next };
}

function receiptLine(left: string, right = "", width = 42) {
  const safeLeft = left.slice(0, Math.max(1, width - right.length - 1));
  return `${safeLeft}${" ".repeat(Math.max(1, width - safeLeft.length - right.length))}${right}\n`;
}

function printerMoney(value: number) {
  const sign = value < 0 ? "-" : "";
  return `${sign}AED ${Math.abs(value).toFixed(2)}`;
}

function formatReceiptDate(iso: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function resolveReceiptVat(receipt: ReceiptData, settings: HardwareSettings) {
  if (!settings.showVat || settings.vatRate <= 0) return 0;
  if (receipt.vatAmount && receipt.vatAmount > 0) return receipt.vatAmount;
  return receipt.total - receipt.total / (1 + settings.vatRate / 100);
}

function escPosReceipt(
  receipt: ReceiptData,
  settings: HardwareSettings,
  openDrawer: boolean,
) {
  const discountAmount = Math.max(0, receipt.subtotal - receipt.total);
  const vatIncluded = resolveReceiptVat(receipt, settings);
  const taxableExVat = receipt.total - vatIncluded;
  const totalUnits = receipt.items.reduce((sum, i) => sum + i.quantity, 0);
  const docTitle = settings.showVat
    ? receipt.customerTrn
      ? "FULL TAX INVOICE"
      : "TAX INVOICE"
    : "SALES RECEIPT";

  const lines = [
    "\x1B\x40", // Initialize printer
    "\x1B\x61\x01", // Center align
    "\x1B\x45\x01", // Bold ON
    "\x1D\x21\x11", // Double width & height
    `${settings.shopName || "MEWI GENERAL TRADING LLC"}\n`,
    "\x1D\x21\x00", // Normal size
    "\x1B\x45\x00", // Bold OFF
    ...(settings.shopAddress ? [`${settings.shopAddress}\n`] : []),
    ...(settings.shopPhone ? [`Tel: ${settings.shopPhone}\n`] : []),
    ...(settings.trn ? [`TRN: ${settings.trn}\n`] : []),
    `${docTitle}\n`,
    "\x1B\x61\x00", // Left align
    "==========================================\n",
    receiptLine("Invoice #:", receipt.id),
    receiptLine("Date:", formatReceiptDate(receipt.at)),
    receiptLine("Cashier:", receipt.cashier),
    receiptLine("Payment:", receipt.method),
    ...(receipt.customerName || receipt.customerTrn
      ? [
          "------------------------------------------\n",
          "BILL TO (CUSTOMER):\n",
          ...(receipt.customerName
            ? [`${receipt.customerName.slice(0, 42)}\n`]
            : []),
          ...(receipt.customerAddress
            ? [`${receipt.customerAddress.slice(0, 42)}\n`]
            : []),
          ...(receipt.customerTrn
            ? [`Customer TRN: ${receipt.customerTrn}\n`]
            : []),
        ]
      : []),
    "------------------------------------------\n",
    receiptLine("ITEM", "TOTAL"),
    "------------------------------------------\n",
    ...receipt.items.flatMap((item) => [
      `${item.name.slice(0, 42)}\n`,
      receiptLine(
        `  ${item.quantity} x ${item.price.toFixed(2)}`,
        printerMoney(item.quantity * item.price),
      ),
    ]),
    "------------------------------------------\n",
    receiptLine("Items:", `${totalUnits}`),
    receiptLine("Subtotal:", printerMoney(receipt.subtotal)),
    ...(discountAmount > 0
      ? [
          receiptLine(
            `Discount (${receipt.discount}%):`,
            printerMoney(-discountAmount),
          ),
        ]
      : []),
    ...(settings.showVat
      ? [
          receiptLine("Taxable (Ex-VAT):", printerMoney(taxableExVat)),
          receiptLine(
            `VAT (${settings.vatRate}% incl.):`,
            printerMoney(vatIncluded),
          ),
        ]
      : []),
    "==========================================\n",
    "\x1B\x45\x01", // Bold ON
    "\x1D\x21\x01", // Double height
    receiptLine("TOTAL:", printerMoney(receipt.total)),
    "\x1D\x21\x00", // Normal size
    "\x1B\x45\x00", // Bold OFF
    "==========================================\n\n",
    "\x1B\x61\x01", // Center align
    "Thank you for shopping with us!\n",
    ...(settings.receiptFooter ? [`${settings.receiptFooter}\n`] : []),
    "\n\n\n",
    ...(openDrawer
      ? [
          {
            type: "raw" as const,
            format: "hex" as const,
            data: DRAWER_KICK_HEX,
          },
        ]
      : []),
    "\x1D\x56\x41\x03", // Partial cut
  ];
  return lines;
}

export function printBrowserReceipt(
  receipt: ReceiptData,
  settings = loadHardwareSettings(),
) {
  const win = window.open("", "_blank", "width=360,height=640");
  if (!win) {
    window.print();
    return;
  }

  const discountAmount = Math.max(0, receipt.subtotal - receipt.total);
  const vatIncluded = resolveReceiptVat(receipt, settings);
  const taxableExVat = receipt.total - vatIncluded;
  const totalUnits = receipt.items.reduce((sum, i) => sum + i.quantity, 0);
  const docTitle = settings.showVat
    ? receipt.customerTrn
      ? "FULL TAX INVOICE"
      : "TAX INVOICE"
    : "SALES RECEIPT";

  const itemsHtml = receipt.items
    .map(
      (item) => `
      <div class="item">
        <div class="item-name">${item.name}</div>
        <div class="row muted">
          <span>${item.quantity} &times; ${item.price.toFixed(2)}</span>
          <span class="amt">AED ${(item.quantity * item.price).toFixed(2)}</span>
        </div>
      </div>`,
    )
    .join("");

  win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Invoice ${receipt.id}</title>
  <style>
    @page { size: 80mm auto; margin: 0; }
    * { box-sizing: border-box; }
    body {
      width: 76mm;
      margin: 0 auto;
      padding: 6mm 3mm;
      font-family: "Courier New", Courier, monospace;
      font-size: 12px;
      color: #000;
      line-height: 1.4;
    }
    .center { text-align: center; }
    .shop { font-size: 18px; font-weight: 700; letter-spacing: 1px; }
    .title { font-weight: 700; margin-top: 4px; }
    .line { border-top: 1px dashed #000; margin: 8px 0; }
    .double { border-top: 2px solid #000; margin: 8px 0; }
    .row { display: flex; justify-content: space-between; gap: 8px; }
    .item { margin-bottom: 6px; }
    .item-name { font-weight: 700; }
    .muted { font-size: 11px; }
    .amt { white-space: nowrap; }
    .total { font-size: 16px; font-weight: 700; }
    .footer { margin-top: 12px; font-size: 11px; white-space: pre-line; }
  </style>
</head>
<body>
  <div class="center">
    <div class="shop">${settings.shopName || "MEWI GENERAL TRADING LLC"}</div>
    ${settings.shopAddress ? `<div>${settings.shopAddress}</div>` : ""}
    ${settings.shopPhone ? `<div>Tel: ${settings.shopPhone}</div>` : ""}
    ${settings.trn ? `<div>TRN: ${settings.trn}</div>` : ""}
    <div class="title">${docTitle}</div>
  </div>
  <div class="double"></div>
  <div class="row"><span>Invoice #:</span><span>${receipt.id}</span></div>
  <div class="row"><span>Date:</span><span>${formatReceiptDate(receipt.at)}</span></div>
  <div class="row"><span>Cashier:</span><span>${receipt.cashier}</span></div>
  <div class="row"><span>Payment:</span><span>${receipt.method}</span></div>
  ${
    receipt.customerName || receipt.customerTrn
      ? `<div class="line"></div>
         <div class="muted">
           <div><strong>BILL TO:</strong></div>
           ${receipt.customerName ? `<div>${receipt.customerName}</div>` : ""}
           ${receipt.customerAddress ? `<div>${receipt.customerAddress}</div>` : ""}
           ${receipt.customerTrn ? `<div><strong>Customer TRN:</strong> ${receipt.customerTrn}</div>` : ""}
         </div>`
      : ""
  }
  <div class="line"></div>
  ${itemsHtml}
  <div class="line"></div>
  <div class="row"><span>Items:</span><span>${totalUnits}</span></div>
  <div class="row"><span>Subtotal:</span><span class="amt">AED ${receipt.subtotal.toFixed(2)}</span></div>
  ${
    discountAmount > 0
      ? `<div class="row"><span>Discount (${receipt.discount}%):</span><span class="amt">-AED ${discountAmount.toFixed(2)}</span></div>`
      : ""
  }
  ${
    settings.showVat
      ? `<div class="row"><span>Taxable (Ex-VAT):</span><span class="amt">AED ${taxableExVat.toFixed(2)}</span></div>
         <div class="row"><span>VAT (${settings.vatRate}% incl.):</span><span class="amt">AED ${vatIncluded.toFixed(2)}</span></div>`
      : ""
  }
  <div class="double"></div>
  <div class="row total"><span>TOTAL:</span><span class="amt">AED ${receipt.total.toFixed(2)}</span></div>
  <div class="double"></div>
  <div class="center footer">
    <strong>Thank you for shopping with us!</strong>
    ${settings.receiptFooter ? `\n${settings.receiptFooter}` : ""}
  </div>
  <script>
    window.onload = function () {
      window.focus();
      window.print();
      setTimeout(function () { window.close(); }, 300);
    };
  </script>
</body>
</html>`);
  win.document.close();
}

export async function printReceipt(
  receipt: ReceiptData,
  settings = loadHardwareSettings(),
  openDrawer = false,
) {
  let active = settings;
  if (!active.receiptPrinter) {
    const detected = await autoConnectHardware();
    active = detected.settings;
  } else {
    await connectHardware();
  }
  if (!active.receiptPrinter)
    throw new Error("Choose a receipt printer in Hardware");
  const config = qz.configs.create(active.receiptPrinter, {
    encoding: "UTF-8",
    copies: 1,
  });
  await qz.print(
    config,
    escPosReceipt(receipt, active, openDrawer && active.autoOpenDrawer),
  );
}

export async function openCashDrawer(settings = loadHardwareSettings()) {
  let active = settings;
  if (!active.receiptPrinter) {
    const detected = await autoConnectHardware();
    active = detected.settings;
  } else {
    await connectHardware();
  }
  if (!active.receiptPrinter)
    throw new Error("Choose a receipt printer in Hardware");
  const config = qz.configs.create(active.receiptPrinter);
  await qz.print(config, [
    { type: "raw", format: "hex", data: DRAWER_KICK_HEX },
  ]);
}

function zplSafe(value: string) {
  return value.replace(/[\^~]/g, " ").slice(0, 40);
}

function labelZpl(label: LabelData, settings: HardwareSettings) {
  const width = Math.round((settings.labelWidthMm / 25.4) * 203);
  const height = Math.round((settings.labelHeightMm / 25.4) * 203);
  const detail = [label.size, label.color].filter(Boolean).join(" / ");

  const shopY = 12;
  const nameY = 34;
  const detailY = 62;
  const barcodeY = detail ? 84 : 64;
  const priceY = barcodeY + 74;

  return `^XA
^LH0,0
^PW${width}
^LL${height}
^CI28
^FO24,${shopY}^A0N,18,18^FD${zplSafe(settings.shopName || "Mewi General Trading LLC")}^FS
^FO24,${nameY}^A0N,24,24^FD${zplSafe(label.name)}^FS
${detail ? `^FO24,${detailY}^A0N,18,18^FD${zplSafe(detail)}^FS` : ""}
^FO24,${barcodeY}^BY2,2,50^BCN,50,Y,N,N^FD${zplSafe(label.barcode)}^FS
^FO24,${priceY}^A0N,28,28^FDAED ${label.price.toFixed(2)}^FS
^XZ`;
}

export async function printProductLabels(
  label: LabelData,
  quantity: number,
  settings = loadHardwareSettings(),
) {
  let active = settings;
  if (!active.labelPrinter) {
    const detected = await autoConnectHardware();
    active = detected.settings;
  } else {
    await connectHardware();
  }
  if (!active.labelPrinter)
    throw new Error("Choose a label printer in Hardware");
  const config = qz.configs.create(active.labelPrinter, {
    copies: Math.max(1, quantity),
  });
  await qz.print(config, [labelZpl(label, active)]);
}

function escPosDailySummary(
  sales: ReceiptData[],
  dateLabel: string,
  settings: HardwareSettings,
) {
  const gross = sales.reduce((sum, s) => sum + s.subtotal, 0);
  const total = sales.reduce((sum, s) => sum + s.total, 0);
  const discounts = Math.max(0, gross - total);
  const cashTotal = sales
    .filter((s) => s.method === "Cash")
    .reduce((sum, s) => sum + s.total, 0);
  const cardTotal = sales
    .filter((s) => s.method !== "Cash")
    .reduce((sum, s) => sum + s.total, 0);
  const totalUnits = sales.reduce(
    (sum, s) => sum + s.items.reduce((n, i) => n + i.quantity, 0),
    0,
  );

  return [
    "\x1B\x40",
    "\x1B\x61\x01",
    "\x1B\x45\x01",
    "\x1D\x21\x11",
    `${settings.shopName || "MEWI GENERAL TRADING LLC"}\n`,
    "\x1D\x21\x00",
    "\x1B\x45\x00",
    "X-REPORT / DAILY SUMMARY\n",
    `${dateLabel}\n`,
    "\x1B\x61\x00",
    "==========================================\n",
    receiptLine("Printed:", formatReceiptDate(new Date().toISOString())),
    receiptLine("Receipts:", `${sales.length}`),
    receiptLine("Items sold:", `${totalUnits}`),
    "------------------------------------------\n",
    receiptLine("Gross sales:", printerMoney(gross)),
    receiptLine("Discounts:", printerMoney(-discounts)),
    receiptLine("Cash sales:", printerMoney(cashTotal)),
    receiptLine("Card sales:", printerMoney(cardTotal)),
    "==========================================\n",
    "\x1B\x45\x01",
    "\x1D\x21\x01",
    receiptLine("NET TOTAL:", printerMoney(total)),
    "\x1D\x21\x00",
    "\x1B\x45\x00",
    "==========================================\n",
    receiptLine("RECEIPT / TIME", "AMOUNT"),
    "------------------------------------------\n",
    ...sales.map((s) => {
      const time = new Date(s.at).toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
      });
      return receiptLine(
        `${s.id} ${time} (${s.method})`,
        printerMoney(s.total),
      );
    }),
    "------------------------------------------\n\n\n",
    "\x1D\x56\x41\x03",
  ];
}

export async function printDailySummary(
  sales: ReceiptData[],
  dateLabel: string,
  settings = loadHardwareSettings(),
) {
  let active = settings;
  if (!active.receiptPrinter) {
    const detected = await autoConnectHardware();
    active = detected.settings;
  } else {
    await connectHardware();
  }
  if (!active.receiptPrinter) {
    throw new Error("Choose a receipt printer in Hardware");
  }
  const config = qz.configs.create(active.receiptPrinter, {
    encoding: "UTF-8",
    copies: 1,
  });
  await qz.print(config, escPosDailySummary(sales, dateLabel, active));
}

export function printBrowserDailySummary(
  sales: ReceiptData[],
  dateLabel: string,
  settings = loadHardwareSettings(),
) {
  const win = window.open("", "_blank", "width=380,height=700");
  if (!win) {
    window.print();
    return;
  }

  const gross = sales.reduce((sum, s) => sum + s.subtotal, 0);
  const total = sales.reduce((sum, s) => sum + s.total, 0);
  const discounts = Math.max(0, gross - total);
  const cashTotal = sales
    .filter((s) => s.method === "Cash")
    .reduce((sum, s) => sum + s.total, 0);
  const cardTotal = sales
    .filter((s) => s.method !== "Cash")
    .reduce((sum, s) => sum + s.total, 0);
  const totalUnits = sales.reduce(
    (sum, s) => sum + s.items.reduce((n, i) => n + i.quantity, 0),
    0,
  );

  const rowsHtml = sales
    .map((s) => {
      const time = new Date(s.at).toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
      });
      return `<div class="row"><span>${s.id} · ${time} (${s.method})</span><span class="amt">AED ${s.total.toFixed(2)}</span></div>`;
    })
    .join("");

  win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Daily Sales - ${dateLabel}</title>
  <style>
    @page { size: 80mm auto; margin: 0; }
    * { box-sizing: border-box; }
    body {
      width: 76mm;
      margin: 0 auto;
      padding: 6mm 3mm;
      font-family: "Courier New", Courier, monospace;
      font-size: 12px;
      color: #000;
      line-height: 1.45;
    }
    .center { text-align: center; }
    .shop { font-size: 18px; font-weight: 700; letter-spacing: 1px; }
    .title { font-weight: 700; margin-top: 4px; }
    .line { border-top: 1px dashed #000; margin: 8px 0; }
    .double { border-top: 2px solid #000; margin: 8px 0; }
    .row { display: flex; justify-content: space-between; gap: 8px; font-size: 11px; }
    .amt { white-space: nowrap; }
    .total { font-size: 15px; font-weight: 700; }
  </style>
</head>
<body>
  <div class="center">
    <div class="shop">${settings.shopName || "MEWI GENERAL TRADING LLC"}</div>
    <div class="title">X-REPORT / DAILY SUMMARY</div>
    <div>${dateLabel}</div>
  </div>
  <div class="double"></div>
  <div class="row"><span>Printed:</span><span>${formatReceiptDate(new Date().toISOString())}</span></div>
  <div class="row"><span>Receipts:</span><span>${sales.length}</span></div>
  <div class="row"><span>Items sold:</span><span>${totalUnits}</span></div>
  <div class="line"></div>
  <div class="row"><span>Gross sales:</span><span class="amt">AED ${gross.toFixed(2)}</span></div>
  <div class="row"><span>Discounts:</span><span class="amt">-AED ${discounts.toFixed(2)}</span></div>
  <div class="row"><span>Cash sales:</span><span class="amt">AED ${cashTotal.toFixed(2)}</span></div>
  <div class="row"><span>Card sales:</span><span class="amt">AED ${cardTotal.toFixed(2)}</span></div>
  <div class="double"></div>
  <div class="row total"><span>NET TOTAL:</span><span class="amt">AED ${total.toFixed(2)}</span></div>
  <div class="double"></div>
  <div class="row"><strong>RECEIPT / TIME</strong><strong>AMOUNT</strong></div>
  <div class="line"></div>
  ${rowsHtml || '<div class="center">No sales recorded</div>'}
  <script>
    window.onload = function () {
      window.focus();
      window.print();
      setTimeout(function () { window.close(); }, 300);
    };
  </script>
</body>
</html>`);
  win.document.close();
}

function escPosZReport(report: ZReport, settings: HardwareSettings) {
  const varianceLabel =
    report.cashVariance === 0
      ? "Variance (Balanced):"
      : report.cashVariance > 0
        ? "Variance (OVER):"
        : "Variance (SHORT):";

  return [
    "\x1B\x40",
    "\x1B\x61\x01",
    "\x1B\x45\x01",
    "\x1D\x21\x11",
    `${settings.shopName || "MEWI GENERAL TRADING LLC"}\n`,
    "\x1D\x21\x00",
    "\x1B\x45\x00",
    ...(settings.shopAddress ? [`${settings.shopAddress}\n`] : []),
    ...(settings.trn ? [`TRN: ${settings.trn}\n`] : []),
    "\x1B\x45\x01",
    "Z-REPORT (END OF DAY)\n",
    `${report.zNumber} · ${report.reportDate}\n`,
    "\x1B\x45\x00",
    "\x1B\x61\x00",
    "==========================================\n",
    receiptLine("Register:", report.registerId),
    receiptLine("Closed by:", report.closedBy),
    receiptLine("Closed at:", formatReceiptDate(report.closedAt)),
    receiptLine("Receipts:", `${report.receiptCount}`),
    ...(report.firstReceipt && report.lastReceipt
      ? [
          receiptLine(
            "Invoice range:",
            `${report.firstReceipt} - ${report.lastReceipt}`,
          ),
        ]
      : []),
    "------------------------------------------\n",
    "SALES & VAT SUMMARY\n",
    receiptLine("Gross sales:", printerMoney(report.grossSales)),
    receiptLine("Discounts:", printerMoney(-report.discounts)),
    receiptLine("Net taxable (Ex-VAT):", printerMoney(report.netTaxable)),
    receiptLine(
      `Output VAT (${settings.vatRate || 5}%):`,
      printerMoney(report.vatCollected),
    ),
    "==========================================\n",
    "\x1B\x45\x01",
    receiptLine("TOTAL SALES (INCL VAT):", printerMoney(report.totalSales)),
    "\x1B\x45\x00",
    "==========================================\n",
    "PAYMENT BREAKDOWN\n",
    receiptLine("Cash sales:", printerMoney(report.cashSales)),
    receiptLine("Card (Bank settlement):", printerMoney(report.cardSales)),
    "------------------------------------------\n",
    "CASH DRAWER RECONCILIATION\n",
    receiptLine("Opening float:", printerMoney(report.openingFloat)),
    receiptLine("+ Cash sales:", printerMoney(report.cashSales)),
    ...(report.cashPaidOut > 0
      ? [receiptLine("- Cash paid out:", printerMoney(-report.cashPaidOut))]
      : []),
    receiptLine("Expected cash:", printerMoney(report.expectedCash)),
    receiptLine("Counted cash:", printerMoney(report.countedCash)),
    "\x1B\x45\x01",
    receiptLine(varianceLabel, printerMoney(report.cashVariance)),
    "\x1B\x45\x00",
    ...(report.notes
      ? [
          "------------------------------------------\n",
          `Notes: ${report.notes}\n`,
        ]
      : []),
    "==========================================\n\n",
    "Manager Sign-off: ________________________\n\n\n",
    "\x1D\x56\x41\x03",
  ];
}

export async function printZReport(
  report: ZReport,
  settings = loadHardwareSettings(),
) {
  let active = settings;
  if (!active.receiptPrinter) {
    const detected = await autoConnectHardware();
    active = detected.settings;
  } else {
    await connectHardware();
  }
  if (!active.receiptPrinter) {
    throw new Error("Choose a receipt printer in Hardware");
  }
  const config = qz.configs.create(active.receiptPrinter, {
    encoding: "UTF-8",
    copies: 1,
  });
  await qz.print(config, escPosZReport(report, active));
}

export function printBrowserZReport(
  report: ZReport,
  settings = loadHardwareSettings(),
) {
  const win = window.open("", "_blank", "width=380,height=740");
  if (!win) {
    window.print();
    return;
  }

  const varianceLabel =
    report.cashVariance === 0
      ? "Variance (Balanced):"
      : report.cashVariance > 0
        ? "Variance (OVER):"
        : "Variance (SHORT):";

  win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Z-Report ${report.zNumber} - ${report.reportDate}</title>
  <style>
    @page { size: 80mm auto; margin: 0; }
    * { box-sizing: border-box; }
    body {
      width: 76mm;
      margin: 0 auto;
      padding: 6mm 3mm;
      font-family: "Courier New", Courier, monospace;
      font-size: 12px;
      color: #000;
      line-height: 1.45;
    }
    .center { text-align: center; }
    .shop { font-size: 17px; font-weight: 700; letter-spacing: 1px; }
    .title { font-weight: 700; margin-top: 4px; }
    .sec { font-weight: 700; font-size: 11px; margin-bottom: 3px; }
    .line { border-top: 1px dashed #000; margin: 8px 0; }
    .double { border-top: 2px solid #000; margin: 8px 0; }
    .row { display: flex; justify-content: space-between; gap: 8px; font-size: 11px; }
    .amt { white-space: nowrap; }
    .total { font-size: 14px; font-weight: 700; }
    .sig { margin-top: 22px; font-size: 11px; }
  </style>
</head>
<body>
  <div class="center">
    <div class="shop">${settings.shopName || "MEWI GENERAL TRADING LLC"}</div>
    ${settings.shopAddress ? `<div>${settings.shopAddress}</div>` : ""}
    ${settings.trn ? `<div>TRN: ${settings.trn}</div>` : ""}
    <div class="title">Z-REPORT (END OF DAY)</div>
    <div><strong>${report.zNumber}</strong> · ${report.reportDate}</div>
  </div>
  <div class="double"></div>
  <div class="row"><span>Register:</span><span>${report.registerId}</span></div>
  <div class="row"><span>Closed by:</span><span>${report.closedBy}</span></div>
  <div class="row"><span>Closed at:</span><span>${formatReceiptDate(report.closedAt)}</span></div>
  <div class="row"><span>Receipts:</span><span>${report.receiptCount}</span></div>
  ${
    report.firstReceipt && report.lastReceipt
      ? `<div class="row"><span>Invoice range:</span><span>${report.firstReceipt} - ${report.lastReceipt}</span></div>`
      : ""
  }
  <div class="line"></div>
  <div class="sec">SALES & VAT SUMMARY</div>
  <div class="row"><span>Gross sales:</span><span class="amt">AED ${report.grossSales.toFixed(2)}</span></div>
  <div class="row"><span>Discounts:</span><span class="amt">-AED ${report.discounts.toFixed(2)}</span></div>
  <div class="row"><span>Net taxable (Ex-VAT):</span><span class="amt">AED ${report.netTaxable.toFixed(2)}</span></div>
  <div class="row"><span>Output VAT (${settings.vatRate || 5}%):</span><span class="amt">AED ${report.vatCollected.toFixed(2)}</span></div>
  <div class="double"></div>
  <div class="row total"><span>TOTAL SALES:</span><span class="amt">AED ${report.totalSales.toFixed(2)}</span></div>
  <div class="double"></div>
  <div class="sec">PAYMENT BREAKDOWN</div>
  <div class="row"><span>Cash sales:</span><span class="amt">AED ${report.cashSales.toFixed(2)}</span></div>
  <div class="row"><span>Card (Bank settlement):</span><span class="amt">AED ${report.cardSales.toFixed(2)}</span></div>
  <div class="line"></div>
  <div class="sec">CASH DRAWER RECONCILIATION</div>
  <div class="row"><span>Opening float:</span><span class="amt">AED ${report.openingFloat.toFixed(2)}</span></div>
  <div class="row"><span>+ Cash sales:</span><span class="amt">AED ${report.cashSales.toFixed(2)}</span></div>
  ${
    report.cashPaidOut > 0
      ? `<div class="row"><span>- Cash paid out:</span><span class="amt">-AED ${report.cashPaidOut.toFixed(2)}</span></div>`
      : ""
  }
  <div class="row"><span>Expected cash:</span><span class="amt">AED ${report.expectedCash.toFixed(2)}</span></div>
  <div class="row"><span>Counted cash:</span><span class="amt">AED ${report.countedCash.toFixed(2)}</span></div>
  <div class="row total"><span>${varianceLabel}</span><span class="amt">${report.cashVariance < 0 ? "-" : ""}AED ${Math.abs(report.cashVariance).toFixed(2)}</span></div>
  ${report.notes ? `<div class="line"></div><div class="row"><span>Notes: ${report.notes}</span></div>` : ""}
  <div class="double"></div>
  <div class="sig">Manager Sign-off: _______________________</div>
  <script>
    window.onload = function () {
      window.focus();
      window.print();
      setTimeout(function () { window.close(); }, 300);
    };
  </script>
</body>
</html>`);
  win.document.close();
}

export function exportSalesToExcel(
  sales: (ReceiptData & { profit?: number })[],
  dateLabel: string,
  includeProfit: boolean,
) {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const headers = [
    "Receipt ID",
    "Date & Time",
    "Cashier",
    "Payment Method",
    "Items",
    "Units",
    "Subtotal (AED)",
    "Discount (%)",
    "Total (AED)",
    ...(includeProfit ? ["Profit (AED)"] : []),
  ];

  const rows = sales.map((s) => {
    const itemsText = s.items
      .map((i) => `${i.quantity}x ${i.name} (${i.price.toFixed(2)})`)
      .join(" | ");
    const units = s.items.reduce((sum, i) => sum + i.quantity, 0);
    return [
      s.id,
      formatReceiptDate(s.at),
      s.cashier,
      s.method,
      itemsText,
      units,
      s.subtotal.toFixed(2),
      s.discount,
      s.total.toFixed(2),
      ...(includeProfit ? [(s.profit || 0).toFixed(2)] : []),
    ]
      .map(esc)
      .join(",");
  });

  const totalSubtotal = sales.reduce((sum, s) => sum + s.subtotal, 0);
  const totalNet = sales.reduce((sum, s) => sum + s.total, 0);
  const totalUnits = sales.reduce(
    (sum, s) => sum + s.items.reduce((n, i) => n + i.quantity, 0),
    0,
  );
  const totalProfit = sales.reduce((sum, s) => sum + (s.profit || 0), 0);

  const summaryRow = [
    "TOTAL",
    dateLabel,
    "",
    "",
    `${sales.length} receipts`,
    totalUnits,
    totalSubtotal.toFixed(2),
    "",
    totalNet.toFixed(2),
    ...(includeProfit ? [totalProfit.toFixed(2)] : []),
  ]
    .map(esc)
    .join(",");

  const csv =
    "\uFEFF" + [headers.map(esc).join(","), ...rows, summaryRow].join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `mewi-trading-sales-${dateLabel.replace(/[^a-zA-Z0-9-]/g, "_")}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
