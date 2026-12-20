/**
 * Pure IPv4 math. No DOM, no React: every function here is deterministic and
 * unit-tested in ipv4.test.ts.
 *
 * Addresses are handled as unsigned 32-bit integers stored in JS numbers
 * (0 .. 4_294_967_295). Bitwise ops in JS are signed 32-bit, so results are
 * always normalised with `>>> 0`.
 */

export class IpError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IpError';
  }
}

export const MAX_IPV4 = 0xffffffff;

/** A CIDR block: network address (host bits zero) plus prefix length. */
export interface Cidr {
  network: number;
  prefix: number;
}

// ---------------------------------------------------------------------------
// Parsing & formatting
// ---------------------------------------------------------------------------

/**
 * Parse dotted-decimal IPv4 into a uint32. Strict: exactly four octets,
 * 0-255, no leading zeros (e.g. "010" is ambiguous octal on many systems).
 */
export function parseIPv4(input: string): number {
  const s = input.trim();
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) {
    throw new IpError(`"${input}" is not a valid IPv4 address (expected a.b.c.d)`);
  }
  let value = 0;
  for (const part of s.split('.')) {
    if (part.length > 1 && part.startsWith('0')) {
      throw new IpError(`Octet "${part}" has a leading zero`);
    }
    const n = Number(part);
    if (n > 255) throw new IpError(`Octet ${n} is out of range (0-255)`);
    value = value * 256 + n;
  }
  return value;
}

export function isValidIPv4(input: string): boolean {
  try {
    parseIPv4(input);
    return true;
  } catch {
    return false;
  }
}

