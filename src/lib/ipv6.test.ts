import { describe, expect, it } from 'vitest';
import { IpError } from './ipv4';
import {
  IPV6_MAX,
  calculateIPv6,
  compressIPv6,
  eui64,
  expandIPv6,
  ipv6CidrToString,
  ipv6Type,
  isValidIPv6,
  parseIPv6,
  parseIPv6Cidr,
  prefixToMask6,
  splitIPv6,
} from './ipv6';

describe('parseIPv6', () => {
  it('parses full, compressed and mixed-case forms to the same value', () => {
    const v = parseIPv6('2001:0db8:0000:0000:0000:ff00:0042:8329');
    expect(parseIPv6('2001:db8::ff00:42:8329')).toBe(v);
    expect(parseIPv6('2001:DB8:0:0:0:FF00:42:8329')).toBe(v);
    expect(parseIPv6('[2001:db8::ff00:42:8329]')).toBe(v);
  });

  it('handles the all-zeros, loopback and all-ones addresses', () => {
    expect(parseIPv6('::')).toBe(0n);
    expect(parseIPv6('::1')).toBe(1n);
    expect(parseIPv6('ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff')).toBe(IPV6_MAX);
  });

  it('handles :: at the start, middle and end', () => {
    expect(expandIPv6('fe80::')).toBe('fe80:0000:0000:0000:0000:0000:0000:0000');
    expect(expandIPv6('::ffff')).toBe('0000:0000:0000:0000:0000:0000:0000:ffff');
    expect(expandIPv6('1:2:3::6:7:8')).toBe('0001:0002:0003:0000:0000:0006:0007:0008');
    expect(expandIPv6('1:2:3:4:5:6:7::')).toBe('0001:0002:0003:0004:0005:0006:0007:0000');
  });

  it('parses embedded IPv4 tails', () => {
    expect(expandIPv6('::ffff:192.0.2.1')).toBe('0000:0000:0000:0000:0000:ffff:c000:0201');
    expect(expandIPv6('64:ff9b::10.0.0.1')).toBe('0064:ff9b:0000:0000:0000:0000:0a00:0001');
    expect(expandIPv6('::1.2.3.4')).toBe('0000:0000:0000:0000:0000:0000:0102:0304');
    expect(expandIPv6('1:2:3:4:5:6:1.2.3.4')).toBe('0001:0002:0003:0004:0005:0006:0102:0304');
  });

  it.each([
    '',
    ':',
    ':::',
    '1::2::3',
    '1:2:3:4:5:6:7',
    '1:2:3:4:5:6:7:8:9',
    '1:2:3:4:5:6:7:8::',
    '12345::1',
    'g::1',
    ':1::',
    '1:::2',
    'fe80::1%eth0',
    '::ffff:300.1.1.1',
    '1.2.3.4',
    '2001:db8::/64',
  ])('rejects %j', (bad) => {
    expect(() => parseIPv6(bad)).toThrow(IpError);
    expect(isValidIPv6(bad)).toBe(false);
  });
});

describe('compressIPv6 (RFC 5952)', () => {
  it.each([
    ['2001:0db8:0000:0000:0000:ff00:0042:8329', '2001:db8::ff00:42:8329'],
    ['0000:0000:0000:0000:0000:0000:0000:0000', '::'],
    ['0000:0000:0000:0000:0000:0000:0000:0001', '::1'],
    ['fe80:0000:0000:0000:0202:b3ff:fe1e:8329', 'fe80::202:b3ff:fe1e:8329'],
    // A single zero group is NOT compressed.
    ['2001:db8:0:1:1:1:1:1', '2001:db8:0:1:1:1:1:1'],
    // Longest run wins.
    ['2001:0:0:1:0:0:0:1', '2001:0:0:1::1'],
    // On a tie, the first run wins.
    ['2001:db8:0:0:1:0:0:1', '2001:db8::1:0:0:1'],
    ['1:0:0:0:0:0:0:0', '1::'],
    ['FFFF:FFFF:FFFF:FFFF:FFFF:FFFF:FFFF:FFFF', 'ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff'],
    ['0:0:0:0:0:ffff:c000:0201', '::ffff:192.0.2.1'],
  ])('%s -> %s', (input, expected) => {
    expect(compressIPv6(input)).toBe(expected);
  });

  it('expand and compress are inverse', () => {
    for (const a of ['2001:db8::1', '::', 'fe80::1:2', '1:2:3:4:5:6:7:8', 'ff02::1:ff00:1']) {
      expect(compressIPv6(expandIPv6(a))).toBe(a);
    }
  });
});

