import { describe, expect, it } from 'vitest';
import {
  IpError,
  addressType,
  aggregate,
  blockSize,
  calculateSubnet,
  calculateSubnetFromString,
  cidrContains,
  cidrToString,
  cidrsOverlap,
  formatIPv4,
  ipClass,
  isPrivate,
  isValidIPv4,
  maskToPrefix,
  parseAddressWithPrefix,
  parseCidr,
  parseCidrList,
  parseIPv4,
  planVlsm,
  prefixForHosts,
  prefixToMask,
  prefixToWildcard,
  rangeToCidrs,
  splitSubnet,
  summarize,
  toBinary,
  toHex,
  usableHosts,
} from './ipv4';

const ip = parseIPv4;
const fmt = formatIPv4;
const cidrs = (...list: string[]) => list.map((c) => parseCidr(c));
const strs = (list: { network: number; prefix: number }[]) => list.map(cidrToString);

describe('parseIPv4 / formatIPv4', () => {
  it('round-trips ordinary and boundary addresses', () => {
    for (const a of ['0.0.0.0', '255.255.255.255', '192.168.1.1', '10.0.0.255', '128.0.0.0']) {
      expect(fmt(ip(a))).toBe(a);
    }
  });

  it('produces unsigned 32-bit values', () => {
    expect(ip('255.255.255.255')).toBe(4294967295);
    expect(ip('128.0.0.0')).toBe(2147483648);
    expect(ip('0.0.0.1')).toBe(1);
  });

  it('trims surrounding whitespace', () => {
    expect(fmt(ip('  10.1.2.3 \n'))).toBe('10.1.2.3');
  });

  it.each([
    '',
    '1.2.3',
    '1.2.3.4.5',
    '256.1.1.1',
    '1.2.3.999',
    '1.2.3.-1',
    'a.b.c.d',
    '1..2.3',
    '1.2.3.4/24',
    '01.2.3.4',
    '1.2.3.04',
    ' 1 .2.3.4',
    '1.2.3.1000',
  ])('rejects invalid input %j', (bad) => {
    expect(() => ip(bad)).toThrow(IpError);
    expect(isValidIPv4(bad)).toBe(false);
  });

  it('accepts a single zero octet but not leading zeros', () => {
    expect(isValidIPv4('0.0.0.0')).toBe(true);
    expect(isValidIPv4('10.00.0.1')).toBe(false);
  });

  it('formatIPv4 rejects out-of-range integers', () => {
    expect(() => fmt(-1)).toThrow(IpError);
    expect(() => fmt(2 ** 32)).toThrow(IpError);
    expect(() => fmt(1.5)).toThrow(IpError);
  });

  it('renders binary and hex', () => {
    expect(toBinary(ip('192.168.1.1'))).toBe('11000000.10101000.00000001.00000001');
    expect(toBinary(0)).toBe('00000000.00000000.00000000.00000000');
    expect(toHex(ip('10.0.0.1'))).toBe('0x0A000001');
  });
});

describe('masks', () => {
  it('converts every prefix to a mask and back', () => {
    for (let p = 0; p <= 32; p++) {
      expect(maskToPrefix(prefixToMask(p))).toBe(p);
      expect(maskToPrefix(fmt(prefixToMask(p)))).toBe(p);
    }
  });

  it.each([
    [0, '0.0.0.0', '255.255.255.255'],
    [1, '128.0.0.0', '127.255.255.255'],
    [8, '255.0.0.0', '0.255.255.255'],
    [19, '255.255.224.0', '0.0.31.255'],
    [24, '255.255.255.0', '0.0.0.255'],
    [26, '255.255.255.192', '0.0.0.63'],
    [30, '255.255.255.252', '0.0.0.3'],
    [31, '255.255.255.254', '0.0.0.1'],
    [32, '255.255.255.255', '0.0.0.0'],
  ])('/%i -> mask %s, wildcard %s', (p, mask, wc) => {
    expect(fmt(prefixToMask(p))).toBe(mask);
    expect(fmt(prefixToWildcard(p))).toBe(wc);
  });

  it.each(['255.0.255.0', '255.255.255.253', '0.255.255.255', '255.255.254.255', '1.0.0.0'])(
    'rejects non-contiguous mask %s',
    (m) => expect(() => maskToPrefix(m)).toThrow(/contiguous/),
  );

  it('rejects prefixes outside 0-32', () => {
    expect(() => prefixToMask(33)).toThrow(IpError);
    expect(() => prefixToMask(-1)).toThrow(IpError);
    expect(() => prefixToMask(24.5)).toThrow(IpError);
  });
});

