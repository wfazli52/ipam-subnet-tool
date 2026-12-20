import { describe, expect, it } from 'vitest';
import { calculateSubnet, parseAddressWithPrefix, parseIPv4 } from './ipv4';
import { QUESTION_KINDS, checkAnswer, generateQuestion, magicNumberExplanation, mulberry32, type Question } from './quiz';

describe('mulberry32', () => {
  it('is deterministic for a seed and stays in [0, 1)', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 1000; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
});

describe('generateQuestion', () => {
  it('produces every question kind and each answer checks as correct', () => {
    const rng = mulberry32(2024);
    const seen = new Set<string>();
    for (let i = 0; i < 2000; i++) {
      const q = generateQuestion(rng);
      seen.add(q.kind);
      expect(q.prompt.length).toBeGreaterThan(10);
      expect(q.explanation.length).toBeGreaterThan(10);
      expect(checkAnswer(q, q.answer)).toBe(true);
    }
    expect(seen.size).toBe(QUESTION_KINDS.length);
  });

  it('respects the selected kinds', () => {
    const rng = mulberry32(7);
    for (let i = 0; i < 100; i++) expect(generateQuestion(rng, ['wildcard']).kind).toBe('wildcard');
    expect(() => generateQuestion(rng, [])).toThrow();
  });

  it('address answers agree with the calculator', () => {
    const rng = mulberry32(99);
    for (let i = 0; i < 300; i++) {
      const q = generateQuestion(rng, ['network', 'broadcast', 'firstHost', 'lastHost']);
      const cidr = q.prompt.match(/of (\S+)\?$/)![1];
      const { address, prefix } = parseAddressWithPrefix(cidr);
      const info = calculateSubnet(address, prefix);
      const expected = { network: info.network, broadcast: info.broadcast, firstHost: info.firstHost, lastHost: info.lastHost }[
        q.kind as 'network'
      ];
      expect(parseIPv4(q.answer)).toBe(expected);
    }
  });
});

describe('checkAnswer', () => {
  const q = (format: Question['format'], answer: string): Question => ({ kind: 'mask', prompt: '', answer, format, explanation: '' });

  it('compares IPv4 answers numerically and ignores whitespace', () => {
    expect(checkAnswer(q('ipv4', '10.0.0.0'), ' 10.0.0.0 ')).toBe(true);
    expect(checkAnswer(q('ipv4', '10.0.0.0'), '10.0.0.1')).toBe(false);
    expect(checkAnswer(q('ipv4', '10.0.0.0'), 'banana')).toBe(false);
    expect(checkAnswer(q('ipv4', '10.0.0.0'), '')).toBe(false);
  });

  it('accepts numbers with thousands separators', () => {
    expect(checkAnswer(q('number', '65534'), '65,534')).toBe(true);
    expect(checkAnswer(q('number', '65534'), '65534.0')).toBe(false);
    expect(checkAnswer(q('number', '62'), '-62')).toBe(false);
  });

  it('accepts /n, n or a mask for prefix questions', () => {
    const p = q('prefix', '/26');
    expect(checkAnswer(p, '/26')).toBe(true);
    expect(checkAnswer(p, '26')).toBe(true);
    expect(checkAnswer(p, '/ 26')).toBe(true);
    expect(checkAnswer(p, '255.255.255.192')).toBe(true);
    expect(checkAnswer(p, '/27')).toBe(false);
    expect(checkAnswer(p, '255.0.255.0')).toBe(false);
  });

  it('accepts a mask or /n for mask questions', () => {
    const m = q('mask', '255.255.252.0');
    expect(checkAnswer(m, '255.255.252.0')).toBe(true);
    expect(checkAnswer(m, '/22')).toBe(true);
    expect(checkAnswer(m, '255.255.255.0')).toBe(false);
  });
});

describe('magicNumberExplanation', () => {
  it('walks through the block-size method', () => {
    const text = magicNumberExplanation(parseIPv4('172.16.45.200'), 21);
    expect(text).toContain('255.255.248.0');
    expect(text).toContain('block size = 256 − 248 = 8');
    expect(text).toContain('40–47');
    expect(text).toContain('Network 172.16.40.0, broadcast 172.16.47.255');
  });

  it('omits broadcast for /31 and /32', () => {
    expect(magicNumberExplanation(parseIPv4('10.0.0.1'), 31)).not.toContain('broadcast');
    expect(magicNumberExplanation(parseIPv4('10.0.0.1'), 32)).not.toContain('broadcast');
  });
});
