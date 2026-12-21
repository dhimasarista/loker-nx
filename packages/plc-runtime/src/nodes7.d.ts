/**
 * The part of nodes7 0.3.18 (pinned exactly, CommonJS, no types shipped)
 * that s7-client.ts uses, including the per-connection timers it clears.
 */
declare module "nodes7" {
  type Callback = (error?: unknown) => void;

  class NodeS7 {
    constructor(options?: { silent?: boolean; debug?: boolean });
    initiateConnection(
      params: {
        host: string;
        port: number;
        rack: number;
        slot: number;
        timeout: number;
        doNotOptimize?: boolean;
      },
      callback: Callback,
    ): void;
    addItems(items: string | string[]): void;
    removeItems(items?: string | string[]): void;
    readAllItems(
      callback: (anythingBad: boolean, values: Record<string, unknown>) => void,
    ): void;
    /** 0 = queued; 1 = a write is still running and this one was dropped. */
    writeItems(
      items: string | string[],
      values: unknown,
      callback: (anythingBad: boolean) => void,
    ): number;
    connectionCleanup(): void;
    isoConnectionState: number;
    /** Request packets of the last read; each item keeps `errCode`. */
    readPacketArray?: {
      itemList?: readonly {
        areaS7Code?: number;
        offset?: number;
        byteLength?: number;
        errCode?: unknown;
      }[];
    }[];
    connectCallback: unknown;
    readDoneCallback: unknown;
    writeDoneCallback: unknown;
    reconnectTimer: unknown;
    rereadTimer: unknown;
    connectTimeout: unknown;
    PDUTimeout: unknown;
    resetTimeout: unknown;
    dropConnectionTimer: unknown;
  }

  export default NodeS7;
}