describe('host math', () => {
  it('counts usable hosts including /31 and /32 special cases', () => {
    expect(usableHosts(24)).toBe(254);
    expect(usableHosts(30)).toBe(2);
    expect(usableHosts(31)).toBe(2);
    expect(usableHosts(32)).toBe(1);
    expect(usableHosts(0)).toBe(2 ** 32 - 2);
    expect(blockSize(0)).toBe(2 ** 32);
    expect(blockSize(32)).toBe(1);
  });

  it.each([
    [1, 30],
    [2, 30],
    [3, 29],
    [6, 29],
    [7, 28],
    [14, 28],
    [15, 27],
    [62, 26],
    [63, 25],
    [254, 24],
    [255, 23],
    [500, 23],
    [510, 23],
    [511, 22],
  ])('%i hosts need a /%i', (hosts, prefix) => {
    expect(prefixForHosts(hosts)).toBe(prefix);
  });

  it('uses /31 for point-to-point links when allowed', () => {
    expect(prefixForHosts(2, true)).toBe(31);
    expect(prefixForHosts(1, true)).toBe(31);
    expect(prefixForHosts(3, true)).toBe(29);
  });

  it('rejects impossible host counts', () => {
    expect(() => prefixForHosts(0)).toThrow(IpError);
    expect(() => prefixForHosts(-5)).toThrow(IpError);
    expect(() => prefixForHosts(2.5)).toThrow(IpError);
    expect(() => prefixForHosts(2 ** 32)).toThrow(IpError);
  });
});

describe('parseAddressWithPrefix / parseCidr', () => {
  it.each([
    ['192.168.1.10/24', 24],
    ['192.168.1.10 /24', 24],
    ['192.168.1.10/ 24', 24],
    ['192.168.1.10 255.255.255.0', 24],
    ['192.168.1.10/255.255.255.192', 26],
    ['  192.168.1.10/0  ', 0],
    ['192.168.1.10/32', 32],
  ])('parses %j', (input, prefix) => {
    const r = parseAddressWithPrefix(input);
    expect(fmt(r.address)).toBe('192.168.1.10');
    expect(r.prefix).toBe(prefix);
  });

  it('uses the default prefix for a bare address and otherwise asks for one', () => {
    expect(parseAddressWithPrefix('10.0.0.1', 32).prefix).toBe(32);
    expect(() => parseAddressWithPrefix('10.0.0.1')).toThrow(/needs a prefix/);
  });

  it.each(['', '10.0.0.0/33', '10.0.0.0/-1', '10.0.0.0/abc', '10.0.0.0/255.0.255.0', '10.0.0/8', '/24'])(
    'rejects %j',
    (bad) => expect(() => parseAddressWithPrefix(bad)).toThrow(IpError),
  );

  it('strict parseCidr rejects host bits and suggests the network', () => {
    expect(() => parseCidr('192.168.1.10/24')).toThrow(/did you mean 192\.168\.1\.0\/24/);
    expect(cidrToString(parseCidr('192.168.1.10/24', false))).toBe('192.168.1.0/24');
    expect(cidrToString(parseCidr('0.0.0.0/0'))).toBe('0.0.0.0/0');
  });

  it('parses lists separated by newlines, commas and semicolons', () => {
    expect(strs(parseCidrList('10.0.0.0/24, 10.0.1.0/24\n\n10.0.2.0/24;10.0.3.0/24'))).toEqual([
      '10.0.0.0/24',
      '10.0.1.0/24',
      '10.0.2.0/24',
      '10.0.3.0/24',
    ]);
  });
});

