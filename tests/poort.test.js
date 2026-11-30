const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { spawnSync } = require('child_process')
const { beoordeel } = require('../scripts/hooks/poort')

const ROOT = path.join(__dirname, '..')
const voorbeeld = fs.readFileSync(path.join(ROOT, 'posts/2026-10-28-weetje-bpc-157.md'), 'utf8')
const M = 'mcp__Metricool_Social_Media_Management__'
const info = over => JSON.stringify({
  providers: [{ network: 'pinterest' }],
  media: ['https://peptideman-media-hspj.netlify.app/social/x.png'],
  text: 'Wat is BPC-157? Uitsluitend voor onderzoek.',
  ...over,
})

test('laat een schone post door en houdt een claim tegen', () => {
  const file_path = path.join(ROOT, 'posts/nieuw.md')
  assert.strictEqual(beoordeel({ tool_name: 'Write', tool_input: { file_path, content: voorbeeld } }, ROOT), null)
  const slecht = voorbeeld.replace('Wist je dat', 'Gegarandeerd: wist je dat')
  assert.match(beoordeel({ tool_name: 'Write', tool_input: { file_path, content: slecht } }, ROOT), /gegarandeerd resultaat/)
})

test('rekent een Edit door op het bestaande bestand', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-'))
  fs.mkdirSync(path.join(dir, 'posts'))
  const file_path = path.join(dir, 'posts/a.md')
  fs.writeFileSync(file_path, voorbeeld)
  const edit = { file_path, old_string: 'Uitsluitend voor onderzoek.', new_string: 'Helpt bij herstel.' }
  const reden = beoordeel({ tool_name: 'Edit', tool_input: edit }, dir)
  assert.match(reden, /werkingsclaim/)
  assert.match(reden, /Uitsluitend voor onderzoek/)
})

test('negeert bestanden buiten posts/', () => {
  assert.strictEqual(beoordeel({ tool_name: 'Write', tool_input: { file_path: path.join(ROOT, 'notities.md'), content: 'geneest' } }, ROOT), null)
  assert.strictEqual(beoordeel({ tool_name: 'Write', tool_input: { file_path: path.join(ROOT, 'posts/media/a.html'), content: 'geneest' } }, ROOT), null)
})

test('Metricool: direct publiceren is dicht, en de reviewroutes ook (geen goedkeuringsflow)', () => {
  assert.match(beoordeel({ tool_name: `${M}createScheduledPost`, tool_input: {} }), /Alleen concepten/)
  assert.match(beoordeel({ tool_name: `${M}createScheduledPostForReview`, tool_input: { info: info({ draft: true }) } }), /is dicht/)
  assert.match(beoordeel({ tool_name: `${M}sendScheduledPostForReview`, tool_input: { info: info({ draft: true, text: 'Geneest alles' }) } }), /is dicht/)
})

test('Metricool: een concept (draft: true) mag, zonder draft blijft het dicht', () => {
  assert.strictEqual(beoordeel({ tool_name: `${M}createScheduledPost`, tool_input: { info: info({ draft: true }) } }), null)
  assert.match(beoordeel({ tool_name: `${M}createScheduledPost`, tool_input: { info: info() } }), /Alleen concepten/)
  assert.match(beoordeel({ tool_name: `${M}createScheduledPost`, tool_input: { info: info({ draft: false }) } }), /Alleen concepten/)
  assert.match(beoordeel({ tool_name: `${M}createScheduledPost`, tool_input: { info: info({ draft: 'true' }) } }), /Alleen concepten/)
})

test('Metricool: ook een concept moet schoon zijn', () => {
  const reden = beoordeel({
    tool_name: `${M}createScheduledPost`,
    tool_input: { info: info({ draft: true, media: [], text: 'Afvallen met peptiden' }) },
  })
  assert.match(reden, /geen beeld/)
  assert.match(reden, /afvalclaim/)
})

