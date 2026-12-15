// GET /api/visitor-zip: our best guess at the visitor's ZIP, from the
// location Vercel attaches to every request (x-vercel-ip-postal-code). It is
// only a guess: the site shows it with "Looks right / Change ZIP" (168).
// Nothing is stored or logged.

export const dynamic = 'force-dynamic'

export function GET(request: Request): Response {
  const country = request.headers.get('x-vercel-ip-country')
  const postal = request.headers.get('x-vercel-ip-postal-code') ?? ''
  const zip = country === 'US' && /^\d{5}$/.test(postal) ? postal : null
  return Response.json({ zip }, { headers: { 'Cache-Control': 'private, no-store' } })
}