describe('calculateSubnet', () => {
  it('computes a typical /26', () => {
    const s = calculateSubnetFromString('192.168.10.77/26');
    expect(fmt(s.network)).toBe('192.168.10.64');
    expect(fmt(s.broadcast!)).toBe('192.168.10.127');
    expect(fmt(s.firstHost)).toBe('192.168.10.65');
    expect(fmt(s.lastHost)).toBe('192.168.10.126');
    expect(fmt(s.mask)).toBe('255.255.255.192');
    expect(fmt(s.wildcard)).toBe('0.0.0.63');
    expect(s.totalAddresses).toBe(64);
    expect(s.usableHosts).toBe(62);
    expect(s.cidr).toBe('192.168.10.64/26');
    expect(s.ipClass).toBe('C');
    expect(s.addressType).toMatch(/Private/);
  });

  it('handles a non-octet boundary (/21) across the third octet', () => {
    const s = calculateSubnetFromString('172.16.45.200/21');
    expect(fmt(s.network)).toBe('172.16.40.0');
    expect(fmt(s.broadcast!)).toBe('172.16.47.255');
    expect(fmt(s.firstHost)).toBe('172.16.40.1');
    expect(fmt(s.lastHost)).toBe('172.16.47.254');
    expect(s.usableHosts).toBe(2046);
  });

  it('treats /31 as a point-to-point link with 2 usable and no broadcast (RFC 3021)', () => {
    const s = calculateSubnetFromString('10.0.0.1/31');
    expect(fmt(s.network)).toBe('10.0.0.0');
    expect(s.broadcast).toBeNull();
    expect(fmt(s.firstHost)).toBe('10.0.0.0');
    expect(fmt(s.lastHost)).toBe('10.0.0.1');
    expect(s.usableHosts).toBe(2);
    expect(s.totalAddresses).toBe(2);
  });

  it('treats /32 as a single host route', () => {
    const s = calculateSubnetFromString('8.8.8.8/32');
    expect(fmt(s.network)).toBe('8.8.8.8');
    expect(s.broadcast).toBeNull();
    expect(fmt(s.firstHost)).toBe('8.8.8.8');
    expect(fmt(s.lastHost)).toBe('8.8.8.8');
    expect(s.usableHosts).toBe(1);
    expect(s.totalAddresses).toBe(1);
    expect(s.addressType).toMatch(/Public/);
  });

  it('handles /0 and the top of the address space', () => {
    const all = calculateSubnet(ip('123.45.67.89'), 0);
    expect(fmt(all.network)).toBe('0.0.0.0');
    expect(fmt(all.broadcast!)).toBe('255.255.255.255');
    expect(all.totalAddresses).toBe(2 ** 32);

    const top = calculateSubnetFromString('255.255.255.254/30');
    expect(fmt(top.network)).toBe('255.255.255.252');
    expect(fmt(top.broadcast!)).toBe('255.255.255.255');
  });

  it('accepts a dotted mask instead of a prefix', () => {
    expect(calculateSubnetFromString('10.1.2.3 255.255.0.0').cidr).toBe('10.1.0.0/16');
  });

  it('rejects invalid input', () => {
    expect(() => calculateSubnetFromString('300.1.1.1/24')).toThrow(IpError);
    expect(() => calculateSubnetFromString('10.0.0.1/40')).toThrow(IpError);
    expect(() => calculateSubnet(ip('10.0.0.1'), 33)).toThrow(IpError);
  });
});

describe('classification', () => {
  it.each([
    ['1.1.1.1', 'A'],
    ['127.0.0.1', 'A'],
    ['128.0.0.0', 'B'],
    ['191.255.255.255', 'B'],
    ['192.0.0.0', 'C'],
    ['223.255.255.255', 'C'],
    ['224.0.0.5', 'D (multicast)'],
    ['240.0.0.1', 'E (reserved)'],
  ])('%s is class %s', (a, cls) => expect(ipClass(ip(a))).toBe(cls));

  it.each([
    ['10.255.0.1', /Private/],
    ['172.16.0.1', /Private/],
    ['172.31.255.255', /Private/],
    ['172.32.0.1', /Public/],
    ['192.168.0.1', /Private/],
    ['100.64.0.1', /CGNAT/],
    ['127.0.0.1', /Loopback/],
    ['169.254.10.1', /APIPA/],
    ['192.0.2.10', /Documentation/],
    ['224.0.0.10', /Multicast/],
    ['255.255.255.255', /Limited broadcast/],
    ['0.0.0.0', /This network/],
    ['8.8.8.8', /Public/],
  ])('%s is %s', (a, re) => expect(addressType(ip(a))).toMatch(re));

  it('isPrivate matches only RFC 1918', () => {
    expect(isPrivate(ip('10.0.0.1'))).toBe(true);
    expect(isPrivate(ip('100.64.0.1'))).toBe(false);
  });
});