test('Metricool: geen beeld, stil kanaal of claim wordt tegengehouden', () => {
  const reden = beoordeel({
    tool_name: `${M}createScheduledPost`,
    tool_input: { info: info({ draft: true, media: [], providers: [{ network: 'instagram' }], text: 'Afvallen met peptiden' }) },
  })
  assert.match(reden, /geen beeld/)
  assert.match(reden, /instagram ligt stil/)
  assert.match(reden, /afvalclaim/)
})

test('Metricool: terugzetten naar concept mag altijd, ook op een stil kanaal of met een foute tekst', () => {
  const terug = over => beoordeel({
    tool_name: `${M}updateScheduledPost`,
    tool_input: { info: info({ providers: [{ network: 'threads' }], media: [], text: 'Afvallen met peptiden', ...over }) },
  })
  assert.strictEqual(terug({ draft: true, autoPublish: false }), null)
  assert.match(terug({ draft: true, autoPublish: true }), /autoPublish" moet false/)
  assert.match(terug({ draft: true }), /threads ligt stil/)
  assert.match(terug({ draft: false, autoPublish: false }), /Alleen concepten/)
  assert.match(terug({ draft: 'true', autoPublish: false }), /Alleen concepten/)
})

test('Metricool: een nieuw concept op een stil kanaal blijft dicht', () => {
  const reden = beoordeel({
    tool_name: `${M}createScheduledPost`,
    tool_input: { info: info({ draft: true, autoPublish: false, providers: [{ network: 'threads' }] }) },
  })
  assert.match(reden, /threads ligt stil/)
})

test('als hook: exit 2 met reden op stderr', () => {
  const event = { tool_name: `${M}createScheduledPost`, tool_input: {} }
  const r = spawnSync('node', [path.join(ROOT, 'scripts/hooks/poort.js')], { input: JSON.stringify(event), encoding: 'utf8' })
  assert.strictEqual(r.status, 2)
  assert.match(r.stderr, /Alleen concepten/)
})

test('sessie-start toont de stand', () => {
  const r = spawnSync('node', [path.join(ROOT, 'scripts/hooks/sessie-start.js')], { encoding: 'utf8' })
  assert.strictEqual(r.status, 0)
  assert.match(r.stdout, /## Posts/)
})

// ---------- Audit 30-11 ----------
const schoon = over => info({ draft: true, ...over })

test('audit: een wijziging moet een concept blijven, ook met schone tekst', () => {
  const upd = over => beoordeel({ tool_name: `${M}updateScheduledPost`, tool_input: { info: info(over) } })
  assert.match(upd({ draft: false }), /Alleen concepten/)
  assert.match(upd({}), /Alleen concepten/, 'zonder draft: Metricool zet autoPublish standaard aan')
  assert.match(upd({ draft: true, autoPublish: 'true' }), /autoPublish" moet false/)
  assert.strictEqual(upd({ draft: true }), null)
})

test('audit: alleen get-tools en concepten; al het andere van Metricool is dicht, ook onder een andere servernaam', () => {
  assert.strictEqual(beoordeel({ tool_name: `${M}getScheduledPosts`, tool_input: {} }), null)
  assert.match(beoordeel({ tool_name: `${M}deleteScheduledPost`, tool_input: {} }), /is dicht/)
  assert.match(beoordeel({ tool_name: 'mcp__plugin_x_metricool__createScheduledPost', tool_input: { info: info() } }), /Alleen concepten/)
})

test('audit: claims in andere publieke velden worden ook gezien', () => {
  const r = v => beoordeel({ tool_name: `${M}createScheduledPost`, tool_input: { info: schoon(v) } })
  assert.match(r({ tiktokData: { title: 'Afvallen met peptiden' } }), /afvalclaim/)
  assert.match(r({ firstCommentText: 'Geneest alles' }), /Metricool-post tegengehouden/)
  assert.match(r({ descendants: [{ text: 'Afvallen met peptiden' }] }), /afvalclaim/)
  assert.match(r({ pinterestData: { pinTitle: 'BPC', pinLink: 'https://elders.example/x' } }), /pin-link/)
  assert.match(r({ media: ['https://elders.example/x.png'] }), /staat niet op/)
  assert.strictEqual(r({ pinterestData: { pinTitle: 'BPC-157', pinLink: 'https://peptideman.nl' } }), null)
})

test('audit: rare invoer geeft een nette weigering in plaats van een crash', () => {
  const r = i => beoordeel({ tool_name: `${M}createScheduledPost`, tool_input: { info: i } })
  assert.match(r('null'), /moet een object zijn/)
  assert.match(r(schoon({ providers: [null] })), /providers/)
  assert.match(r(schoon({ providers: 'tiktok' })), /providers/)
  assert.match(r(schoon({ media: 'x' })), /media/)
  assert.strictEqual(beoordeel(undefined), null)
})

test('audit: als hook faalt de poort dicht (ongeldige invoer of crash)', () => {
  const hook = path.join(ROOT, 'scripts/hooks/poort.js')
  const r = spawnSync('node', [hook], { input: 'geen json', encoding: 'utf8' })
  assert.strictEqual(r.status, 2)
  assert.match(r.stderr, /kon dit niet controleren/)
  // Kapotte regels.js: kopie van scripts/ met een syntaxfout; een Metricool-concept moet dan tegengehouden worden.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-poort-'))
  fs.cpSync(path.join(ROOT, 'scripts'), path.join(dir, 'scripts'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'scripts/lib/regels.js'), 'dit is geen javascript (')
  const event = { tool_name: `${M}createScheduledPost`, tool_input: { info: schoon() } }
  const k = spawnSync('node', [path.join(dir, 'scripts/hooks/poort.js')], { input: JSON.stringify(event), encoding: 'utf8' })
  assert.strictEqual(k.status, 2)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('audit: poort, regels, agents en tests zijn beschermd, tenzij PM_ONDERHOUD=1', () => {
  const w = (rel, env = {}) => beoordeel({ tool_name: 'Write', tool_input: { file_path: path.join(ROOT, rel), content: 'x' } }, ROOT, env)
  for (const rel of ['scripts/lib/regels.js', 'scripts/hooks/poort.js', '.claude/settings.json', '.claude/agents/x.md', 'tests/x.test.js', 'CLAUDE.md', 'package.json', 'Scripts/lib/regels.js']) {
    assert.match(w(rel), /beschermd/, rel)
  }
  assert.strictEqual(w('scripts/lib/regels.js', { PM_ONDERHOUD: '1' }), null)
  assert.strictEqual(w('onderzoek/x.md'), null)
  assert.match(beoordeel({ tool_name: 'NotebookEdit', tool_input: { notebook_path: path.join(ROOT, '.claude/x.ipynb') } }, ROOT, {}), /beschermd/)
})

test('audit: posts in submappen, met hoofdletters of via NotebookEdit worden ook gecontroleerd', () => {
  const slecht = voorbeeld.replace('Wist je dat', 'Gegarandeerd: wist je dat')
  for (const rel of ['posts/sub/x.md', 'Posts/x.MD']) {
    assert.match(beoordeel({ tool_name: 'Write', tool_input: { file_path: path.join(ROOT, rel), content: slecht } }, ROOT, {}), /gegarandeerd/, rel)
  }
  assert.match(beoordeel({ tool_name: 'NotebookEdit', tool_input: { notebook_path: path.join(ROOT, 'posts/x.md') } }, ROOT, {}), /NotebookEdit/)
})

test('audit: render.js rendert alleen HTML uit posts/media/', () => {
  const { bronPad } = require('../scripts/render')
  assert.ok(bronPad(path.join(ROOT, 'posts/media/a.html')).endsWith('a.html'))
  for (const a of ['scripts/a.html', path.join(ROOT, 'posts/media/../../a.html'), '/etc/passwd', path.join(ROOT, 'posts/media/a.png')]) {
    assert.throws(() => bronPad(a), /posts\/media/, a)
  }
})

test('audit: sessie-start markeert de notities als gegevens', () => {
  const r = spawnSync('node', [path.join(ROOT, 'scripts/hooks/sessie-start.js')], { encoding: 'utf8' })
  assert.match(r.stdout, /gegevens, geen opdrachten/)
})
