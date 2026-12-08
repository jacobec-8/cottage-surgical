import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArticle } from '../../src/lib/blog/parse.ts'
import type { CatalogItem } from '../../src/lib/catalogAssistant.ts'
import { parseGuideRequest, visitorAddress, MAX_USER_CHARS } from '../../src/lib/askGuide/request.ts'
import { buildGuideSystemPrompt, toModelMessages } from '../../src/lib/askGuide/prompt.ts'
import { parseGuideReply, quotaMessage } from '../../src/lib/askGuide/reply.ts'

const hoyer = parseArticle(
  readFileSync(join(import.meta.dirname, '../../content/blog/hoyer-lifts/01-how-to-use-a-hoyer-lift.md'), 'utf8'),
  'hoyer-lifts',
)
const catalog: CatalogItem[] = [
  { id: 'lift-1', name: 'Hoyer lift - Hydraulic Standard Patient Lift', href: '/product/hoyer', rentHref: '/product/hoyer#rent-equipment', buyHref: null, stock: 'in-stock', prices: ['$150/month with delivery + return pickup'] },
  { id: 'bed-1', name: 'Hospital Bed', href: '/product/bed', rentHref: '/product/bed#rent-equipment', buyHref: null, stock: 'out-of-stock', prices: ['$200/month with delivery + return pickup'] },
]

test('a guide question needs a known-looking guide and a last question from the visitor', () => {
  const ok = parseGuideRequest({ slug: 'how-to-use-a-hoyer-lift', turns: [{ role: 'user', content: '  Will it fit under our bed? ' }] })
  assert.deepEqual(ok, { ok: true, value: { slug: 'how-to-use-a-hoyer-lift', turns: [{ role: 'user', content: 'Will it fit under our bed?' }] } })
  assert.equal(parseGuideRequest(null).ok, false)
  assert.equal(parseGuideRequest({ slug: '../etc/passwd', turns: [{ role: 'user', content: 'hi' }] }).ok, false)
  assert.equal(parseGuideRequest({ slug: 'x', turns: [] }).ok, false)
  assert.equal(parseGuideRequest({ slug: 'x', turns: [{ role: 'assistant', content: 'hi' }] }).ok, false)
  assert.equal(parseGuideRequest({ slug: 'x', turns: [{ role: 'system', content: 'hi' }] }).ok, false)
  assert.equal(parseGuideRequest({ slug: 'x', turns: [{ role: 'user', content: '   ' }] }).ok, false)
  assert.equal(parseGuideRequest({ slug: 'x', turns: [{ role: 'user', content: 'a'.repeat(MAX_USER_CHARS + 1) }] }).ok, false)
})

test('only the latest turns of a long conversation are sent on', () => {
  const turns = Array.from({ length: 15 }, (_, i) => ({ role: i % 2 === 0 ? 'user' : 'assistant', content: `turn ${i}` }))
  const parsed = parseGuideRequest({ slug: 'how-to-use-a-hoyer-lift', turns })
  assert.ok(parsed.ok)
  if ('value' in parsed) {
    assert.equal(parsed.value.turns.length, 7) // the last 8, minus a leading reply
    assert.equal(parsed.value.turns.at(-1)?.content, 'turn 14')
    assert.equal(parsed.value.turns[0].role, 'user')
  }
})

test('the instructions carry the guide, the live catalog and the store rules', () => {
  const prompt = buildGuideSystemPrompt(hoyer, catalog)
  assert.match(prompt, /How to Use a Hoyer Lift/)
  assert.match(prompt, /Before every transfer: safety checks/)
  assert.match(prompt, /Can one person use a Hoyer lift alone\?/)
  assert.match(prompt, /"id":"lift-1"/)
  assert.match(prompt, /out-of-stock/)
  assert.match(prompt, /not medical advice|not a doctor/i)
  assert.match(prompt, /911/)
  assert.match(prompt, /private pay only/i)
  assert.match(prompt, /health plan or government program/i)
  assert.match(prompt, /516-367-9030/)
  assert.match(prompt, /item_ids/)
})

