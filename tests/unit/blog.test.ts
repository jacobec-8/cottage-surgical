import assert from 'node:assert/strict'
import test from 'node:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { headingId, parseArticle, parseFrontMatter, readMinutes, stripMarkdown } from '../../src/lib/blog/parse.ts'
import { BLOG_TOPICS, matchTopicProduct, topicForFolder } from '../../src/lib/blog/topics.ts'
import { INFO_LINKS } from '../../src/components/shop/headerNav.ts'

const SAMPLE = `---
title: "How to Use a Hoyer Lift: Step-by-Step for Caregivers"
meta_description: "How to use a Hoyer lift safely at home."
slug: "how-to-use-a-hoyer-lift"
primary_keyword: "how to use a hoyer lift"
secondary_keywords: ["hoyer lift transfer", "patient lift"]
search_intent: "informational"
product: "Hoyer lift"
ask_questions: ["Is a Hoyer lift right if she can't stand at all?", "Can I do transfers on my own?", "Will it fit under our bed?"]
---

# How to Use a Hoyer Lift: A Step-by-Step Guide

To use a Hoyer lift, position the **sling** first.

Two people should do it whenever possible.

## The parts of a patient lift

- **Base:** the frame.

## Before every transfer: safety checks

Take a minute.

## Frequently asked questions

### Can one person use a Hoyer lift alone?

Some lifts allow it. Ask the [care team](/blog/how-to-use-a-hoyer-lift).

### Which straps go on first?

Usually the shoulder straps.

## Get a patient lift delivered and demonstrated

Call **516-367-9030 ext 4** or order on our website.

_This article is general information, not medical advice. Follow your clinician's instructions._

**Related reading:** [Hoyer Lift Sling Types and Sizing](/blog/hoyer-lift-sling-types-and-sizing) · [Hoyer Lift Home Setup](/blog/hoyer-lift-home-setup)
`

test('front matter gives strings and keyword lists', () => {
  const { data, body } = parseFrontMatter(SAMPLE)
  assert.equal(data.slug, 'how-to-use-a-hoyer-lift')
  assert.equal(data.title, 'How to Use a Hoyer Lift: Step-by-Step for Caregivers')
  assert.deepEqual(data.secondary_keywords, ['hoyer lift transfer', 'patient lift'])
  assert.ok(body.trimStart().startsWith('# How to Use'))
})

test('a file without front matter is refused with a clear message', () => {
  assert.throws(() => parseFrontMatter('# Just a heading'), /front matter/)
})

