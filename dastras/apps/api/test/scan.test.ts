import { describe, expect, it } from 'vitest';
import { HIDDEN, asciiDigits, scan } from '../src/modules/trust/scan';

const masks = (text: string) => scan(text).changed;

describe('§19.8 contact-detail masking', () => {
  describe('Pakistani mobiles', () => {
    it.each([
      ['call me 03001234567', 'call me [hidden]'],
      ['call me 0300 1234567', 'call me [hidden]'],
      ['0300-123 4567 pe call karein', '[hidden] pe call karein'],
      ['+92 300 1234567', '[hidden]'],
      ['+923001234567', '[hidden]'],
      ['923001234567', '[hidden]'],
      ['3001234567', '[hidden]'],
      ['(0300) 123-4567', '([hidden]'],
      ['0300.123.4567', '[hidden]'],
      ['zero three zero zero 1234567', '[hidden]'],
      ['Zero Three Zero Zero one two three four five six seven', '[hidden]'],
      ['sifr teen sifr sifr 1234567', '[hidden]'],
      ['0300 ek do teen char paanch chay saat', '[hidden]'],
      ['٠٣٠٠١٢٣٤٥٦٧', '[hidden]'],
      ['میرا نمبر ۰۳۰۰۱۲۳۴۵۶۷ ہے', 'میرا نمبر [hidden] ہے'],
      ['my whatsapp is 03451234567', 'my [hidden] is [hidden]'],
    ])('%s', (input, expected) => {
      const r = scan(input);
      expect(r.masked).toBe(expected);
      expect(r.hits).toContain(input.includes('whatsapp') ? 'pk_mobile' : 'pk_mobile');
      expect(r.original).toBe(input);
    });
  });

  describe('emails and links', () => {
    it.each([
      ['mail me at ali.khan@gmail.com thanks', 'email'],
      ['ali dot khan at gmail dot com', 'email'],
      ['ali(at)gmail(dot)com', 'email'],
      ['see https://example.com/portfolio', 'link'],
      ['check www.alikhan.pk', 'link'],
      ['message wa.me/923001234567', 'link'],
      ['find me on insta @ali_fixes', 'link'],
      ['my facebook page', 'link'],
      ['add me on telegram', 'link'],
      ['visit alikhan.com/work', 'link'],
    ])('%s → %s', (input, rule) => {
      const r = scan(input);
      expect(r.changed).toBe(true);
      expect(r.hits).toContain(rule);
      expect(r.masked).toContain(HIDDEN);
    });
  });

  describe('false-positive guards', () => {
    it.each([
      'Budget is Rs 3000 for the whole job',
      'Rs 2,500 including materials',
      'Please come on 12-05-2026 at 3 pm',
      'I can do it today, no problem',
      'Need 3 fans and 2 lights fixed in a 10 marla house',
      'Do kamre aur ek kitchen ki safai',
      'Flat 4, Street 12, G-11/3',
      'Need it done within 7 days, 2 to 3 hours of work',
      'I have done 120 jobs with 4.8 stars',
      'CNIC ki copy chahiye? No, sirf kaam',
      'Phone screen repair for Samsung A52',
      'Tap is leaking at 0.5 litres per hour',
    ])('keeps "%s"', (input) => {
      expect(masks(input)).toBe(false);
    });
  });

  it('masks several things at once and keeps the rest exactly', () => {
    const r = scan('Hi! Call 0300 1234567 or email me@site.com. Thanks, Ali');
    expect(r.masked).toBe('Hi! Call [hidden] or email [hidden]. Thanks, Ali');
    expect(new Set(r.hits)).toEqual(new Set(['pk_mobile', 'email']));
  });

  it('converts Urdu digits without shifting positions', () => {
    expect(asciiDigits('۰۳۰۰')).toBe('0300');
    expect(asciiDigits('abc')).toBe('abc');
  });
});
