import qz from "qz-tray";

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
  items: { name: string; quantity: number; price: number }[];
};

export type LabelData = {
  name: string;
  barcode: string;
  price: number;
  size?: string;
  color?: string;
};

const storageKey = "debre-mewi-hardware";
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

export async function connectHardware() {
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

function escPosReceipt(
  receipt: ReceiptData,
  settings: HardwareSettings,
  openDrawer: boolean,
) {
  const discountAmount = Math.max(0, receipt.subtotal - receipt.total);
  const vatIncluded =
    settings.showVat && settings.vatRate > 0
      ? receipt.total - receipt.total / (1 + settings.vatRate / 100)
      : 0;
  const totalUnits = receipt.items.reduce((sum, i) => sum + i.quantity, 0);

  const lines = [
    "\x1B\x40", // Initialize printer
    "\x1B\x61\x01", // Center align
    "\x1B\x45\x01", // Bold ON
    "\x1D\x21\x11", // Double width & height
    `${settings.shopName || "DEBRE MEWI"}\n`,
    "\x1D\x21\x00", // Normal size
    "\x1B\x45\x00", // Bold OFF
    ...(settings.shopAddress ? [`${settings.shopAddress}\n`] : []),
    ...(settings.shopPhone ? [`Tel: ${settings.shopPhone}\n`] : []),
    ...(settings.trn ? [`TRN: ${settings.trn}\n`] : []),
    `${settings.showVat ? "TAX INVOICE" : "SALES RECEIPT"}\n`,
    "\x1B\x61\x00", // Left align
    "==========================================\n",
    receiptLine("Receipt:", receipt.id),
    receiptLine("Date:", formatReceiptDate(receipt.at)),
    receiptLine("Cashier:", receipt.cashier),
    receiptLine("Payment:", receipt.method),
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
  const vatIncluded =
    settings.showVat && settings.vatRate > 0
      ? receipt.total - receipt.total / (1 + settings.vatRate / 100)
      : 0;
  const totalUnits = receipt.items.reduce((sum, i) => sum + i.quantity, 0);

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
  <title>Receipt ${receipt.id}</title>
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
    <div class="shop">${settings.shopName || "DEBRE MEWI"}</div>
    ${settings.shopAddress ? `<div>${settings.shopAddress}</div>` : ""}
    ${settings.shopPhone ? `<div>Tel: ${settings.shopPhone}</div>` : ""}
    ${settings.trn ? `<div>TRN: ${settings.trn}</div>` : ""}
    <div class="title">${settings.showVat ? "TAX INVOICE" : "SALES RECEIPT"}</div>
  </div>
  <div class="double"></div>
  <div class="row"><span>Receipt:</span><span>${receipt.id}</span></div>
  <div class="row"><span>Date:</span><span>${formatReceiptDate(receipt.at)}</span></div>
  <div class="row"><span>Cashier:</span><span>${receipt.cashier}</span></div>
  <div class="row"><span>Payment:</span><span>${receipt.method}</span></div>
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
      ? `<div class="row"><span>VAT (${settings.vatRate}% incl.):</span><span class="amt">AED ${vatIncluded.toFixed(2)}</span></div>`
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
    `${settings.shopName || "DEBRE MEWI"}\n`,
    "\x1D\x21\x00",
    "\x1B\x45\x00",
    "DAILY SALES SUMMARY\n",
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
    <div class="shop">${settings.shopName || "DEBRE MEWI"}</div>
    <div class="title">DAILY SALES SUMMARY</div>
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
  link.download = `debre-mewi-sales-${dateLabel.replace(/[^a-zA-Z0-9-]/g, "_")}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}