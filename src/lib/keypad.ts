// Pure logic for the in-app number keypad (a small calculator).
// The value is a plain string of numbers and operators, e.g. "12.5+3×2": digits, at most one "." per
// number, and the operators + - × ÷. Never a comma, so it always means what the display shows.

export type KeypadOp = '+' | '-' | '×' | '÷';
export type KeypadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | KeypadOp | '=' | 'back' | 'clear';

export type KeypadOptions = {
  /** Decimal places allowed per number and in the result (2 for money, more for unit quantities). */
  decimals?: number;
  /** Largest number or result allowed. */
  max?: number;
};

export const MONEY_MAX = 9_999_999.99;
const OPS: KeypadOp[] = ['+', '-', '×', '÷'];
const MAX_LENGTH = 40;

const isOp = (c: string | undefined): c is KeypadOp => !!c && (OPS as string[]).includes(c);

/** The number being typed: everything after the last operator. */
function lastNumber(value: string): string {
  const m = value.match(/[0-9.]*$/);
  return m ? m[0] : '';
}

/** Evaluate "12.5+3×2" with × ÷ before + -. A trailing operator is ignored. Null when invalid or ÷0. */
export function evaluate(value: string): number | null {
  let v = value;
  while (isOp(v.slice(-1))) v = v.slice(0, -1);
  if (v.endsWith('.')) v = v.slice(0, -1);
  if (v === '') return null;
  const tokens = v.match(/\d+(?:\.\d*)?|\.\d+|[+\-×÷]/g);
  if (!tokens || tokens.join('') !== v) return null;
  // First pass: × and ÷.
  const terms: (number | KeypadOp)[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (isOp(t)) {
      terms.push(t);
      continue;
    }
    let n = Number(t);
    if (!Number.isFinite(n)) return null;
    while (tokens[i + 1] === '×' || tokens[i + 1] === '÷') {
      const op = tokens[i + 1];
      const rhs = Number(tokens[i + 2]);
      if (!Number.isFinite(rhs)) return null;
      if (op === '÷' && rhs === 0) return null;
      n = op === '×' ? n * rhs : n / rhs;
      i += 2;
    }
    terms.push(n);
  }
  // Second pass: + and -.
  let total = terms[0] as number;
  for (let i = 1; i < terms.length; i += 2) {
    const n = terms[i + 1] as number;
    total = terms[i] === '+' ? total + n : total - n;
  }
  return Number.isFinite(total) ? total : null;
}

/** True when the value is a sum to work out ("12+3"), not a single number. */
export function hasOperator(value: string): boolean {
  return /[0-9.][+\-×÷]/.test(value);
}

/** Round to `decimals` places and drop trailing zeros: 18.000 → "18", 12.5 → "12.5". */
function toPlain(n: number, decimals: number): string {
  return String(Number(n.toFixed(decimals)));
}

/** Apply one key press. `rejected` is true when the key was ignored (too many decimals, over the max, ÷0…). */
export function applyKey(current: string, key: KeypadKey, opts: KeypadOptions = {}): { value: string; rejected: boolean } {
  const decimals = opts.decimals ?? 2;
  const max = opts.max ?? MONEY_MAX;
  const keep = { value: current, rejected: true };
  const last = current.slice(-1);

  if (key === 'clear') return { value: '', rejected: false };
  if (key === 'back') return { value: current.slice(0, -1), rejected: current === '' };

  if (key === '=') {
    if (!hasOperator(current)) return keep;
    const r = evaluate(current);
    if (r === null || r <= 0 || r > max) return keep;
    return { value: toPlain(r, decimals), rejected: false };
  }

  if (isOp(key)) {
    if (current === '' || current === '.') return keep;
    if (isOp(last)) return { value: current.slice(0, -1) + key, rejected: false }; // swap operator
    if (current.length >= MAX_LENGTH) return keep;
    const base = last === '.' ? current.slice(0, -1) : current;
    return { value: base + key, rejected: false };
  }

  if (current.length >= MAX_LENGTH) return keep;
  const num = lastNumber(current);
  const head = current.slice(0, current.length - num.length);

  if (key === '.') {
    if (decimals === 0 || num.includes('.')) return keep;
    return { value: head + (num === '' ? '0.' : `${num}.`), rejected: false };
  }

  // A single digit, added to the number being typed.
  const dot = num.indexOf('.');
  if (dot >= 0 && num.length - dot - 1 >= decimals) return keep;
  const nextNum = num === '0' ? key : `${num}${key}`;
  if (Number(nextNum) > max) return keep;
  return { value: head + nextNum, rejected: false };
}

/** Value of a keypad string as a number: works out sums, 0 when empty or invalid. */
export function keypadNumber(value: string): number {
  const n = evaluate(value);
  return n !== null && Number.isFinite(n) ? n : 0;
}

/** Keypad string → cents, or null when it is not a positive amount within the max. */
export function keypadCents(value: string, max = MONEY_MAX): number | null {
  const n = evaluate(value);
  if (n === null || n <= 0 || n > max) return null;
  return Math.round(n * 100);
}

/** Keypad string → plain number string (sums worked out), "" when empty or invalid. */
export function resolveKeypad(value: string, decimals = 2): string {
  if (!hasOperator(value)) return value.endsWith('.') ? value.slice(0, -1) : value;
  const n = evaluate(value);
  return n === null ? '' : toPlain(n, decimals);
}

function groupNumber(num: string): string {
  const [int, frac] = num.split('.');
  const grouped = (int || '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return frac === undefined ? grouped : `${grouped}.${frac}`;
}

/** Live display with thousands separators, keeping what was typed: "1234.5+20" → "1,234.5 + 20". */
export function formatKeypad(value: string): string {
  if (value === '') return '0.00';
  return value
    .split(/([+\-×÷])/)
    .map((part) => (isOp(part) ? ` ${part === '-' ? '−' : part} ` : part === '' ? '' : groupNumber(part)))
    .join('')
    .trim();
}

/** Keypad string for stored cents: 1250 → "12.50", 0 → "". */
export function centsToKeypad(cents: number): string {
  return cents > 0 ? (cents / 100).toFixed(2) : '';
}