describe('cidr relations and splitting', () => {
  it('detects containment and overlap', () => {
    const [big, small, other] = cidrs('10.0.0.0/16', '10.0.5.0/24', '10.1.0.0/24');
    expect(cidrContains(big, small)).toBe(true);
    expect(cidrContains(small, big)).toBe(false);
    expect(cidrsOverlap(big, small)).toBe(true);
    expect(cidrsOverlap(big, other)).toBe(false);
    expect(cidrsOverlap(small, small)).toBe(true);
  });

  it('splits a /24 into /26s', () => {
    const r = splitSubnet(parseCidr('192.168.1.0/24'), 26);
    expect(r.count).toBe(4);
    expect(strs(r.subnets)).toEqual(['192.168.1.0/26', '192.168.1.64/26', '192.168.1.128/26', '192.168.1.192/26']);
  });

  it('limits huge splits but reports the full count', () => {
    const r = splitSubnet(parseCidr('10.0.0.0/8'), 30, 10);
    expect(r.count).toBe(2 ** 22);
    expect(r.subnets).toHaveLength(10);
  });

  it('rejects splitting into a shorter prefix', () => {
    expect(() => splitSubnet(parseCidr('10.0.0.0/24'), 23)).toThrow(IpError);
  });
});

describe('rangeToCidrs / aggregate / summarize', () => {
  it('converts ranges to minimal CIDRs', () => {
    expect(strs(rangeToCidrs(ip('10.0.0.0'), ip('10.0.0.255')))).toEqual(['10.0.0.0/24']);
    expect(strs(rangeToCidrs(ip('10.0.0.1'), ip('10.0.0.6')))).toEqual([
      '10.0.0.1/32',
      '10.0.0.2/31',
      '10.0.0.4/31',
      '10.0.0.6/32',
    ]);
    expect(strs(rangeToCidrs(0, 2 ** 32 - 1))).toEqual(['0.0.0.0/0']);
    expect(strs(rangeToCidrs(ip('255.255.255.255'), ip('255.255.255.255')))).toEqual(['255.255.255.255/32']);
    expect(() => rangeToCidrs(5, 1)).toThrow(IpError);
  });

  it('summarises four contiguous /24s into one /22 (classic CCNA example)', () => {
    const r = summarize(cidrs('172.16.0.0/24', '172.16.1.0/24', '172.16.2.0/24', '172.16.3.0/24'));
    expect(cidrToString(r.summary)).toBe('172.16.0.0/22');
    expect(r.exact).toBe(true);
    expect(r.extraAddresses).toBe(0);
    expect(strs(r.aggregated)).toEqual(['172.16.0.0/22']);
  });

  it('flags over-summarisation when networks are not contiguous', () => {
    const r = summarize(cidrs('192.168.1.0/24', '192.168.3.0/24'));
    expect(cidrToString(r.summary)).toBe('192.168.0.0/22');
    expect(r.exact).toBe(false);
    expect(r.extraAddresses).toBe(512);
    expect(strs(r.aggregated)).toEqual(['192.168.1.0/24', '192.168.3.0/24']);
  });

  it('summarises a misaligned run correctly', () => {
    // 10.0.1.0 - 10.0.4.255 is not a power-of-two block: summary must widen to /21.
    const r = summarize(cidrs('10.0.1.0/24', '10.0.2.0/24', '10.0.3.0/24', '10.0.4.0/24'));
    expect(cidrToString(r.summary)).toBe('10.0.0.0/21');
    expect(strs(r.aggregated)).toEqual(['10.0.1.0/24', '10.0.2.0/23', '10.0.4.0/24']);
  });

  it('dedupes overlapping and nested inputs', () => {
    const r = summarize(cidrs('10.0.0.0/23', '10.0.1.0/24', '10.0.0.0/24'));
    expect(cidrToString(r.summary)).toBe('10.0.0.0/23');
    expect(r.inputAddresses).toBe(512);
    expect(r.exact).toBe(true);
  });

  it('handles a single network and /32 host routes', () => {
    expect(cidrToString(summarize(cidrs('10.1.1.1/32')).summary)).toBe('10.1.1.1/32');
    expect(cidrToString(summarize(cidrs('10.1.1.0/32', '10.1.1.1/32')).summary)).toBe('10.1.1.0/31');
  });

  it('summarises across the 0/128 boundary to /0', () => {
    expect(cidrToString(summarize(cidrs('0.0.0.0/8', '255.0.0.0/8')).summary)).toBe('0.0.0.0/0');
  });

  it('merges adjacent blocks only when aligned', () => {
    expect(strs(aggregate(cidrs('10.0.1.0/24', '10.0.2.0/24')))).toEqual(['10.0.1.0/24', '10.0.2.0/24']);
    expect(strs(aggregate(cidrs('10.0.2.0/24', '10.0.3.0/24')))).toEqual(['10.0.2.0/23']);
    expect(aggregate([])).toEqual([]);
  });

  it('requires at least one network', () => {
    expect(() => summarize([])).toThrow(IpError);
  });
});

