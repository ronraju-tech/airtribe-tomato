/** One cart line: an item with its chosen modifiers. Prices are for display only; the API's quote is what is charged. */
export type CartLine = { key: string; itemId: string; name: string; modifierIds: string[]; modifierNames: string[]; unitPricePaise: number; qty: number };

export const lineKey = (itemId: string, modifierIds: string[]) => [itemId, ...[...modifierIds].sort()].join('+');

export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** Why a modifier choice is not allowed yet, or null when every group's min and max are met. */
export function choiceProblem(groups: { name: string; minSelect: number; maxSelect: number; modifiers: { id: string }[] }[], chosen: string[]): string | null {
  for (const g of groups) {
    const n = g.modifiers.filter((m) => chosen.includes(m.id)).length;
    if (n < g.minSelect) return `Choose ${g.minSelect === 1 ? 'one' : `at least ${g.minSelect}`} for ${g.name}`;
    if (n > g.maxSelect) return `Choose at most ${g.maxSelect} for ${g.name}`;
  }
  return null;
}
