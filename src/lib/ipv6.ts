/**
 * Pure IPv6 math using BigInt (128-bit addresses). Tested in ipv6.test.ts.
 */
import { IpError, formatIPv4, parseIPv4 } from './ipv4';

export const IPV6_MAX = (1n << 128n) - 1n;

export interface Ipv6Cidr {
  network: bigint;
  prefix: number;
}

function assertPrefix6(p: number): void {
  if (!Number.isInteger(p) || p < 0 || p > 128) {
    throw new IpError(`Prefix /${p} is out of range (0-128)`);
  }
}

/**
 * Parse any valid textual IPv6 address (full, compressed with "::",
 * mixed-case, or with an embedded IPv4 tail like ::ffff:192.0.2.1).
 */
export function parseIPv6(input: string): bigint {
  let s = input.trim();
  if (!s) throw new IpError('Enter an IPv6 address');
  if (s.includes('%')) throw new IpError('Zone IDs (%eth0) are not supported; remove the % suffix');
  if (s.startsWith('[') && s.endsWith(']')) s = s.slice(1, -1);

  const first = s.indexOf('::');
  if (first !== s.lastIndexOf('::')) throw new IpError('"::" may appear only once in an IPv6 address');

  // An embedded dotted IPv4 tail counts as two 16-bit groups.
  let ipv4Tail: number[] = [];
  const lastColon = s.lastIndexOf(':');
  if (s.slice(lastColon + 1).includes('.')) {
    const v4 = parseIPv4(s.slice(lastColon + 1));
    ipv4Tail = [v4 >>> 16, v4 & 0xffff];
    // Drop the IPv4 part; keep the preceding ':' only when it belongs to '::'.
    const before = s.slice(0, lastColon + 1);
    s = before.endsWith('::') ? before : s.slice(0, Math.max(lastColon, 0));
  }

  const parseGroups = (part: string): number[] => {
    if (part === '') return [];
    return part.split(':').map((g) => {
      if (!/^[0-9a-fA-F]{1,4}$/.test(g)) throw new IpError(`"${g}" is not a valid IPv6 group in "${input}"`);
      return parseInt(g, 16);
    });
  };

  let groups: number[];
  if (first !== -1) {
    const [head, tail] = s.split('::');
    const h = parseGroups(head);
    const t = [...parseGroups(tail), ...ipv4Tail];
    const missing = 8 - h.length - t.length;
    if (missing < 1) throw new IpError(`"${input}" has too many groups for "::"`);
    groups = [...h, ...new Array<number>(missing).fill(0), ...t];
  } else {
    groups = [...parseGroups(s), ...ipv4Tail];
    if (groups.length !== 8) throw new IpError(`"${input}" must have 8 groups (found ${groups.length})`);
  }

  return groups.reduce((acc, g) => (acc << 16n) | BigInt(g), 0n);
}

export function isValidIPv6(input: string): boolean {
  try {
    parseIPv6(input);
    return true;
  } catch {
    return false;
  }
}

export function toGroups(value: bigint): number[] {
  if (value < 0n || value > IPV6_MAX) throw new IpError('Value is outside the IPv6 address space');
  const groups: number[] = [];
  for (let i = 7; i >= 0; i--) groups.push(Number((value >> BigInt(i * 16)) & 0xffffn));
  return groups;
}

/** Full form: all 8 groups, 4 hex digits each, lowercase. */
export function expandIPv6(value: bigint | string): string {
  const v = typeof value === 'string' ? parseIPv6(value) : value;
  return toGroups(v)
    .map((g) => g.toString(16).padStart(4, '0'))
    .join(':');
}

/**
 * Canonical compressed form per RFC 5952: lowercase, leading zeros removed,
 * the longest run (>= 2) of zero groups replaced by "::" (first run on ties),
 * IPv4-mapped addresses shown as ::ffff:a.b.c.d.
 */
export function compressIPv6(value: bigint | string): string {
  const v = typeof value === 'string' ? parseIPv6(value) : value;
  const groups = toGroups(v);

  if (v >> 32n === 0xffffn) return `::ffff:${formatIPv4(Number(v & 0xffffffffn))}`;

  let bestStart = -1;
  let bestLen = 0;
  for (let i = 0; i < 8; ) {
    if (groups[i] !== 0) {
      i++;
      continue;
    }
    let j = i;
    while (j < 8 && groups[j] === 0) j++;
    if (j - i > bestLen) {
      bestStart = i;
      bestLen = j - i;
    }
    i = j;
  }

  const hex = groups.map((g) => g.toString(16));
  if (bestLen < 2) return hex.join(':');
  const head = hex.slice(0, bestStart).join(':');
  const tail = hex.slice(bestStart + bestLen).join(':');
  return `${head}::${tail}`;
}

export function prefixToMask6(prefix: number): bigint {
  assertPrefix6(prefix);
  return prefix === 0 ? 0n : IPV6_MAX ^ ((1n << BigInt(128 - prefix)) - 1n);
}

export function parseIPv6Cidr(input: string, strict = false): { address: bigint; cidr: Ipv6Cidr } {
  const s = input.trim();
  const slash = s.lastIndexOf('/');
  if (slash === -1) throw new IpError(`"${input}" needs a prefix length, e.g. ${s}/64`);
  const pText = s.slice(slash + 1).trim();
  if (!/^\d{1,3}$/.test(pText)) throw new IpError(`"${pText}" is not a valid IPv6 prefix length`);
  const prefix = Number(pText);
  assertPrefix6(prefix);
  const address = parseIPv6(s.slice(0, slash));
  const network = address & prefixToMask6(prefix);
  if (strict && network !== address) {
    throw new IpError(`Host bits are set; did you mean ${compressIPv6(network)}/${prefix}?`);
  }
  return { address, cidr: { network, prefix } };
}

