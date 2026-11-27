import type { SQLiteDatabase } from 'expo-sqlite';
import * as repo from '../db/repo';
import { budgetPace, type Pace } from '../lib/budget';
import { daysInMonth, monthOf, today } from '../lib/dates';

export interface BudgetLine {
  category: repo.Category;
  pace: Pace;
}

export interface BudgetOverview {
  lines: BudgetLine[];
  total: Pace | null;
}

/** Pace for every budgeted top-level category. Past months use the last day; future months day 1. */
export async function budgetOverview(db: SQLiteDatabase, month: string): Promise<BudgetOverview> {
  const [budgets, spend, cats] = await Promise.all([repo.listBudgets(db), repo.categorySpend(db, month), repo.listCategories(db)]);
  const t = today();
  const cur = monthOf(t);
  const day = month === cur ? Number(t.slice(8)) : month < cur ? daysInMonth(month) : 1;
  const spent = new Map(spend.map((r) => [r.category_id, r.total]));
  const catMap = new Map(cats.map((c) => [c.id, c]));
  const lines = budgets
    .filter((b) => catMap.has(b.category_id))
    .map((b) => ({ category: catMap.get(b.category_id)!, pace: budgetPace(spent.get(b.category_id) ?? 0, b.amount, month, day) }))
    .sort((a, b) => b.pace.ratio - a.pace.ratio);
  const totalBudget = lines.reduce((s, l) => s + l.pace.budget, 0);
  const totalSpent = lines.reduce((s, l) => s + l.pace.spent, 0);
  return { lines, total: totalBudget ? budgetPace(totalSpent, totalBudget, month, day) : null };
}
