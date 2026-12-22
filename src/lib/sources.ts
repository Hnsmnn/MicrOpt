import type { Food, Profile } from './db'

/** Alltägliche Lebensmittel mit üblicher Portion in g. Bewusst kuratiert: ein reines Ranking über den BLS
 *  liefert Unpassendes (Lebertran für Veganer, Nori als Jod- und B12-Quelle, Leber bei Kinderwunsch).
 *  Portionen sind gerundete Haushaltsmengen. v = vegan, o = Milch/Ei, f = Fisch/Fleisch. */
const PORTIONS: Record<'v' | 'o' | 'f', Record<string, number>> = {
  v: {
    C133000: 50, G770432: 150, H742132: 150, H861000: 125, H841400: 200, G322132: 200, G312132: 200, G210132: 200, G332132: 200, G343132: 200,
    G543100: 150, G620100: 100, G561100: 150, K110132: 200, F503100: 120, F603100: 150, F514100: 75, F301100: 150, F323100: 125, F502100: 100, F201400: 40,
    H210100: 30, H120100: 30, H130100: 30, H170100: 30, H310100: 30, H430100: 30, H410400: 15, H420100: 15, H110800: 20, Q180000: 10, Q160000: 10, Q310000: 10, Q320000: 10, Q120000: 10,
    B101000: 100, C118032: 180, C334032: 180, K701182: 150, G760232: 150, C341032: 150, K762400: 10, R114000: 3,
  },
  o: { M111300: 200, M141300: 150, M713100: 150, M402600: 30, M304600: 30, M306400: 20, M602600: 30, Y740162: 60 },
  f: { T410132: 125, T107600: 75, T204132: 150, T102132: 125, U216182: 125, U010182: 125, U611162: 125, V416182: 125 },
}
export interface SourceHit { food: Food; portion: number; value: number }
export function sources(foods: Food[], id: string, p: Profile, limit = 6): SourceHit[] {
  const table = { ...PORTIONS.v, ...(p.diet !== 'vegan' && PORTIONS.o), ...(p.diet === 'mixed' && PORTIONS.f) }
  return foods.flatMap(food => {
    const portion = food.source === 'bls' ? table[food.id.slice(4)] : undefined, v = food.per100[id]
    // Jodsalz nur für Jod nennen, sonst würde es als Mineralstoffquelle auftauchen
    if (!portion || !v || (food.id === 'bls:R114000' && id !== 'i')) return []
    if (food.id === 'bls:G210132' && id === 'ca') return [] // Spinat: Calcium wegen Oxalat kaum verwertbar
    return [{ food, portion, value: v * portion / 100 }]
  }).sort((a, b) => b.value - a.value).slice(0, limit)
}
export const curatedCodes = () => Object.values(PORTIONS).flatMap(t => Object.keys(t))
