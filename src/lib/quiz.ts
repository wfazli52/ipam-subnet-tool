/**
 * CCNA-style subnetting question generator. Deterministic given a seed, so
 * questions and answer checking are fully unit-testable.
 */
import {
  blockSize,
  calculateSubnet,
  formatIPv4,
  maskToPrefix,
  octets,
  parseIPv4,
  prefixForHosts,
  prefixToMask,
  prefixToWildcard,
  usableHosts,
} from './ipv4';

export type QuestionKind =
  | 'network'
  | 'broadcast'
  | 'firstHost'
  | 'lastHost'
  | 'usableHosts'
  | 'mask'
  | 'wildcard'
  | 'prefixForHosts'
  | 'subnetCount';

export const QUESTION_KINDS: { kind: QuestionKind; label: string }[] = [
  { kind: 'network', label: 'Network address' },
  { kind: 'broadcast', label: 'Broadcast address' },
  { kind: 'firstHost', label: 'First usable host' },
  { kind: 'lastHost', label: 'Last usable host' },
  { kind: 'usableHosts', label: 'Usable hosts' },
  { kind: 'mask', label: 'Prefix → mask' },
  { kind: 'wildcard', label: 'Wildcard mask' },
  { kind: 'prefixForHosts', label: 'Prefix for N hosts' },
  { kind: 'subnetCount', label: 'Subnet count' },
];

/** Expected format of the answer, used for input hints and checking. */
export type AnswerFormat = 'ipv4' | 'number' | 'prefix' | 'mask';

export interface Question {
  kind: QuestionKind;
  prompt: string;
  answer: string;
  format: AnswerFormat;
  explanation: string;
}

/** Small, fast, seedable PRNG (mulberry32). Returns floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)];
}

/** A random host address inside one of the RFC 1918 private ranges. */
function randomPrivateAddress(rng: () => number): number {
  const range = randInt(rng, 0, 2);
  const r = () => randInt(rng, 0, 255);
  if (range === 0) return parseIPv4(`10.${r()}.${r()}.${r()}`);
  if (range === 1) return parseIPv4(`172.${randInt(rng, 16, 31)}.${r()}.${r()}`);
  return parseIPv4(`192.168.${r()}.${r()}`);
}

/**
 * The "magic number" (block size) method taught for the CCNA: find the
 * interesting octet, block = 256 - mask octet, then find the block the
 * address falls into.
 */
export function magicNumberExplanation(address: number, prefix: number): string {
  const mask = prefixToMask(prefix);
  const info = calculateSubnet(address, prefix);
  const idx = Math.min(3, Math.floor(prefix / 8));
  const maskOctet = octets(mask)[idx];
  const block = 256 - maskOctet;
  const value = octets(address)[idx];
  const start = Math.floor(value / block) * block;
  const end = start + block - 1;
  const ord = ['1st', '2nd', '3rd', '4th'][idx];
  const parts = [
    `/${prefix} = ${formatIPv4(mask)}.`,
    `Interesting octet: ${ord} (mask ${maskOctet}), so block size = 256 − ${maskOctet} = ${block}.`,
    `${value} falls in the ${start}–${end} block.`,
    `Network ${formatIPv4(info.network)}`,
  ];
  if (info.broadcast !== null) parts[3] += `, broadcast ${formatIPv4(info.broadcast)}`;
  parts[3] += `, hosts ${formatIPv4(info.firstHost)} – ${formatIPv4(info.lastHost)}.`;
  return parts.join(' ');
}

