import net from "node:net";

/**
 * A minimal S7 CPU for tests: TPKT (RFC 1006) + COTP connection request and
 * confirm + S7comm "setup communication", "read var" and "write var" on one
 * data block backed by a Buffer. Only DB areas with byte, word and bit
 * transport sizes are served, and the Merker area (%M) with byte and bit
 * transport sizes; everything else is refused like a CPU does.
 *
 * It is not trusted on its own: the real nodes7 client connecting, reading
 * and writing against it is what shows that it speaks the protocol.
 */

const TPKT_VERSION = 0x03;
const COTP_CR = 0xe0;
const COTP_CC = 0xd0;
const COTP_DT = 0xf0;
const S7_ID = 0x32;
const ROSCTR_JOB = 0x01;
const ROSCTR_ACK_DATA = 0x03;
const FN_SETUP = 0xf0;
const FN_READ = 0x04;
const FN_WRITE = 0x05;
const AREA_DB = 0x84;
const AREA_MERKER = 0x83;
/** Item return codes of a CPU. */
const RC_OK = 0xff;
const RC_ACCESS_DENIED = 0x03;
const RC_OUT_OF_RANGE = 0x05;
const RC_TYPE_NOT_SUPPORTED = 0x06;
const RC_NO_OBJECT = 0x0a;
/** Transport sizes in item requests and data items. */
const TS_BIT = 0x01;
const TS_BYTE = 0x02;
const DATA_TS_BIT = 0x03;
const DATA_TS_BYTE_WORD = 0x04;
/** PDU size an S7-1200 negotiates. */
export const FAKE_PDU_SIZE = 240;

export type FakeS7Options = {
  /** Data block number served; other DBs answer "object does not exist". */
  readonly db: number;
  /** Bytes in the data block. Default 16. */
  readonly size?: number;
  /** Bytes of Merker memory (%M). Default 256. */
  readonly merkerSize?: number;
  /** Rack and slot the CPU sits at; a COTP request for another is refused. */
  readonly rack?: number;
  readonly slot?: number;
};

/** One read or write item as seen on the wire, like a Wireshark row. */
export type FakeS7Access = {
  readonly kind: "read" | "write";
  readonly area: "db" | "merker";
  readonly db: number;
  readonly offset: number;
  readonly bytes: number;
};

export class FakeS7Plc {
  readonly db: number;
  readonly block: Buffer;
  /** Merker memory (%M), byte n is MB n. */
  readonly merker: Buffer;
  readonly accesses: FakeS7Access[] = [];
  /** false = PUT/GET not permitted: every item answers access denied. */
  putGet = true;
  /** true = the CPU accepts TCP and COTP but never answers S7 jobs. */
  mute = false;
  private readonly rack: number;
  private readonly slot: number;
  private readonly sockets = new Set<net.Socket>();
  private server: net.Server | null = null;
  private boundPort = 0;
  connections = 0;

  constructor(options: FakeS7Options) {
    this.db = options.db;
    this.block = Buffer.alloc(options.size ?? 16);
    this.merker = Buffer.alloc(options.merkerSize ?? 256);
    this.rack = options.rack ?? 0;
    this.slot = options.slot ?? 1;
  }

  get port(): number {
    return this.boundPort;
  }

  openConnections(): number {
    return this.sockets.size;
  }

  word(offset: number): number {
    return this.block.readUInt16BE(offset);
  }

  setWord(offset: number, value: number): void {
    this.block.writeUInt16BE(value & 0xffff, offset);
  }

  /** The byte MB<n>; bit m of it is M<n>.<m>. */
  merkerByte(byte: number): number {
    return this.merker[byte]!;
  }

  setMerkerByte(byte: number, value: number): void {
    this.merker[byte] = value & 0xff;
  }

  /** Sets one bit of a Merker byte, like a PLC program writing M<byte>.<bit>. */
  setMerkerBit(byte: number, bit: number, value: boolean): void {
    const mask = 1 << bit;
    this.merker[byte] = value
      ? this.merker[byte]! | mask
      : this.merker[byte]! & ~mask;
  }

  merkerBit(byte: number, bit: number): boolean {
    return ((this.merker[byte]! >> bit) & 1) === 1;
  }

