declare module "qz-tray" {
  type PrinterConfig = unknown;

  const qz: {
    websocket: {
      connect: (options?: Record<string, unknown>) => Promise<void>;
      disconnect: () => Promise<void>;
      isActive: () => boolean;
    };
    printers: {
      find: (query?: string) => Promise<string[] | string>;
    };
    configs: {
      create: (printer: string, options?: Record<string, unknown>) => PrinterConfig;
    };
    print: (config: PrinterConfig, data: unknown[]) => Promise<void>;
  };

  export default qz;
}