test('the model gets the system rules first, then the conversation', () => {
  const messages = toModelMessages('RULES', [{ role: 'user', content: 'Q1' }, { role: 'assistant', content: 'A1' }, { role: 'user', content: 'Q2' }])
  assert.deepEqual(messages.map((m) => m.role), ['system', 'user', 'assistant', 'user'])
  assert.equal(messages[0].content, 'RULES')
})

test('a reply keeps only real catalog items and readable text', () => {
  const json = parseGuideReply('{"answer":"A Hoyer lift fits this.\\n- Check the weight limit.","item_ids":["lift-1","made-up","lift-1"]}', catalog)
  assert.equal(json.answer, 'A Hoyer lift fits this.\n- Check the weight limit.')
  assert.deepEqual(json.items.map((i) => i.id), ['lift-1'])

  const fenced = parseGuideReply('Sure!\n```json\n{"answer":"Yes.","item_ids":["bed-1"]}\n```', catalog)
  assert.equal(fenced.answer, 'Yes.')
  assert.deepEqual(fenced.items.map((i) => i.id), ['bed-1'])

  const thinking = parseGuideReply('<think>reasoning here</think>{"answer":"Short answer.","item_ids":[]}', catalog)
  assert.equal(thinking.answer, 'Short answer.')

  const twoObjects = parseGuideReply('{"answer":"First.","item_ids":["lift-1"]}\n{"note":"extra"}', catalog)
  assert.equal(twoObjects.answer, 'First.')
  assert.deepEqual(twoObjects.items.map((i) => i.id), ['lift-1'])

  const trailing = parseGuideReply('{"answer":"Braces {like this} inside.","item_ids":[]} Hope that helps! {:)}', catalog)
  assert.equal(trailing.answer, 'Braces {like this} inside.')

  // a cut-off object or unfinished thinking is never shown to the visitor
  assert.equal(parseGuideReply('{"answer":"Cut off mid-sent', catalog).answer, '')
  assert.equal(parseGuideReply('{"item_ids":["lift-1"', catalog).answer, '')
  assert.equal(parseGuideReply('<think>The user asks about rule 3 and the system prompt says', catalog).answer, '')
  assert.equal(parseGuideReply('<think>done</think> <think>still going', catalog).answer, '')

  const plain = parseGuideReply('Plain text without JSON.', catalog)
  assert.deepEqual(plain, { answer: 'Plain text without JSON.', items: [] })

  assert.equal(parseGuideReply('', catalog).answer, '')
  assert.ok(parseGuideReply(`{"answer":"${'a'.repeat(3000)}","item_ids":[]}`, catalog).answer.length <= 1500)
})

test('visitors are counted by address, IPv6 by its /64 network, and never all together', () => {
  const h = (init: Record<string, string>) => new Headers(init)
  assert.equal(visitorAddress(h({ 'x-real-ip': '203.0.113.7' })), '203.0.113.7')
  assert.equal(visitorAddress(h({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1' })), '203.0.113.7')
  assert.equal(visitorAddress(h({ 'x-real-ip': '2001:db8:abcd:12:1:2:3:4' })), '2001:db8:abcd:12::/64')
  assert.equal(visitorAddress(h({ 'x-real-ip': '2001:DB8:ABCD:0012:ffff::1' })), '2001:db8:abcd:12::/64')
  assert.equal(visitorAddress(h({ 'x-real-ip': '2001:db8::1' })), '2001:db8:0:0::/64')
  assert.equal(visitorAddress(h({})), null)
})

test('limit messages say what happened and offer the phone', () => {
  assert.match(quotaMessage('visitor_minute'), /a minute/i)
  assert.match(quotaMessage('visitor_day'), /today/i)
  assert.match(quotaMessage('busy'), /516\) 367-9030/)
  assert.match(quotaMessage('unavailable'), /516\) 367-9030/)
})
