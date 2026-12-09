import type { Lang, Paisa } from './types'

const locale = (lang: Lang) => (lang === 'bn' ? 'bn-BD' : 'en-IN')

/** Format integer paisa as taka. Whole amounts drop the decimals. */
export function formatMoney(paisa: Paisa, lang: Lang): string {
  if (!Number.isInteger(paisa)) throw new Error(`Money must be integer paisa, got ${paisa}`)
  const whole = paisa % 100 === 0
  const n = new Intl.NumberFormat(locale(lang), {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(paisa / 100)
  return `৳${n}`
}

export function formatNumber(n: number, lang: Lang): string {
  return new Intl.NumberFormat(locale(lang)).format(n)
}

export function formatDate(iso: string, lang: Lang, withTime = true): string {
  return new Intl.DateTimeFormat(locale(lang), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: 'numeric', minute: '2-digit' } : {}),
  }).format(new Date(iso))
}
