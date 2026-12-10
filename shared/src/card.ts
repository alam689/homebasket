import type { CardBrand, CardSummary } from './types'

/** Card network from the leading digits (IIN ranges). */
export function cardBrand(number: string): CardBrand {
  const n = number.replace(/\D/g, '')
  if (/^4/.test(n)) return 'VISA'
  if (/^(5[1-5]|2(2[2-9]|[3-6]\d|7[01]|720))/.test(n)) return 'MASTERCARD'
  if (/^3[47]/.test(n)) return 'AMEX'
  if (/^62/.test(n)) return 'UNIONPAY'
  return 'OTHER'
}

/** Luhn checksum: catches most mistyped card numbers. */
export function luhnValid(number: string): boolean {
  const n = number.replace(/\D/g, '')
  if (n.length < 12 || n.length > 19) return false
  let sum = 0
  for (let i = 0; i < n.length; i++) {
    let d = Number(n[n.length - 1 - i])
    if (i % 2 === 1) {
      d *= 2
      if (d > 9) d -= 9
    }
    sum += d
  }
  return sum % 10 === 0
}

export const CARD_BRAND_LABEL: Record<CardBrand, string> = { VISA: 'Visa', MASTERCARD: 'Mastercard', AMEX: 'American Express', UNIONPAY: 'UnionPay', OTHER: 'Card' }

/** "Visa debit •••• 1111" */
export const cardLabel = (c: CardSummary) => `${CARD_BRAND_LABEL[c.brand]} ${c.type === 'DEBIT' ? 'debit' : 'credit'} •••• ${c.last4}`
