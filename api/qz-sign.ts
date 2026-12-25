declare module "qz-tray" {
  export interface QzConfigOptions {
    encoding?: string;
    copies?: number;
    size?: { width: number; height: number } | null;
    units?: string;
    margins?:
      | number
      | { top: number; right: number; bottom: number; left: number };
    [key: string]: unknown;
  }

  export interface QzRawData {
    type: "raw";
    format?: "plain" | "hex" | "base64" | "file" | "command";
    data: string;
    [key: string]: unknown;
  }

  export type QzPrintItem = string | QzRawData | Record<string, unknown>;

  const qz: {
    websocket: {
      isActive(): boolean;
      connect(options?: {
        retries?: number;
        delay?: number;
        [key: string]: unknown;
      }): Promise<void>;
      disconnect(): Promise<void>;
    };
    printers: {
      find(query?: string): Promise<string | string[]>;
      getDefault(): Promise<string>;
    };
    configs: {
      create(
        printer: string | null | { name?: string },
        options?: QzConfigOptions,
      ): Record<string, unknown>;
    };
    print(config: unknown, data: QzPrintItem[]): Promise<void>;
    security: {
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
  };

  export default qz;
}
