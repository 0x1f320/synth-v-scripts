const PAGE = 4096;

function page(number, flags, nodes) {
  const bytes = Buffer.alloc(PAGE);
  bytes.writeBigUInt64LE(BigInt(number), 0);
  bytes.writeUInt16LE(flags, 10);
  bytes.writeUInt16LE(16 + nodes.length * 2, 12);
  let end = PAGE;
  nodes.forEach((node, i) => {
    end -= node.length + (node.length % 2);
    node.copy(bytes, end);
    bytes.writeUInt16LE(end, 16 + i * 2);
  });
  bytes.writeUInt16LE(end, 14);
  return bytes;
}

function node(low, flags, key, data = Buffer.alloc(0)) {
  const header = Buffer.alloc(8);
  header.writeUInt32LE(low, 0);
  header.writeUInt16LE(flags, 4);
  header.writeUInt16LE(key.length, 6);
  return Buffer.concat([header, Buffer.from(key), data]);
}

function meta(number, root, transaction) {
  const bytes = page(number, 8, []);
  bytes.writeUInt32LE(0xbeefc0de, 16);
  bytes.writeUInt32LE(PAGE, 40);
  bytes.writeBigUInt64LE(root, 128);
  bytes.writeBigUInt64LE(BigInt(transaction), 144);
  return bytes;
}

/** Builds an LMDB file with one leaf page per group of entries, as a one-character-per-byte string. */
export function lmdbFile(leaves) {
  const pages = [];
  const overflow = [];
  const firstOverflow = 3 + leaves.length;
  leaves.forEach((entries, i) => {
    pages.push(page(3 + i, 2, entries.map(([key, value]) => {
      const data = Buffer.from(value);
      if (data.length < 1000) return node(data.length, 0, key, data);
      const pointer = Buffer.alloc(8);
      pointer.writeBigUInt64LE(BigInt(firstOverflow + overflow.length), 0);
      const large = Buffer.alloc(PAGE);
      data.copy(large, 16);
      overflow.push(large);
      return node(data.length, 1, key, pointer);
    })));
  });
  const branch = page(2, 1, leaves.map(([[key]], i) => node(3 + i, 0, i === 0 ? "" : key)));
  // The first meta page is outdated and points to an empty tree.
  return Buffer.concat([meta(0, 0xffffffffffffffffn, 1), meta(1, 2n, 2), branch, ...pages, ...overflow]).toString("latin1");
}