describe('planVlsm', () => {
  const reqs = [
    { name: 'Sales', hosts: 50 },
    { name: 'Engineering', hosts: 100 },
    { name: 'WAN1', hosts: 2 },
    { name: 'Mgmt', hosts: 10 },
  ];

  it('allocates largest-first, contiguous and aligned', () => {
    const plan = planVlsm('192.168.1.0/24', reqs);
    expect(plan.allocations.map((a) => `${a.name} ${fmt(a.network)}/${a.prefix}`)).toEqual([
      'Engineering 192.168.1.0/25',
      'Sales 192.168.1.128/26',
      'Mgmt 192.168.1.192/28',
      'WAN1 192.168.1.208/30',
    ]);
    const eng = plan.allocations[0];
    expect(fmt(eng.firstHost)).toBe('192.168.1.1');
    expect(fmt(eng.lastHost)).toBe('192.168.1.126');
    expect(fmt(eng.broadcast!)).toBe('192.168.1.127');
    expect(eng.usableHosts).toBe(126);
    expect(eng.spare).toBe(26);
    expect(plan.allocatedAddresses).toBe(212);
    expect(strs(plan.free)).toEqual(['192.168.1.212/30', '192.168.1.216/29', '192.168.1.224/27']);
    expect(plan.utilization).toBeCloseTo(82.8125);
  });

  it('every allocation sits on its own boundary and none overlap', () => {
    const plan = planVlsm('10.0.0.0/16', [
      { name: 'a', hosts: 3000 },
      { name: 'b', hosts: 700 },
      { name: 'c', hosts: 5 },
      { name: 'd', hosts: 260 },
      { name: 'e', hosts: 1 },
    ]);
    for (const a of plan.allocations) expect(a.network % blockSize(a.prefix)).toBe(0);
    const blocks = plan.allocations.map((a) => ({ network: a.network, prefix: a.prefix }));
    for (let i = 0; i < blocks.length; i++)
      for (let j = i + 1; j < blocks.length; j++) expect(cidrsOverlap(blocks[i], blocks[j])).toBe(false);
  });

  it('keeps input order for equal-size requests', () => {
    const plan = planVlsm('10.0.0.0/24', [
      { name: 'first', hosts: 20 },
      { name: 'second', hosts: 30 },
    ]);
    expect(plan.allocations.map((a) => a.name)).toEqual(['first', 'second']);
  });

  it('uses /31 for p2p links when requested', () => {
    const plan = planVlsm('10.0.0.0/29', [{ name: 'p2p', hosts: 2 }], { allowSlash31: true });
    expect(plan.allocations[0].prefix).toBe(31);
    expect(plan.allocations[0].broadcast).toBeNull();
  });

  it('fills a block exactly', () => {
    const plan = planVlsm('10.0.0.0/24', [
      { name: 'a', hosts: 126 },
      { name: 'b', hosts: 126 },
    ]);
    expect(plan.free).toEqual([]);
    expect(plan.utilization).toBe(100);
  });

  it('names unnamed subnets', () => {
    expect(planVlsm('10.0.0.0/24', [{ name: '  ', hosts: 5 }]).allocations[0].name).toBe('Subnet 1');
  });

  it('reports out-of-space and oversize requests clearly', () => {
    expect(() => planVlsm('192.168.1.0/24', [...reqs, { name: 'Extra', hosts: 100 }])).toThrow(/Out of space/);
    expect(() => planVlsm('192.168.1.0/26', [{ name: 'Huge', hosts: 100 }])).toThrow(/larger than the whole/);
  });

  it('validates the block and requirements', () => {
    expect(() => planVlsm('192.168.1.5/24', reqs)).toThrow(/host bits/);
    expect(() => planVlsm('192.168.1.0/24', [])).toThrow(IpError);
    expect(() => planVlsm('192.168.1.0/24', [{ name: 'x', hosts: 0 }])).toThrow(/at least 1/);
    expect(() => planVlsm('192.168.1.0/24', [{ name: 'x', hosts: NaN }])).toThrow(IpError);
  });
});
