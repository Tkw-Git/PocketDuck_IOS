// "Assign the items" on a scanned receipt -> a by-item split (pure, unit-tested). Money in sen.
import { ME, computeSplit, type SplitResult, type Who } from './split';

/** Stands for "everyone on this bill" in an item's people list. */
export const EVERYONE = '*';

export interface AssignItem {
  id: string;
  name: string;
  qty: number;
  amount: number; // sen, line total
}

export interface ReceiptSplitPlan {
  /** false = nobody else was added: save it as my bill, no split. */
  needed: boolean;
  people: Who[];
  /** item id -> who had it, with Everyone and "nobody picked" resolved. */
  assign: Record<string, Who[]>;
  itemsByPerson: Record<Who, string[]>;
  result: SplitResult | null;
}

export function planReceiptSplit(items: AssignItem[], picks: Record<string, Who[]>, total: number): ReceiptSplitPlan {
  const others = [...new Set(items.flatMap((i) => picks[i.id] ?? []).filter((w) => w !== ME && w !== EVERYONE))];
  if (!others.length) return { needed: false, people: [ME], assign: {}, itemsByPerson: {}, result: null };
  const people: Who[] = [ME, ...others];
  const assign: Record<string, Who[]> = {};
  const itemsByPerson: Record<Who, string[]> = {};
  for (const it of items) {
    const p = picks[it.id] ?? [];
    // Everyone = all people on the bill; an item nobody was picked for is mine.
    const who = p.includes(EVERYONE) ? people : p.length ? [...new Set(p)] : [ME];
    assign[it.id] = who;
    const label = it.qty > 1 ? `${it.name} ×${it.qty}` : it.name;
    for (const w of who) (itemsByPerson[w] ??= []).push(label);
  }
  const result = computeSplit({
    total,
    mode: 'item',
    people,
    payer: ME,
    items: items.map((i) => ({ id: i.id, name: i.name, amount: i.amount })),
    assign,
  });
  return { needed: true, people, assign, itemsByPerson, result };
}
