// Category tree rules: at most two levels (parent › sub-category).

export interface CatNode {
  id: string;
  parent_id: string | null;
  kind: string;
  name: string;
}

/** Returns why `id` can't be put inside `parentId`, or null when it can. `id` is undefined for a new category. */
export function nestingError(cats: CatNode[], id: string | undefined, parentId: string | null | undefined): string | null {
  if (!parentId) return null;
  if (parentId === id) return "A category can't be inside itself.";
  const parent = cats.find((c) => c.id === parentId);
  if (!parent) return 'That parent category no longer exists.';
  if (parent.parent_id) return `"${parent.name}" is already a sub-category. Pick a top-level category.`;
  const self = id ? cats.find((c) => c.id === id) : undefined;
  if (self && parent.kind !== self.kind) return 'Expense and income categories can’t be mixed.';
  const children = id ? cats.filter((c) => c.parent_id === id) : [];
  if (children.length) {
    const names = children.slice(0, 3).map((c) => c.name).join(', ');
    return `This category has its own sub-categories (${names}${children.length > 3 ? ', …' : ''}). Move them out first — only two levels are allowed.`;
  }
  return null;
}