const V6_TYPES: ReadonlyArray<[string, string]> = [
  ['::/128', 'Unspecified'],
  ['::1/128', 'Loopback'],
  ['::ffff:0:0/96', 'IPv4-mapped'],
  ['64:ff9b::/96', 'NAT64 well-known prefix'],
  ['2001:db8::/32', 'Documentation'],
  ['2002::/16', '6to4'],
  ['2000::/3', 'Global unicast'],
  ['fc00::/7', 'Unique local (ULA)'],
  ['fe80::/10', 'Link-local'],
  ['ff00::/8', 'Multicast'],
];
const V6_TYPE_TABLE = V6_TYPES.map(([c, label]) => ({ cidr: parseIPv6Cidr(c).cidr, label }));

export function ipv6Type(address: bigint): string {
  for (const { cidr, label } of V6_TYPE_TABLE) {
    if ((address & prefixToMask6(cidr.prefix)) === cidr.network) return label;
  }
  return 'Reserved / unassigned';
}

export interface Ipv6Info {
  address: bigint;
  prefix: number;
  compressed: string;
  expanded: string;
  network: bigint;
  networkCompressed: string;
  lastAddress: bigint;
  lastCompressed: string;
  totalAddresses: bigint;
  /** Number of /64 LANs this prefix holds (null if prefix is longer than /64). */
  slash64Count: bigint | null;
  type: string;
  cidr: string;
}

export function calculateIPv6(input: string): Ipv6Info {
  const { address, cidr } = parseIPv6Cidr(input);
  const hostBits = BigInt(128 - cidr.prefix);
  const total = 1n << hostBits;
  const last = cidr.network + total - 1n;
  return {
    address,
    prefix: cidr.prefix,
    compressed: compressIPv6(address),
    expanded: expandIPv6(address),
    network: cidr.network,
    networkCompressed: compressIPv6(cidr.network),
    lastAddress: last,
    lastCompressed: compressIPv6(last),
    totalAddresses: total,
    slash64Count: cidr.prefix <= 64 ? 1n << BigInt(64 - cidr.prefix) : null,
    type: ipv6Type(address),
    cidr: `${compressIPv6(cidr.network)}/${cidr.prefix}`,
  };
}

/**
 * Split an IPv6 prefix into subnets of newPrefix (typically /64 LANs).
 * Returns the total count (BigInt, can be astronomically large) and a page
 * of `limit` subnets starting at subnet index `offset`.
 */
export function splitIPv6(
  block: Ipv6Cidr,
  newPrefix: number,
  limit = 16,
  offset = 0n,
): { count: bigint; subnets: Ipv6Cidr[] } {
  assertPrefix6(newPrefix);
  if (newPrefix < block.prefix) {
    throw new IpError(`New prefix /${newPrefix} must be >= the block's /${block.prefix}`);
  }
  const count = 1n << BigInt(newPrefix - block.prefix);
  if (offset < 0n || offset >= count) throw new IpError(`Subnet index must be between 0 and ${count - 1n}`);
  const size = 1n << BigInt(128 - newPrefix);
  const subnets: Ipv6Cidr[] = [];
  for (let i = offset; i < count && i < offset + BigInt(limit); i++) {
    subnets.push({ network: block.network + i * size, prefix: newPrefix });
  }
  return { count, subnets };
}

export function ipv6CidrToString(c: Ipv6Cidr): string {
  return `${compressIPv6(c.network)}/${c.prefix}`;
}

/**
 * Modified EUI-64 interface ID from a MAC address (as used by SLAAC):
 * split the MAC, insert FFFE in the middle, flip the U/L bit (bit 7).
 * Accepts 00:1A:2B:3C:4D:5E, 00-1A-2B-3C-4D-5E or Cisco 001a.2b3c.4d5e.
 */
export function eui64(mac: string, prefix64?: string): { interfaceId: string; address?: string } {
  const hex = mac.trim().replace(/[:.\-]/g, '').toLowerCase();
  const valid =
    /^[0-9a-f]{12}$/.test(hex) &&
    (/^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/i.test(mac.trim()) ||
      /^[0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4}$/i.test(mac.trim()) ||
      /^[0-9a-f]{12}$/i.test(mac.trim()));
  if (!valid) throw new IpError(`"${mac}" is not a valid MAC address`);

  const bytes = hex.match(/../g)!.map((b) => parseInt(b, 16));
  bytes[0] ^= 0x02;
  const eui = [...bytes.slice(0, 3), 0xff, 0xfe, ...bytes.slice(3)];
  const iid = eui.reduce((acc, b) => (acc << 8n) | BigInt(b), 0n);
  const interfaceId = toGroups(iid)
    .slice(4)
    .map((g) => g.toString(16))
    .join(':');

  if (prefix64 === undefined) return { interfaceId };
  const { cidr } = parseIPv6Cidr(prefix64.includes('/') ? prefix64 : `${prefix64}/64`);
  if (cidr.prefix !== 64) throw new IpError('EUI-64 needs a /64 prefix');
  return { interfaceId, address: compressIPv6(cidr.network | iid) };
}