describe('prefixes, types and calculator', () => {
  it('builds masks', () => {
    expect(prefixToMask6(0)).toBe(0n);
    expect(prefixToMask6(128)).toBe(IPV6_MAX);
    expect(expandIPv6(prefixToMask6(64))).toBe('ffff:ffff:ffff:ffff:0000:0000:0000:0000');
    expect(() => prefixToMask6(129)).toThrow(IpError);
  });

  it('parses CIDR and optionally rejects host bits', () => {
    expect(ipv6CidrToString(parseIPv6Cidr('2001:db8:abcd:12::1/64').cidr)).toBe('2001:db8:abcd:12::/64');
    expect(() => parseIPv6Cidr('2001:db8::1/64', true)).toThrow(/did you mean 2001:db8::\/64/);
    expect(() => parseIPv6Cidr('2001:db8::1')).toThrow(/prefix/);
    expect(() => parseIPv6Cidr('2001:db8::/abc')).toThrow(IpError);
    expect(() => parseIPv6Cidr('2001:db8::/200')).toThrow(IpError);
  });

  it.each([
    ['::', 'Unspecified'],
    ['::1', 'Loopback'],
    ['::ffff:10.0.0.1', 'IPv4-mapped'],
    ['2001:db8::1', 'Documentation'],
    ['2607:f8b0::1', 'Global unicast'],
    ['fd12:3456::1', 'Unique local (ULA)'],
    ['fe80::1', 'Link-local'],
    ['ff02::1', 'Multicast'],
    ['4000::1', 'Reserved / unassigned'],
  ])('%s is %s', (a, type) => expect(ipv6Type(parseIPv6(a))).toBe(type));

  it('calculates a /48 site prefix', () => {
    const r = calculateIPv6('2001:DB8:ABCD:0012::1/48');
    expect(r.cidr).toBe('2001:db8:abcd::/48');
    expect(r.compressed).toBe('2001:db8:abcd:12::1');
    expect(r.lastCompressed).toBe('2001:db8:abcd:ffff:ffff:ffff:ffff:ffff');
    expect(r.totalAddresses).toBe(1n << 80n);
    expect(r.slash64Count).toBe(65536n);
    expect(r.type).toBe('Documentation');
  });

  it('handles /64, /127 and /128', () => {
    expect(calculateIPv6('2001:db8::5/64').slash64Count).toBe(1n);
    const p2p = calculateIPv6('2001:db8::1/127');
    expect(p2p.totalAddresses).toBe(2n);
    expect(p2p.slash64Count).toBeNull();
    const host = calculateIPv6('2001:db8::1/128');
    expect(host.networkCompressed).toBe('2001:db8::1');
    expect(host.lastCompressed).toBe('2001:db8::1');
    expect(host.totalAddresses).toBe(1n);
  });
});

describe('splitIPv6', () => {
  const block = parseIPv6Cidr('2001:db8:abcd::/48').cidr;

  it('splits a /48 into /64 LANs', () => {
    const r = splitIPv6(block, 64, 4);
    expect(r.count).toBe(65536n);
    expect(r.subnets.map(ipv6CidrToString)).toEqual([
      '2001:db8:abcd::/64',
      '2001:db8:abcd:1::/64',
      '2001:db8:abcd:2::/64',
      '2001:db8:abcd:3::/64',
    ]);
  });

  it('pages through with an offset and stops at the end', () => {
    const r = splitIPv6(block, 64, 4, 65534n);
    expect(r.subnets.map(ipv6CidrToString)).toEqual(['2001:db8:abcd:fffe::/64', '2001:db8:abcd:ffff::/64']);
  });

  it('handles astronomically large counts without overflow', () => {
    const r = splitIPv6(parseIPv6Cidr('::/0').cidr, 64, 1);
    expect(r.count).toBe(1n << 64n);
  });

  it('validates arguments', () => {
    expect(() => splitIPv6(block, 32)).toThrow(IpError);
    expect(() => splitIPv6(block, 64, 4, 70000n)).toThrow(IpError);
    expect(() => splitIPv6(block, 129)).toThrow(IpError);
  });
});

describe('eui64', () => {
  it('builds a modified EUI-64 interface ID (flips the U/L bit, inserts fffe)', () => {
    expect(eui64('00:1A:2B:3C:4D:5E').interfaceId).toBe('21a:2bff:fe3c:4d5e');
    expect(eui64('001a.2b3c.4d5e').interfaceId).toBe('21a:2bff:fe3c:4d5e');
    expect(eui64('00-1a-2b-3c-4d-5e').interfaceId).toBe('21a:2bff:fe3c:4d5e');
  });

  it('flips the bit back off when it is already set', () => {
    expect(eui64('02:00:00:00:00:01').interfaceId).toBe('0:ff:fe00:1');
  });

  it('combines with a /64 prefix', () => {
    expect(eui64('00:1A:2B:3C:4D:5E', '2001:db8:1:1::/64').address).toBe('2001:db8:1:1:21a:2bff:fe3c:4d5e');
    expect(eui64('00:1A:2B:3C:4D:5E', '2001:db8:1:1::').address).toBe('2001:db8:1:1:21a:2bff:fe3c:4d5e');
  });

  it('rejects bad MACs and non-/64 prefixes', () => {
    expect(() => eui64('00:1A:2B:3C:4D')).toThrow(IpError);
    expect(() => eui64('00:1A:2B:3C:4D:ZZ')).toThrow(IpError);
    expect(() => eui64('00:1A-2B:3C:4D:5E:')).toThrow(IpError);
    expect(() => eui64('00:1A:2B:3C:4D:5E', '2001:db8::/48')).toThrow(/64/);
  });
});