test('an article splits into lead, sections, FAQ, closing band, disclaimer and related links', () => {
  const a = parseArticle(SAMPLE, 'hoyer-lifts')
  assert.equal(a.heading, 'How to Use a Hoyer Lift: A Step-by-Step Guide')
  assert.equal(a.lead, 'To use a Hoyer lift, position the **sling** first.')
  assert.match(a.intro, /Two people/)
  assert.deepEqual(a.toc.map((t) => t.text), ['The parts of a patient lift', 'Before every transfer: safety checks', 'Frequently asked questions'])
  assert.equal(a.toc[0].id, 'the-parts-of-a-patient-lift')
  assert.match(a.body, /^## The parts of a patient lift/)
  assert.doesNotMatch(a.body, /Frequently asked questions|Related reading|general information/)
  assert.equal(a.faqs.length, 2)
  assert.deepEqual(a.faqs[0], { q: 'Can one person use a Hoyer lift alone?', a: 'Some lifts allow it. Ask the [care team](/blog/how-to-use-a-hoyer-lift).' })
  assert.equal(a.closing.heading, 'Get a patient lift delivered and demonstrated')
  assert.match(a.closing.text, /516-367-9030/)
  assert.match(a.disclaimer ?? '', /^This article is general information/)
  assert.deepEqual(a.related, ['hoyer-lift-sling-types-and-sizing', 'hoyer-lift-home-setup'])
  assert.equal(a.topic, 'hoyer-lifts')
  assert.deepEqual(a.askQuestions, ["Is a Hoyer lift right if she can't stand at all?", 'Can I do transfers on my own?', 'Will it fit under our bed?'])
  assert.ok(a.minutes >= 1)
})

test('headings, read time and plain text helpers', () => {
  assert.equal(headingId('Step 1: Set up the bed'), 'step-1-set-up-the-bed')
  assert.equal(headingId("What's in an Unna boot?"), 'whats-in-an-unna-boot')
  assert.equal(readMinutes('word '.repeat(230)), 1)
  assert.equal(readMinutes('word '.repeat(1700)), 7)
  assert.equal(stripMarkdown('Ask the [care team](/blog/x) **now**, _please_.'), 'Ask the care team now, please.')
  assert.equal(stripMarkdown('Levels:\n\n- **8–15 mmHg:** mild\n- 15–20 mmHg: moderate'), 'Levels: 8–15 mmHg: mild; 15–20 mmHg: moderate')
  assert.equal(stripMarkdown('| Level | Use |\n|---|---|\n| 15–20 | travel |'), 'Level, Use; 15–20, travel')
})

test('topics keep the board order and match catalog items by name', () => {
  assert.deepEqual(BLOG_TOPICS.map((t) => t.label), [
    'Hospital Beds', 'Lift Chairs', 'Hoyer Lifts', 'Wheelchairs', 'Rollators',
    'Wound Care', 'Compression Stockings', 'Bath Benches', 'Unna Boots',
  ])
  const catalog = [
    { name: 'Knee Scooter - Dual Pad Steerable Knee Walker', in_stock: true },
    { name: 'Hoyer lift - Hydraulic Standard Patient Lift With Six Point Cradle', in_stock: true },
    { name: 'COMPANION WHEELCHAIR', in_stock: false },
    { name: 'Reclining Wheelchair', in_stock: true },
  ]
  assert.equal(matchTopicProduct(topicForFolder('hoyer-lifts')!, catalog)?.name, catalog[1].name)
  // in-stock items come first
  assert.equal(matchTopicProduct(topicForFolder('wheelchairs')!, catalog)?.name, 'Reclining Wheelchair')
  // an accessory never stands in for the equipment
  const beds = [{ name: 'Hospital Bed Rail', in_stock: true }, { name: 'Hospital Bed Mattress', in_stock: true }, { name: 'Hospital Bed', in_stock: true }]
  assert.equal(matchTopicProduct(topicForFolder('hospital-beds')!, beds)?.name, 'Hospital Bed')
  assert.equal(matchTopicProduct(topicForFolder('wheelchairs')!, [{ name: 'Wheelchair Cushion', in_stock: true }]), null)
  // a knee walker is not a rollator
  assert.equal(matchTopicProduct(topicForFolder('rollators')!, catalog), null)
  assert.equal(topicForFolder('nope'), null)
})

test('the top bar and footer link to the blog', () => {
  assert.ok(INFO_LINKS.some((l) => l.label === 'Blog' && l.href === '/blog'))
  const footer = readFileSync(join(import.meta.dirname, '../../src/components/shop/ShopFooter.tsx'), 'utf8')
  assert.match(footer, /label: 'Blog', to: '\/blog'/)
})

// Every published article follows the brief, so the pages and search tags never break.
const CONTENT = join(import.meta.dirname, '../../content/blog')
const articleFiles = BLOG_TOPICS.flatMap((t) =>
  readdirSync(join(CONTENT, t.folder)).filter((f) => f.endsWith('.md')).map((f) => ({ topic: t.folder, path: join(CONTENT, t.folder, f) })),
)

test('every topic has three articles and every slug is unique', () => {
  for (const t of BLOG_TOPICS) {
    assert.equal(articleFiles.filter((f) => f.topic === t.folder).length, 3, `${t.folder} should have 3 articles`)
  }
  const slugs = articleFiles.map((f) => parseArticle(readFileSync(f.path, 'utf8'), f.topic).slug)
  assert.equal(new Set(slugs).size, slugs.length)
})

test('every article is complete and its links point at real articles', () => {
  const articles = articleFiles.map((f) => parseArticle(readFileSync(f.path, 'utf8'), f.topic))
  const slugs = new Set(articles.map((a) => a.slug))
  for (const a of articles) {
    assert.ok(a.title.length > 0 && a.title.length <= 60, `${a.slug}: title length ${a.title.length}`)
    assert.ok(a.description.length > 0 && a.description.length <= 160, `${a.slug}: description length`)
    assert.ok(a.heading && a.lead, `${a.slug}: heading and lead`)
    assert.ok(a.faqs.length >= 3, `${a.slug}: FAQs`)
    assert.ok(a.closing.heading, `${a.slug}: closing band`)
    assert.ok(a.related.length >= 2, `${a.slug}: related`)
    assert.equal(a.askQuestions.length, 3, `${a.slug}: three ask questions`)
    for (const q of a.askQuestions) assert.ok(q.length <= 60 && q.endsWith('?'), `${a.slug}: ask question "${q}"`)
    for (const r of a.related) assert.ok(slugs.has(r), `${a.slug}: related link to missing ${r}`)
    const links = [...(a.body + a.intro + a.faqs.map((f) => f.a).join(' ')).matchAll(/\]\(\/blog\/([^)#]+)\)/g)].map((m) => m[1])
    for (const l of links) assert.ok(slugs.has(l), `${a.slug}: body link to missing ${l}`)
    assert.doesNotMatch(a.body, /\bbranch/i, `${a.slug}: says branch`)
  }
})
