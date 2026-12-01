import { useState } from 'react';

/** Country codes; Italy is the default. */
export const COUNTRY_CODES: { code: string; label: string }[] = [
  { code: '+39', label: 'Italy' },
  { code: '+91', label: 'India' },
  { code: '+92', label: 'Pakistan' },
  { code: '+880', label: 'Bangladesh' },
  { code: '+977', label: 'Nepal' },
  { code: '+94', label: 'Sri Lanka' },
  { code: '+44', label: 'United Kingdom' },
  { code: '+49', label: 'Germany' },
  { code: '+33', label: 'France' },
  { code: '+34', label: 'Spain' },
  { code: '+351', label: 'Portugal' },
  { code: '+30', label: 'Greece' },
  { code: '+41', label: 'Switzerland' },
  { code: '+43', label: 'Austria' },
  { code: '+32', label: 'Belgium' },
  { code: '+31', label: 'Netherlands' },
  { code: '+971', label: 'UAE' },
  { code: '+966', label: 'Saudi Arabia' },
  { code: '+974', label: 'Qatar' },
  { code: '+965', label: 'Kuwait' },
  { code: '+968', label: 'Oman' },
  { code: '+1', label: 'USA / Canada' },
  { code: '+61', label: 'Australia' },
];

export const DEFAULT_COUNTRY_CODE = '+39';

/** Splits "+39 333…" into code and number. A number saved without "+" keeps no code. */
export function splitPhone(value?: string | null): { code: string; number: string } {
  const text = (value ?? '').trim().replace(/^\[[^\]]*\]\s*/, '');
  if (!text) return { code: DEFAULT_COUNTRY_CODE, number: '' };
  if (!text.startsWith('+')) return { code: '', number: text };
  const spaced = /^(\+\d{1,4})\s+(.*)$/.exec(text);
  if (spaced) return { code: spaced[1], number: spaced[2] };
  const known = [...COUNTRY_CODES].sort((a, b) => b.code.length - a.code.length).find((c) => text.startsWith(c.code));
  return known ? { code: known.code, number: text.slice(known.code.length) } : { code: '', number: text };
}

/** Country code first, then the number. The value sent to the API is "+39 3331234567". */
export function PhoneInput({ id, value, onChange, required = false, codeLabel }: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  codeLabel: string;
}) {
  const initial = splitPhone(value);
  const [code, setCode] = useState(initial.code || DEFAULT_COUNTRY_CODE);
  const [number, setNumber] = useState(initial.number);

  function emit(nextCode: string, nextNumber: string) {
    const n = nextNumber.trim();
    onChange(n ? `${nextCode} ${n}` : '');
  }

  return (
    <div className="phone-input" style={{ display: 'flex', gap: 8 }}>
      <select
        aria-label={codeLabel}
        className="input"
        style={{ width: 132, flex: 'none' }}
        value={code}
        onChange={(e) => { setCode(e.target.value); emit(e.target.value, number); }}
      >
        {COUNTRY_CODES.map((c) => <option key={c.code + c.label} value={c.code}>{c.code} {c.label}</option>)}
      </select>
      <input
        id={id}
        className="input"
        type="tel"
        inputMode="tel"
        autoComplete="tel-national"
        style={{ flex: 1, minWidth: 0 }}
        value={number}
        required={required}
        placeholder="333 123 4567"
        onChange={(e) => { setNumber(e.target.value.replace(/[^\d\s\-()]/g, '')); emit(code, e.target.value.replace(/[^\d\s\-()]/g, '')); }}
      />
    </div>
  );
}
