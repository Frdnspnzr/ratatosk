/**
 * Just enough multicast DNS (RFC 6762) to ask who an address belongs to: PTR questions sent
 * from an ordinary port, which responders answer directly ("legacy unicast", section 6.7).
 */

const PTR = 12;
const IN = 1;

export const reverseName = (ip: string) => `${ip.split(".").reverse().join(".")}.in-addr.arpa`;

export function ptrQuery(name: string): Buffer {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(1, 4); // one question
  const labels = name
    .split(".")
    .flatMap((label) => [Buffer.from([label.length]), Buffer.from(label)]);
  const tail = Buffer.alloc(5);
  tail.writeUInt16BE(PTR, 1);
  tail.writeUInt16BE(IN, 3);
  return Buffer.concat([header, ...labels, tail]);
}

/** Reads a (possibly compressed) name; returns it and where the following data starts. */
function readName(message: Buffer, start: number): { name: string; end: number } {
  const labels: string[] = [];
  let offset = start;
  let end: number | undefined;
  // Bounded, so pointers in a circle end.
  for (let jumps = 0; jumps < 128; jumps++) {
    const length = message.readUInt8(offset);
    if (length === 0) return { name: labels.join("."), end: end ?? offset + 1 };
    if ((length & 0xc0) === 0xc0) {
      end ??= offset + 2;
      offset = message.readUInt16BE(offset) & 0x3fff;
    } else {
      labels.push(message.toString("utf8", offset + 1, offset + 1 + length));
      offset += 1 + length;
    }
  }
  throw new Error("name too long");
}

/** The PTR records of a response, as name → target. Anything malformed gives nothing. */
export function ptrAnswers(message: Buffer): Map<string, string> {
  const answers = new Map<string, string>();
  try {
    const questions = message.readUInt16BE(4);
    const records = message.readUInt16BE(6) + message.readUInt16BE(8) + message.readUInt16BE(10);
    let offset = 12;
    for (let i = 0; i < questions; i++) offset = readName(message, offset).end + 4;
    for (let i = 0; i < records; i++) {
      const { name, end } = readName(message, offset);
      const type = message.readUInt16BE(end);
      const length = message.readUInt16BE(end + 8);
      if (type === PTR) answers.set(name.toLowerCase(), readName(message, end + 10).name);
      offset = end + 10 + length;
    }
  } catch {
    // Strangers send this; a broken packet is no reason to fail a scan.
  }
  return answers;
}
