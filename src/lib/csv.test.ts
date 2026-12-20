import { describe, expect, it } from 'vitest';
import { VLSM_CSV_HEADERS, csvEscape, toCsv, vlsmToCsv } from './csv';
import { planVlsm } from './ipv4';

describe('csv', () => {
  it('escapes commas, quotes and newlines per RFC 4180', () => {
    expect(csvEscape('plain')).toBe('plain');
    expect(csvEscape(42)).toBe('42');
    expect(csvEscape('a,b')).toBe('"a,b"');
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""');
    expect(csvEscape('line\nbreak')).toBe('"line\nbreak"');
  });

  it('builds CRLF-terminated rows', () => {
    expect(toCsv(['a', 'b'], [[1, 'x,y']])).toBe('a,b\r\n1,"x,y"\r\n');
  });

  it('exports a VLSM plan with allocations then free space', () => {
    const plan = planVlsm('192.168.1.0/24', [
      { name: 'Sales, Floor 2', hosts: 50 },
      { name: 'WAN', hosts: 2 },
    ]);
    const lines = vlsmToCsv(plan).trim().split('\r\n');
    expect(lines[0]).toBe(VLSM_CSV_HEADERS.join(','));
    expect(lines[1]).toBe('"Sales, Floor 2",50,62,12,192.168.1.0,/26,255.255.255.192,192.168.1.1,192.168.1.62,192.168.1.63');
    expect(lines[2]).toBe('WAN,2,2,0,192.168.1.64,/30,255.255.255.252,192.168.1.65,192.168.1.66,192.168.1.67');
    expect(lines.slice(3).every((l) => l.startsWith('(unallocated)'))).toBe(true);
  });

  it('writes N/A for /31 broadcast', () => {
    const csv = vlsmToCsv(planVlsm('10.0.0.0/30', [{ name: 'p2p', hosts: 2 }], { allowSlash31: true }));
    expect(csv.split('\r\n')[1].endsWith(',N/A')).toBe(true);
  });
});
