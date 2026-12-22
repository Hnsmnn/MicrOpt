export type Group = 'makro' | 'vitamin' | 'mineral'
export interface Nutrient { id: string; name: string; unit: string; group: Group; hidden?: boolean }
const n = (id: string, name: string, unit: string, group: Group, hidden = false): Nutrient => ({ id, name, unit, group, hidden })

/** Alle Werte werden intern in genau diesen Einheiten geführt (Lebensmittel: je 100 g). */
export const NUTRIENTS: Nutrient[] = [
  n('kcal', 'Energie', 'kcal', 'makro'), n('protein', 'Eiweiß', 'g', 'makro'), n('carbs', 'Kohlenhydrate', 'g', 'makro'),
  n('sugar', 'davon Zucker', 'g', 'makro'), n('fat', 'Fett', 'g', 'makro'), n('satFat', 'davon gesättigt', 'g', 'makro'),
  n('fiber', 'Ballaststoffe', 'g', 'makro'), n('la', 'Linolsäure (n-6)', 'g', 'makro'), n('ala', 'α-Linolensäure (n-3)', 'g', 'makro'),
  n('epaDha', 'EPA + DHA (n-3)', 'mg', 'makro'), n('alcohol', 'Alkohol', 'g', 'makro'), n('water', 'Wasser', 'g', 'makro', true),
  n('vitA', 'Vitamin A', 'µg', 'vitamin'), n('retinol', 'Retinol (präformiertes Vitamin A)', 'µg', 'vitamin', true),
  n('vitD', 'Vitamin D', 'µg', 'vitamin'), n('vitE', 'Vitamin E', 'mg', 'vitamin'), n('vitK', 'Vitamin K', 'µg', 'vitamin'),
  n('b1', 'Vitamin B1 (Thiamin)', 'mg', 'vitamin'), n('b2', 'Vitamin B2 (Riboflavin)', 'mg', 'vitamin'),
  n('niacin', 'Niacin (B3)', 'mg', 'vitamin'), n('b5', 'Pantothensäure (B5)', 'mg', 'vitamin'), n('b6', 'Vitamin B6', 'mg', 'vitamin'),
  n('biotin', 'Biotin (B7)', 'µg', 'vitamin'), n('folate', 'Folat (B9)', 'µg', 'vitamin'),
  n('folicAcid', 'Folsäure (synthetisch)', 'µg', 'vitamin', true), n('b12', 'Vitamin B12', 'µg', 'vitamin'),
  n('vitC', 'Vitamin C', 'mg', 'vitamin'), n('choline', 'Cholin', 'mg', 'vitamin'),
  n('na', 'Natrium', 'mg', 'mineral'), n('cl', 'Chlorid', 'mg', 'mineral'), n('k', 'Kalium', 'mg', 'mineral'),
  n('ca', 'Calcium', 'mg', 'mineral'), n('p', 'Phosphor', 'mg', 'mineral'), n('mg', 'Magnesium', 'mg', 'mineral'),
  n('fe', 'Eisen', 'mg', 'mineral'), n('zn', 'Zink', 'mg', 'mineral'), n('i', 'Jod', 'µg', 'mineral'),
  n('se', 'Selen', 'µg', 'mineral'), n('cu', 'Kupfer', 'mg', 'mineral'), n('mn', 'Mangan', 'mg', 'mineral'),
  n('f', 'Fluorid', 'mg', 'mineral'), n('cr', 'Chrom', 'µg', 'mineral'), n('mo', 'Molybdän', 'µg', 'mineral'),
]
export const NUTRIENT = Object.fromEntries(NUTRIENTS.map(x => [x.id, x])) as Record<string, Nutrient>
/** Fehlender Schlüssel = unbekannt, niemals 0. */
export type Values = Record<string, number>
export const isMicro = (id: string) => NUTRIENT[id]?.group !== 'makro'

export function fmt(v: number | undefined | null): string {
  if (v == null) return '?'
  const digits = v >= 100 ? 0 : v >= 10 ? 1 : 2
  return v.toLocaleString('de-DE', { maximumFractionDigits: digits })
}