export function formatIPv4(n: number): string {
  assertU32(n);
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

export function octets(n: number): [number, number, number, number] {
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
}

/** Dotted binary: "11000000.10101000.00000001.00000001" */
export function toBinary(n: number): string {
  return octets(n)
    .map((o) => o.toString(2).padStart(8, '0'))
    .join('.');
}

export function toHex(n: number): string {
  return '0x' + (n >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

function assertU32(n: number): void {
  if (!Number.isInteger(n) || n < 0 || n > MAX_IPV4) {
    throw new IpError(`${n} is not a 32-bit unsigned integer`);
  }
}

function assertPrefix(p: number): void {
  if (!Number.isInteger(p) || p < 0 || p > 32) {
    throw new IpError(`Prefix /${p} is out of range (0-32)`);
  }
}

// ---------------------------------------------------------------------------
// Masks
// ---------------------------------------------------------------------------

export function prefixToMask(prefix: number): number {
  assertPrefix(prefix);
  // `x << 32` is a no-op in JS, so /0 needs special handling.
  return prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
}

export function prefixToWildcard(prefix: number): number {
  return ~prefixToMask(prefix) >>> 0;
}

/** Convert a dotted mask ("255.255.255.0") or number to a prefix length. */
export function maskToPrefix(mask: string | number): number {
  const m = typeof mask === 'string' ? parseIPv4(mask) : mask;
  assertU32(m);
  const inverted = ~m >>> 0;
  // A valid mask's inverse is 2^k - 1, i.e. inverted & (inverted + 1) === 0.
  if ((inverted & (inverted + 1)) !== 0) {
    throw new IpError(`${formatIPv4(m)} is not a valid (contiguous) subnet mask`);
  }
  return 32 - popcount(inverted);
}

function popcount(n: number): number {
  let c = 0;
  let x = n >>> 0;
  while (x) {
    x &= x - 1;
    x >>>= 0;
    c++;
  }
  return c;
}

/** Number of addresses in a block of the given prefix. */
export function blockSize(prefix: number): number {
  assertPrefix(prefix);
  return 2 ** (32 - prefix);
}

/**
 * Usable host count. /31 (RFC 3021 point-to-point) gives 2,
 * /32 (host route) gives 1, everything else 2^h - 2.
 */
export function usableHosts(prefix: number): number {
  assertPrefix(prefix);
  if (prefix === 32) return 1;
  if (prefix === 31) return 2;
  return 2 ** (32 - prefix) - 2;
}

/**
 * Smallest prefix whose usable host count is >= hosts.
 * With allowSlash31, a request for 1-2 hosts yields /31 (point-to-point links).
 */
export function prefixForHosts(hosts: number, allowSlash31 = false): number {
  if (!Number.isInteger(hosts) || hosts < 1) {
    throw new IpError(`Host count must be a whole number >= 1 (got ${hosts})`);
  }
  if (allowSlash31 && hosts <= 2) return 31;
  for (let hostBits = 2; hostBits <= 32; hostBits++) {
    if (2 ** hostBits - 2 >= hosts) return 32 - hostBits;
  }
  throw new IpError(`${hosts} hosts cannot fit in any IPv4 subnet`);
}

// ---------------------------------------------------------------------------
// CIDR parsing
// ---------------------------------------------------------------------------

export interface ParsedAddress {
  address: number;
  prefix: number;
}

/**
 * Parse an address with a prefix. Accepts:
 *   "10.1.2.3/24", "10.1.2.3 /24", "10.1.2.3/255.255.255.0",
 *   "10.1.2.3 255.255.255.0", and a bare "10.1.2.3" when defaultPrefix is given.
 */
export function parseAddressWithPrefix(input: string, defaultPrefix?: number): ParsedAddress {
  const s = input.trim();
  if (!s) throw new IpError('Enter an IPv4 address');
  const m = s.match(/^([^\s/]+)\s*(?:\/\s*|\s+)(\S+)$/);
  if (!m) {
    if (defaultPrefix === undefined) {
      throw new IpError(`"${input}" needs a prefix, e.g. ${s}/24`);
    }
    return { address: parseIPv4(s), prefix: defaultPrefix };
  }
  const address = parseIPv4(m[1]);
  const p = m[2];
  let prefix: number;
  if (/^\d{1,2}$/.test(p)) {
    prefix = Number(p);
    assertPrefix(prefix);
  } else if (p.includes('.')) {
    prefix = maskToPrefix(p);
  } else {
    throw new IpError(`"${p}" is not a valid prefix length or subnet mask`);
  }
  return { address, prefix };
}

/**
 * Parse a CIDR block. With strict = true (default) the address must be the
 * network address; otherwise host bits are silently cleared.
 */
export function parseCidr(input: string, strict = true): Cidr {
  const { address, prefix } = parseAddressWithPrefix(input);
  const network = (address & prefixToMask(prefix)) >>> 0;
  if (strict && network !== address) {
    throw new IpError(
      `${formatIPv4(address)}/${prefix} has host bits set; did you mean ${formatIPv4(network)}/${prefix}?`,
    );
  }
  return { network, prefix };
}

export function cidrToString(c: Cidr): string {
  return `${formatIPv4(c.network)}/${c.prefix}`;
}

export function cidrLast(c: Cidr): number {
  return c.network + blockSize(c.prefix) - 1;
}

export function cidrContains(outer: Cidr, inner: Cidr): boolean {
  return inner.prefix >= outer.prefix && inner.network >= outer.network && cidrLast(inner) <= cidrLast(outer);
}

export function cidrContainsAddress(c: Cidr, address: number): boolean {
  return address >= c.network && address <= cidrLast(c);
}

export function cidrsOverlap(a: Cidr, b: Cidr): boolean {
  return a.network <= cidrLast(b) && b.network <= cidrLast(a);
}

// ---------------------------------------------------------------------------
// Classification
// ---------------------------------------------------------------------------

export type IpClass = 'A' | 'B' | 'C' | 'D (multicast)' | 'E (reserved)';

export function ipClass(address: number): IpClass {
  const first = address >>> 24;
  if (first < 128) return 'A';
  if (first < 192) return 'B';
  if (first < 224) return 'C';
  if (first < 240) return 'D (multicast)';
  return 'E (reserved)';
}

const SPECIAL_RANGES: ReadonlyArray<[string, string]> = [
  ['255.255.255.255/32', 'Limited broadcast'],
  ['0.0.0.0/8', '"This network" (RFC 1122)'],
  ['10.0.0.0/8', 'Private (RFC 1918)'],
  ['100.64.0.0/10', 'Shared / CGNAT (RFC 6598)'],
  ['127.0.0.0/8', 'Loopback'],
  ['169.254.0.0/16', 'Link-local / APIPA'],
  ['172.16.0.0/12', 'Private (RFC 1918)'],
  ['192.0.2.0/24', 'Documentation (TEST-NET-1)'],
  ['192.168.0.0/16', 'Private (RFC 1918)'],
  ['198.18.0.0/15', 'Benchmarking (RFC 2544)'],
  ['198.51.100.0/24', 'Documentation (TEST-NET-2)'],
  ['203.0.113.0/24', 'Documentation (TEST-NET-3)'],
  ['224.0.0.0/4', 'Multicast'],
  ['240.0.0.0/4', 'Reserved (Class E)'],
];
const SPECIAL = SPECIAL_RANGES.map(([c, label]) => ({ cidr: parseCidr(c), label }));

/** Human label for the address scope: private, public, loopback, etc. */
export function addressType(address: number): string {
  for (const { cidr, label } of SPECIAL) {
    if (cidrContainsAddress(cidr, address)) return label;
  }
  return 'Public (globally routable)';
}

export function isPrivate(address: number): boolean {
  return addressType(address).startsWith('Private');
}

// ---------------------------------------------------------------------------
// Subnet calculator
// ---------------------------------------------------------------------------

export interface SubnetInfo {
  address: number;
  prefix: number;
  mask: number;
  wildcard: number;
  network: number;
  /** null for /31 and /32, which have no broadcast address */
  broadcast: number | null;
  firstHost: number;
  lastHost: number;
  totalAddresses: number;
  usableHosts: number;
  ipClass: IpClass;
  addressType: string;
  cidr: string;
}

export function calculateSubnet(address: number, prefix: number): SubnetInfo {
  assertU32(address);
  const mask = prefixToMask(prefix);
  const network = (address & mask) >>> 0;
  const total = blockSize(prefix);
  const last = network + total - 1;

  let broadcast: number | null = last;
  let firstHost = network + 1;
  let lastHost = last - 1;
  if (prefix === 32) {
    broadcast = null;
    firstHost = lastHost = network;
  } else if (prefix === 31) {
    broadcast = null;
    firstHost = network;
    lastHost = last;
  }

  return {
    address,
    prefix,
    mask,
    wildcard: ~mask >>> 0,
    network,
    broadcast,
    firstHost,
    lastHost,
    totalAddresses: total,
    usableHosts: usableHosts(prefix),
    ipClass: ipClass(address),
    addressType: addressType(address),
    cidr: `${formatIPv4(network)}/${prefix}`,
  };
}

/** Convenience wrapper: calculateSubnetFromString("192.168.1.77/26") */
export function calculateSubnetFromString(input: string): SubnetInfo {
  const { address, prefix } = parseAddressWithPrefix(input);
  return calculateSubnet(address, prefix);
}

/**
 * Split a block into equal subnets of newPrefix. Returns the total count and
 * up to `limit` subnets (large splits like /8 -> /30 would be millions).
 */
export function splitSubnet(
  block: Cidr,
  newPrefix: number,
  limit = 256,
): { count: number; subnets: Cidr[] } {
  assertPrefix(newPrefix);
  if (newPrefix < block.prefix) {
    throw new IpError(`New prefix /${newPrefix} must be >= the block's /${block.prefix}`);
  }
  const count = 2 ** (newPrefix - block.prefix);
  const size = blockSize(newPrefix);
  const subnets: Cidr[] = [];
  for (let i = 0; i < Math.min(count, limit); i++) {
    subnets.push({ network: block.network + i * size, prefix: newPrefix });
  }
  return { count, subnets };
}

// ---------------------------------------------------------------------------
// Ranges, aggregation & summarization
// ---------------------------------------------------------------------------

/** Minimal list of CIDR blocks that exactly covers [start, end]. */
export function rangeToCidrs(start: number, end: number): Cidr[] {
  assertU32(start);
  assertU32(end);
  if (start > end) throw new IpError('Range start is after range end');
  const out: Cidr[] = [];
  let cur = start;
  while (cur <= end) {
    let prefix = 32;
    // Grow the block while it stays aligned and inside the range.
    while (prefix > 0) {
      const bigger = 2 ** (33 - prefix);
      if (cur % bigger !== 0 || cur + bigger - 1 > end) break;
      prefix--;
    }
    out.push({ network: cur, prefix });
    cur += blockSize(prefix);
  }
  return out;
}

/**
 * Exact aggregation: merge overlapping/adjacent blocks into the fewest
 * CIDRs that cover exactly the same addresses (no extra space).
 */
export function aggregate(cidrs: Cidr[]): Cidr[] {
  if (cidrs.length === 0) return [];
  const ranges = cidrs
    .map((c) => [c.network, cidrLast(c)] as [number, number])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: [number, number][] = [];
  for (const [s, e] of ranges) {
    const top = merged[merged.length - 1];
    if (top && s <= top[1] + 1) top[1] = Math.max(top[1], e);
    else merged.push([s, e]);
  }
  return merged.flatMap(([s, e]) => rangeToCidrs(s, e));
}

export interface SummaryResult {
  /** The single smallest block that covers every input (what you'd put in one route). */
  summary: Cidr;
  /** Fewest blocks that cover the inputs exactly. */
  aggregated: Cidr[];
  /** Distinct addresses in the inputs (overlaps counted once). */
  inputAddresses: number;
  /** Addresses in the summary that are not in any input (over-summarisation). */
  extraAddresses: number;
  /** True when the single summary covers the inputs with no extra space. */
  exact: boolean;
}

export function summarize(cidrs: Cidr[]): SummaryResult {
  if (cidrs.length === 0) throw new IpError('Enter at least one network to summarise');
  const minFirst = Math.min(...cidrs.map((c) => c.network));
  const maxLast = Math.max(...cidrs.map(cidrLast));
  const diff = (minFirst ^ maxLast) >>> 0;
  const prefix = diff === 0 ? 32 : Math.clz32(diff);
  const summary: Cidr = { network: (minFirst & prefixToMask(prefix)) >>> 0, prefix };
  const aggregated = aggregate(cidrs);
  const inputAddresses = aggregated.reduce((sum, c) => sum + blockSize(c.prefix), 0);
  const extraAddresses = blockSize(prefix) - inputAddresses;
  return { summary, aggregated, inputAddresses, extraAddresses, exact: extraAddresses === 0 };
}

/** Parse a free-form list (newlines, commas or spaces) of CIDRs. */
export function parseCidrList(text: string, strict = true): Cidr[] {
  return text
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => parseCidr(s, strict));
}

// ---------------------------------------------------------------------------
// VLSM
// ---------------------------------------------------------------------------

export interface VlsmRequest {
  name: string;
  hosts: number;
}

export interface VlsmAllocation {
  name: string;
  hostsRequested: number;
  network: number;
  prefix: number;
  mask: number;
  broadcast: number | null;
  firstHost: number;
  lastHost: number;
  usableHosts: number;
  /** Usable addresses left over after the requested hosts. */
  spare: number;
}

export interface VlsmPlan {
  block: Cidr;
  allocations: VlsmAllocation[];
  allocatedAddresses: number;
  /** Unallocated space, as CIDR blocks. */
  free: Cidr[];
  /** Percent of the block's addresses that are allocated. */
  utilization: number;
}

/**
 * Variable Length Subnet Masking: sort requirements largest-first and carve
 * them sequentially out of the block. Largest-first keeps every allocation
 * naturally aligned on its own boundary.
 */
export function planVlsm(
  blockInput: string | Cidr,
  requests: VlsmRequest[],
  options: { allowSlash31?: boolean } = {},
): VlsmPlan {
  const block = typeof blockInput === 'string' ? parseCidr(blockInput) : blockInput;
  if (requests.length === 0) throw new IpError('Add at least one subnet requirement');

  const sorted = requests
    .map((r, i) => {
      if (!Number.isInteger(r.hosts) || r.hosts < 1) {
        throw new IpError(`"${r.name || `Subnet ${i + 1}`}" needs a host count of at least 1`);
      }
      return { ...r, name: r.name.trim() || `Subnet ${i + 1}`, index: i, prefix: prefixForHosts(r.hosts, options.allowSlash31) };
    })
    .sort((a, b) => a.prefix - b.prefix || a.index - b.index);

  const blockEnd = cidrLast(block);
  let cursor = block.network;
  const allocations: VlsmAllocation[] = [];

  for (const r of sorted) {
    if (r.prefix < block.prefix) {
      throw new IpError(`"${r.name}" needs a /${r.prefix} (${r.hosts} hosts), larger than the whole ${cidrToString(block)}`);
    }
    const size = blockSize(r.prefix);
    if (cursor + size - 1 > blockEnd) {
      const used = cursor - block.network;
      throw new IpError(
        `Out of space: "${r.name}" needs a /${r.prefix} (${size} addresses) but only ${blockSize(block.prefix) - used} of ${blockSize(block.prefix)} addresses remain in ${cidrToString(block)}`,
      );
    }
    const info = calculateSubnet(cursor, r.prefix);
    allocations.push({
      name: r.name,
      hostsRequested: r.hosts,
      network: info.network,
      prefix: r.prefix,
      mask: info.mask,
      broadcast: info.broadcast,
      firstHost: info.firstHost,
      lastHost: info.lastHost,
      usableHosts: info.usableHosts,
      spare: info.usableHosts - r.hosts,
    });
    cursor += size;
  }

  const allocatedAddresses = cursor - block.network;
  return {
    block,
    allocations,
    allocatedAddresses,
    free: cursor <= blockEnd ? rangeToCidrs(cursor, blockEnd) : [],
    utilization: (allocatedAddresses / blockSize(block.prefix)) * 100,
  };
}
