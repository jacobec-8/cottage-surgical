// Phone numbers for people to read and tap (owner, 2026-12-10: "704-555-0142 with a phone icon").
// Display only: what was saved stays as it was typed.

const US_LENGTH = 10

/** The 10 US digits, with or without a leading 1, else null. */
function usDigits(raw: string): string | null {
  const digits = raw.replace(/\D/g, '')
  if (digits.length === US_LENGTH) return digits
  if (digits.length === US_LENGTH + 1 && digits.startsWith('1')) return digits.slice(1)
  return null
}

/** "(704) 555-0142" → "704-555-0142". Numbers that aren't US are shown as typed. */
export function formatPhone(raw: string | null | undefined): string {
  const text = (raw ?? '').trim()
  if (!text) return ''
  // A number with its own non-US country code keeps its own grouping.
  if (text.startsWith('+') && !text.startsWith('+1')) return text
  const us = usDigits(text)
  return us ? `${us.slice(0, 3)}-${us.slice(3, 6)}-${us.slice(6)}` : text
}

/** A tel: link that dials from any phone, or null when there is nothing to dial. */
export function phoneHref(raw: string | null | undefined): string | null {
  const text = (raw ?? '').trim()
  if (!text) return null
  const intl = text.startsWith('+') && !text.startsWith('+1')
  const us = intl ? null : usDigits(text)
  if (us) return `tel:+1${us}`
  const digits = text.replace(/\D/g, '')
  if (!digits) return null
  return `tel:${intl ? '+' : ''}${digits}`
}
