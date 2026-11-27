import type { AccountType } from '../db/repo';

export const TYPE_LABEL: Record<AccountType, string> = {
  cash: 'Cash',
  bank: 'Bank',
  ewallet: 'E-wallet',
  credit: 'Credit card',
  loan: 'Loan',
  investment: 'Investment / broker',
  asset: 'Other asset (EPF, ASB, FD, property…)',
};
export const TYPE_ORDER: AccountType[] = ['cash', 'bank', 'ewallet', 'credit', 'loan', 'investment', 'asset'];

export const ASSET_CLASSES = [
  { value: 'retirement', label: 'EPF / ASB / Unit trust' },
  { value: 'property', label: 'Property / Vehicle' },
  { value: 'other', label: 'Other (FD, savings plan…)' },
] as const;

export const ACCOUNT_COLORS = ['#1F7A5A', '#3E7CB1', '#1565C0', '#E8833A', '#C2412D', '#7E57C2', '#F2B632', '#C2569B', '#26A69A', '#546E7A'];