  /** Listens on 127.0.0.1; port 0 picks a free one, the same port restarts. */
  start(port = this.boundPort): Promise<number> {
    const server = net.createServer((socket) => this.accept(socket));
    this.server = server;
    return new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, "127.0.0.1", () => {
        const address = server.address();
        this.boundPort =
          typeof address === "object" && address ? address.port : port;
        resolve(this.boundPort);
      });
    });
  }

  /** Cuts every open connection, as a pulled cable or a CPU restart would. */
  dropClients(): void {
    for (const socket of this.sockets) socket.destroy();
    this.sockets.clear();
  }

  /** Stops accepting first, then cuts the open connections. */
  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    const closed = server
      ? new Promise<void>((r) => server.close(() => r()))
      : Promise.resolve();
    this.dropClients();
    await closed;
  }

  private accept(socket: net.Socket): void {
    this.sockets.add(socket);
    this.connections += 1;
    socket.on("error", () => undefined);
    socket.on("close", () => this.sockets.delete(socket));
    let pending: Buffer = Buffer.alloc(0);
    socket.on("data", (chunk: Buffer) => {
      pending = Buffer.concat([pending, chunk]);
      while (pending.length >= 4) {
        if (pending[0] !== TPKT_VERSION) {
          socket.destroy();
          return;
        }
        const length = pending.readUInt16BE(2);
        if (length < 7 || pending.length < length) break;
        const frame = pending.subarray(0, length);
        pending = pending.subarray(length);
        const reply = this.handle(frame);
        if (reply === "close") {
          socket.destroy();
          return;
        }
        if (reply) socket.write(reply);
      }
    });
  }

  private handle(frame: Buffer): Buffer | "close" | null {
    const pduType = frame[5];
    if (pduType === COTP_CR) return this.connectConfirm(frame);
    if (pduType !== COTP_DT || frame[7] !== S7_ID) return "close";
    if (frame[8] !== ROSCTR_JOB) return "close";
    if (this.mute) return null;
    const fn = frame[17];
    if (fn === FN_SETUP) return this.setupReply(frame);
    if (fn === FN_READ) return this.readReply(frame);
    if (fn === FN_WRITE) return this.writeReply(frame);
    return "close";
  }

  /**
   * COTP CC for a CR whose destination TSAP names our rack and slot
   * (0x01, rack * 32 + slot). Parameters are echoed like a CPU does.
   */
  private connectConfirm(frame: Buffer): Buffer | "close" {
    const tsap = findParam(frame, 0xc2);
    if (!tsap || tsap[1] !== this.rack * 32 + this.slot) return "close";
    const reply = Buffer.from(frame);
    reply[5] = COTP_CC;
    reply.writeUInt16BE(frame.readUInt16BE(8), 6); // dst ref = their src ref
    reply.writeUInt16BE(0x0001, 8); // our src ref
    return reply;
  }

  private setupReply(frame: Buffer): Buffer {
    const params = Buffer.alloc(8);
    params[0] = FN_SETUP;
    params.writeUInt16BE(Math.min(3, frame.readUInt16BE(19)), 2);
    params.writeUInt16BE(Math.min(3, frame.readUInt16BE(21)), 4);
    params.writeUInt16BE(Math.min(FAKE_PDU_SIZE, frame.readUInt16BE(23)), 6);
    return ackData(frame, params, Buffer.alloc(0));
  }

  private readReply(frame: Buffer): Buffer {
    const count = frame[18]!;
    const items: Buffer[] = [];
    for (let i = 0; i < count; i++) {
      const item = parseItem(frame, 19 + i * 12);
      const code = this.check(item);
      if (code !== RC_OK) {
        items.push(Buffer.from([code, 0x00, 0x00, 0x00]));
        continue;
      }
      const memory = this.memoryOf(item);
      this.accesses.push({
        kind: "read",
        area: item.area === AREA_MERKER ? "merker" : "db",
        db: item.db,
        offset: item.byteOffset,
        bytes: item.bytes,
      });
      const data = memory.subarray(
        item.byteOffset,
        item.byteOffset + item.bytes,
      );
      const head = Buffer.alloc(4);
      head[0] = RC_OK;
      head[1] = DATA_TS_BYTE_WORD;
      head.writeUInt16BE(item.bytes * 8, 2);
      const pad = data.length % 2 === 1 && i < count - 1 ? 1 : 0;
      items.push(Buffer.concat([head, data, Buffer.alloc(pad)]));
    }
    return ackData(frame, Buffer.from([FN_READ, count]), Buffer.concat(items));
  }

  private writeReply(frame: Buffer): Buffer {
    const count = frame[18]!;
    let at = 19 + count * 12;
    const codes: number[] = [];
    for (let i = 0; i < count; i++) {
      const item = parseItem(frame, 19 + i * 12);
      const transport = frame[at + 1]!;
      const length = frame.readUInt16BE(at + 2);
      const bytes =
        transport === DATA_TS_BYTE_WORD
          ? length / 8
          : transport === DATA_TS_BIT
            ? 1
            : length;
      const data = frame.subarray(at + 4, at + 4 + bytes);
      at += 4 + bytes + (bytes % 2 === 1 && i < count - 1 ? 1 : 0);
      const code = this.check(item);
      if (code !== RC_OK) {
        codes.push(code);
        continue;
      }
      const memory = this.memoryOf(item);
      this.accesses.push({
        kind: "write",
        area: item.area === AREA_MERKER ? "merker" : "db",
        db: item.db,
        offset: item.byteOffset,
        bytes: item.bytes,
      });
      if (item.transport === TS_BIT) {
        const mask = 1 << item.bit;
        const old = memory[item.byteOffset]!;
        memory[item.byteOffset] = data[0] ? old | mask : old & ~mask;
      } else {
        data.copy(memory, item.byteOffset);
      }
      codes.push(RC_OK);
    }
    return ackData(frame, Buffer.from([FN_WRITE, count]), Buffer.from(codes));
  }

  private check(item: Item): number {
    if (!this.putGet) return RC_ACCESS_DENIED;
    const isMerker = item.area === AREA_MERKER;
    if (!isMerker && (item.area !== AREA_DB || item.db !== this.db)) {
      return RC_NO_OBJECT;
    }
    if (item.transport !== TS_BYTE && item.transport !== TS_BIT) {
      return RC_TYPE_NOT_SUPPORTED;
    }
    if (item.byteOffset + item.bytes > this.memoryOf(item).length) {
      return RC_OUT_OF_RANGE;
    }
    return RC_OK;
  }

  private memoryOf(item: Item): Buffer {
    return item.area === AREA_MERKER ? this.merker : this.block;
  }
}

