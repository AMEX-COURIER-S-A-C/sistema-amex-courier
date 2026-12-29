import { describe, expect, it } from 'vitest';
import { parseMoney, parseMoneyOrZero, roundMoney } from '@/lib/utils/money';

describe('Shared money & weight parser (prevents 1,000x underbilling)', () => {
  it('parses US/Peru thousands comma formats correctly', () => {
    expect(parseMoney('$1,250.00')).toBe(1250);
    expect(parseMoney('1,250.50')).toBe(1250.5);
    expect(parseMoney('$1,250')).toBe(1250);
    expect(parseMoney('S/ 1,250.75')).toBe(1250.75);
    expect(parseMoney('1,250,000')).toBe(1250000);
    expect(parseMoney('USD 3,420.10')).toBe(3420.1);
  });

  it('parses European/Latin decimal comma formats correctly', () => {
    expect(parseMoney('1.250,50')).toBe(1250.5);
    expect(parseMoney('2,78')).toBe(2.78);
    expect(parseMoney('15,5')).toBe(15.5);
    expect(parseMoney('1.250.000')).toBe(1250000);
  });

  it('handles plain numbers, empty values, and rejects invalid/negative strings', () => {
    expect(parseMoney(42.5)).toBe(42.5);
    expect(parseMoney('0')).toBe(0);
    expect(parseMoney('')).toBeNull();
    expect(parseMoney(null)).toBeNull();
    expect(parseMoney('abc')).toBeNull();
    expect(parseMoney('-50')).toBeNull();
    expect(parseMoney('-50', { allowNegative: true })).toBe(-50);
    expect(parseMoneyOrZero('$1,250.00')).toBe(1250);
    expect(parseMoneyOrZero('invalid')).toBe(0);
  });

  it('rounds monetary values cleanly to 2 decimal places', () => {
    expect(roundMoney(1.005)).toBe(1.01);
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
    expect(roundMoney(NaN)).toBe(0);
  });
});