export function generateQuestion(rng: () => number, kinds: readonly QuestionKind[] = QUESTION_KINDS.map((k) => k.kind)): Question {
  if (kinds.length === 0) throw new Error('Select at least one question type');
  const kind = pick(rng, kinds);
  const address = randomPrivateAddress(rng);

  switch (kind) {
    case 'network':
    case 'broadcast':
    case 'firstHost':
    case 'lastHost': {
      const prefix = randInt(rng, 8, 30);
      const info = calculateSubnet(address, prefix);
      const cidr = `${formatIPv4(address)}/${prefix}`;
      const what = {
        network: ['network address', info.network],
        broadcast: ['broadcast address', info.broadcast as number],
        firstHost: ['first usable host address', info.firstHost],
        lastHost: ['last usable host address', info.lastHost],
      }[kind] as [string, number];
      return {
        kind,
        prompt: `What is the ${what[0]} of ${cidr}?`,
        answer: formatIPv4(what[1]),
        format: 'ipv4',
        explanation: magicNumberExplanation(address, prefix),
      };
    }
    case 'usableHosts': {
      const prefix = randInt(rng, 16, 30);
      const h = 32 - prefix;
      return {
        kind,
        prompt: `How many usable host addresses are in a /${prefix} subnet?`,
        answer: String(usableHosts(prefix)),
        format: 'number',
        explanation: `/${prefix} leaves ${h} host bits: 2^${h} − 2 = ${blockSize(prefix)} − 2 = ${usableHosts(prefix)} (network and broadcast are not usable).`,
      };
    }
    case 'mask': {
      const prefix = randInt(rng, 8, 30);
      return {
        kind,
        prompt: `What is the dotted-decimal subnet mask for /${prefix}?`,
        answer: formatIPv4(prefixToMask(prefix)),
        format: 'mask',
        explanation: `${prefix} one-bits followed by ${32 - prefix} zero-bits = ${formatIPv4(prefixToMask(prefix))}.`,
      };
    }
    case 'wildcard': {
      const prefix = randInt(rng, 8, 30);
      const mask = formatIPv4(prefixToMask(prefix));
      const wc = formatIPv4(prefixToWildcard(prefix));
      return {
        kind,
        prompt: `What wildcard mask matches a ${mask} (/${prefix}) network in an ACL or OSPF network statement?`,
        answer: wc,
        format: 'ipv4',
        explanation: `Wildcard = 255.255.255.255 − subnet mask = 255.255.255.255 − ${mask} = ${wc}.`,
      };
    }
    case 'prefixForHosts': {
      const hosts = pick(rng, [2, 5, 10, 14, 25, 30, 50, 60, 100, 120, 200, 250, 500, 1000, 2000]) + randInt(rng, 0, 3);
      const prefix = prefixForHosts(hosts);
      const h = 32 - prefix;
      return {
        kind,
        prompt: `What is the longest prefix (smallest subnet) that supports ${hosts} hosts?`,
        answer: `/${prefix}`,
        format: 'prefix',
        explanation: `Need 2^h − 2 ≥ ${hosts}. h = ${h} gives ${usableHosts(prefix)} usable (h = ${h - 1} gives only ${2 ** (h - 1) - 2}). 32 − ${h} = /${prefix} (${formatIPv4(prefixToMask(prefix))}).`,
      };
    }
    case 'subnetCount': {
      const base = randInt(rng, 16, 26);
      const target = randInt(rng, base + 1, Math.min(30, base + 8));
      const bits = target - base;
      return {
        kind,
        prompt: `How many /${target} subnets can be created from one /${base} block?`,
        answer: String(2 ** bits),
        format: 'number',
        explanation: `Borrowed bits = ${target} − ${base} = ${bits}, so 2^${bits} = ${2 ** bits} subnets.`,
      };
    }
  }
}

/**
 * Lenient answer checking: ignores whitespace, accepts "26" or "/26" or a
 * dotted mask for prefix questions, "/22" for mask questions, and commas in
 * numbers. Invalid input is simply wrong (never throws).
 */
export function checkAnswer(q: Question, input: string): boolean {
  const s = input.trim();
  if (!s) return false;
  try {
    switch (q.format) {
      case 'ipv4':
        return parseIPv4(s) === parseIPv4(q.answer);
      case 'number': {
        const clean = s.replace(/[,\s_]/g, '');
        return /^\d+$/.test(clean) && Number(clean) === Number(q.answer);
      }
      case 'prefix':
      case 'mask': {
        const expected = q.format === 'prefix' ? Number(q.answer.slice(1)) : maskToPrefix(q.answer);
        const m = s.match(/^\/?\s*(\d{1,2})$/);
        const given = m ? Number(m[1]) : maskToPrefix(s);
        return given === expected;
      }
    }
  } catch {
    return false;
  }
}