type Item = {
  readonly transport: number;
  readonly bytes: number;
  readonly db: number;
  readonly area: number;
  readonly byteOffset: number;
  readonly bit: number;
};

/** A 12-byte "any pointer" item: 12 0a 10 TS count db area address(3). */
function parseItem(frame: Buffer, at: number): Item {
  const transport = frame[at + 3]!;
  const count = frame.readUInt16BE(at + 4);
  const bitAddress = frame.readUIntBE(at + 9, 3);
  return {
    transport,
    bytes: transport === TS_BIT ? 1 : count,
    db: frame.readUInt16BE(at + 6),
    area: frame[at + 8]!,
    byteOffset: bitAddress >> 3,
    bit: bitAddress & 7,
  };
}

/** S7 ack_data (ROSCTR 3) for a job, same PDU reference, no error. */
function ackData(job: Buffer, params: Buffer, data: Buffer): Buffer {
  const header = Buffer.alloc(19);
  header[0] = TPKT_VERSION;
  header.writeUInt16BE(19 + params.length + data.length, 2);
  header[4] = 0x02;
  header[5] = COTP_DT;
  header[6] = 0x80;
  header[7] = S7_ID;
  header[8] = ROSCTR_ACK_DATA;
  header.writeUInt16BE(job.readUInt16BE(11), 11);
  header.writeUInt16BE(params.length, 13);
  header.writeUInt16BE(data.length, 15);
  // bytes 17, 18: error class and code = 0
  return Buffer.concat([header, params, data]);
}

/** COTP CR parameters start after the 7 fixed header bytes at offset 11. */
function findParam(frame: Buffer, code: number): Buffer | null {
  let at = 11;
  const end = 5 + frame[4]!;
  while (at + 2 <= end) {
    const len = frame[at + 1]!;
    if (frame[at] === code) return frame.subarray(at + 2, at + 2 + len);
    at += 2 + len;
  }
  return null;
}
