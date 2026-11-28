import { cleanText, upperText } from './text.ts'

export const explicitNoGender = (value: unknown) => upperText(value) === 'БЕЗ ПОЛА'

export function requireCustomCharacteristics(input: {
  category: unknown; gender: unknown; color: unknown; material: unknown; length: unknown; size: unknown
}, label = 'Новый вариант') {
  const category = upperText(input.category)
  const gender = upperText(input.gender)
  const missing = [
    [category, 'тип'], [gender, 'пол'], [input.color, 'цвет'],
    [input.material, 'материал'], [input.length, 'длину'], [input.size, 'размер или возраст'],
  ].filter(([value]) => !cleanText(value)).map(([, field]) => field)
  if (missing.length) throw new Error(label + ': явно укажите ' + missing.join(', ') + '. Если характеристика не применяется, выберите «Без пола», «Без цвета», «Без размера» или «Стандарт».')
  if (!['ADULT','CHILD','ВЗРОСЛЫЙ','ДЕТСКИЙ'].includes(category)) throw new Error(label + ': выберите тип товара.')
  if (!['ЖЕН','МУЖ','БЕЗ ПОЛА'].includes(gender)) throw new Error(label + ': выберите ЖЕН, МУЖ или «Без пола».')
}
