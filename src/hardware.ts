import qz from "qz-tray";

export type HardwareSettings = {
  receiptPrinter: string;
  labelPrinter: string;
  autoPrintReceipt: boolean;
  autoOpenDrawer: boolean;
  labelWidthMm: number;
  labelHeightMm: number;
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

export const defaultHardwareSettings: HardwareSettings = {
  receiptPrinter: "",
  labelPrinter: "",
  autoPrintReceipt: true,
  autoOpenDrawer: true,
  labelWidthMm: 50,
  labelHeightMm: 30,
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

function receiptLine(left: string, right = "", width = 42) {
  const safeLeft = left.slice(0, Math.max(1, width - right.length - 1));
  return `${safeLeft}${" ".repeat(Math.max(1, width - safeLeft.length - right.length))}${right}\n`;
}

function printerMoney(value: number) {
  return `د.إ ${value.toFixed(2)}`;
}

function escPosReceipt(receipt: ReceiptData, openDrawer: boolean) {
  const lines = [
    "\x1B\x40",
    "\x1B\x61\x01",
    "\x1B\x45\x01",
    "DEBRE MEWI\n",
    "\x1B\x45\x00",
    "Sales receipt\n",
    "\x1B\x61\x00",
    "------------------------------------------\n",
    receiptLine("Receipt", receipt.id),
    receiptLine("Cashier", receipt.cashier),
    receiptLine("Payment", receipt.method),
    receiptLine("Date", new Date(receipt.at).toLocaleString("en-US")),
    "------------------------------------------\n",
    ...receipt.items.flatMap((item) => [
      `${item.name}\n`,
      receiptLine(
        `${item.quantity} x ${printerMoney(item.price)}`,
        printerMoney(item.quantity * item.price),
      ),
    ]),
    "------------------------------------------\n",
    receiptLine("Subtotal", printerMoney(receipt.subtotal)),
    ...(receipt.discount
      ? [
          receiptLine(
            `Discount (${receipt.discount}%)`,
            `-${printerMoney(receipt.subtotal - receipt.total)}`,
          ),
        ]
      : []),
    "\x1B\x45\x01",
    receiptLine("TOTAL", printerMoney(receipt.total)),
    "\x1B\x45\x00",
    "\n",
    "\x1B\x61\x01",
    "Thank you for shopping with us.\n",
    "Debre Mewi\n\n\n",
    ...(openDrawer ? ["\x1B\x70\x00\x19\xFA"] : []),
    "\x1D\x56\x41\x03",
  ];
  return lines;
}

export async function printReceipt(
  receipt: ReceiptData,
  settings = loadHardwareSettings(),
  openDrawer = false,
) {
  if (!settings.receiptPrinter) throw new Error("Choose a receipt printer in Hardware");
  await connectHardware();
  const config = qz.configs.create(settings.receiptPrinter, {
    encoding: "UTF-8",
    copies: 1,
  });
  await qz.print(config, escPosReceipt(receipt, openDrawer && settings.autoOpenDrawer));
}

export async function openCashDrawer(settings = loadHardwareSettings()) {
  if (!settings.receiptPrinter) throw new Error("Choose a receipt printer in Hardware");
  await connectHardware();
  const config = qz.configs.create(settings.receiptPrinter, { encoding: "UTF-8" });
  await qz.print(config, ["\x1B\x70\x00\x19\xFA"]);
}

function zplSafe(value: string) {
  return value.replace(/[\^~]/g, " ").slice(0, 40);
}

function labelZpl(label: LabelData, settings: HardwareSettings) {
  const width = Math.round((settings.labelWidthMm / 25.4) * 203);
  const height = Math.round((settings.labelHeightMm / 25.4) * 203);
  const detail = [label.size, label.color].filter(Boolean).join(" / ");
  const priceX = Math.max(24, width - 184);
  const markX = priceX + 8;
  const amountX = priceX + 42;
  return `^XA
^PW${width}
^LL${height}
^CI28
^FO24,20^A0N,24,24^FDDEBRE MEWI^FS
^FO24,52^A0N,30,30^FD${zplSafe(label.name)}^FS
${detail ? `^FO24,88^A0N,22,22^FD${zplSafe(detail)}^FS` : ""}
^FO24,120^BY2,2,54^BCN,54,Y,N,N^FD${zplSafe(label.barcode)}^FS
^FO${markX},22^GE28,34,3^FS
^FO${markX},22^GB3,34,3^FS
^FO${priceX},32^GB27,3,3^FS
^FO${priceX},43^GB27,3,3^FS
^FO${amountX},22^A0N,36,36^FD${label.price.toFixed(2)}^FS
^XZ`;
}

export async function printProductLabels(
  label: LabelData,
  quantity: number,
  settings = loadHardwareSettings(),
) {
  if (!settings.labelPrinter) throw new Error("Choose a label printer in Hardware");
  await connectHardware();
  const config = qz.configs.create(settings.labelPrinter, {
    copies: Math.max(1, quantity),
  });
  await qz.print(config, [labelZpl(label, settings)]);
}
