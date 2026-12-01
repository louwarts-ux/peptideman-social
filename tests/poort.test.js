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

test('Metricool: terugzetten naar concept mag op een stil kanaal en zonder beeld, maar niet met een foute tekst', () => {
  const terug = over => beoordeel({
    tool_name: `${M}updateScheduledPost`,
    tool_input: { info: info({ providers: [{ network: 'threads' }], media: [], text: 'Afvallen met peptiden', ...over }) },
  })
  // Review 30-11: anders kon een agent een schoon concept herschrijven tot een concept vol claims.
  assert.match(terug({ draft: true, autoPublish: false }), /afvalclaim/)
  assert.strictEqual(terug({ draft: true, autoPublish: false, text: 'Wat is BPC-157? Uitsluitend voor onderzoek.' }), null)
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
  // autoPublish weg: Metricool zet het standaard aan, maar een concept (draft: true) gaat nooit vanzelf live.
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

// ---------- Review 30-11 ----------
test('review: afwijkende Metricool-toolnamen zijn dicht', () => {
  for (const tool_name of ['mcp__metricool__create_scheduled_post', `${M}createScheduledPostV2`, 'mcp__metricool__create-post', 'mcp__METRICOOL__publish']) {
    assert.match(beoordeel({ tool_name, tool_input: { info: info({ draft: true }) } }), /is dicht/, tool_name)
  }
  assert.strictEqual(beoordeel({ tool_name: 'mcp__METRICOOL__getBrandSettings', tool_input: {} }), null)
})

test('review: de matcher vangt elke schrijfwijze van metricool, en een kapotte poort.js blokkeert ook', () => {
  const settings = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude/settings.json'), 'utf8'))
  const poort = settings.hooks.PreToolUse.find(h => h.hooks.some(x => x.command.includes('poort.js')))
  const matcher = new RegExp(`^(${poort.matcher})$`)
  for (const t of ['Write', 'NotebookEdit', 'Bash', `${M}updateScheduledPost`, 'mcp__METRICOOL__x', 'mcp__MetriCool__x']) assert.ok(matcher.test(t), t)
  const cmd = poort.hooks[0].command
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-kapot-'))
  fs.mkdirSync(path.join(dir, 'scripts/hooks'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'scripts/hooks/poort.js'), 'dit is geen javascript (')
  const r = spawnSync('sh', ['-c', cmd], { input: '{}', encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: dir } })
  assert.strictEqual(r.status, 2)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('review: .git, .mcp.json, node_modules en de instellingen van Claude Code zijn ook beschermd', () => {
  const w = (p, env = {}) => beoordeel({ tool_name: 'Write', tool_input: { file_path: p, content: 'x' } }, ROOT, env)
  for (const rel of ['.git/config', '.git/hooks/pre-commit', '.mcp.json', 'node_modules/x/index.js', 'skills-lock.json']) {
    assert.match(w(path.join(ROOT, rel)), /beschermd/, rel)
  }
  for (const abs of [path.join(os.homedir(), '.claude/settings.json'), path.join(os.homedir(), '.claude/settings.local.json'), path.join(os.homedir(), '.claude.json')]) {
    assert.match(w(abs), /instellingen van Claude Code/, abs)
    assert.strictEqual(w(abs, { PM_ONDERHOUD: '1' }), null)
  }
  assert.strictEqual(w(path.join(os.tmpdir(), 'iets.md')), null)
})

test('review: mediaFiles, sleutelvarianten en de disclaimer in de posttekst zelf', () => {
  const r = (v, extra = {}) => beoordeel({ tool_name: `${M}createScheduledPost`, tool_input: { info: info({ draft: true, ...v }), ...extra } })
  assert.match(r({}, { mediaFiles: [{ name: 'x' }] }), /mediaFiles/)
  assert.match(r({ AutoPublish: true }), /schrijfwijze/)
  assert.match(r({ auto_publish: true }), /schrijfwijze/)
  assert.match(r({ text: 'Wat is BPC-157?', mediaAltText: 'Uitsluitend voor onderzoek.' }), /posttekst eindigt niet/)
})

test('review: render.js volgt een symlink in posts/media/ niet naar buiten', () => {
  const { bronPad } = require('../scripts/render')
  const geheim = path.join(os.tmpdir(), `pm-geheim-${process.pid}.html`)
  fs.writeFileSync(geheim, 'geheim')
  const link = path.join(ROOT, 'posts/media', `zz-link-${process.pid}.html`)
  fs.symlinkSync(geheim, link)
  try { assert.throws(() => bronPad(link), /posts\/media/) }
  finally { fs.rmSync(link, { force: true }); fs.rmSync(geheim, { force: true }) }
})

// ---------- Bash-blokkade ----------
test('bash: schrijven naar beschermde bestanden is dicht, gewoon werk niet', () => {
  const b = (command, env = {}) => beoordeel({ tool_name: 'Bash', tool_input: { command } }, ROOT, env)
  for (const c of ['echo x > scripts/lib/regels.js', 'echo a>.gitignore', 'sed -i s/a/b/ scripts/hooks/poort.js', 'rm -rf .claude/agents',
    'cp /tmp/x .claude/settings.json', 'echo hi | tee -a CLAUDE.md', 'touch .git/hooks/pre-commit', 'chmod +x scripts/hooks/poort.js',
    'git config core.hooksPath /tmp/h', 'git -c core.hooksPath=/tmp/h status', 'mv a.md ~/.claude/settings.json']) {
    assert.match(b(c), /beschermde bestanden/, c)
    assert.strictEqual(b(c, { PM_ONDERHOUD: '1' }), null, `${c} (onderhoud)`)
  }
  for (const c of ['cat scripts/lib/regels.js', 'npm test', 'node scripts/pm.js check', 'node scripts/render.js posts/media/a.html',
    'git status && git add posts/x.md && git commit -m x', 'echo x >> posts/a.md', 'cp a.md posts/tests.md', 'git log -- scripts/', 'ls tests']) {
    assert.strictEqual(b(c), null, c)
  }
})

test('bash: Metricool rechtstreeks vanuit de shell is altijd dicht, ook in onderhoud', () => {
  const b = (command, env = {}) => beoordeel({ tool_name: 'Bash', tool_input: { command } }, ROOT, env)
  for (const c of ['curl -X POST https://app.metricool.com/api/v2/scheduler/posts', `python3 -c "import requests; requests.post('https://app.metricool.com')"`]) {
    assert.match(b(c), /Metricool/, c)
    assert.match(b(c, { PM_ONDERHOUD: '1' }), /Metricool/, c)
  }
  assert.strictEqual(b('grep -r metricool kennis/'), null)
})

test('bash: deny-regels in settings.json voor Metricool en git-hooks', () => {
  const s = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude/settings.json'), 'utf8'))
  for (const r of ['Bash(*metricool.com*)', 'Bash(*core.hooksPath*)', 'Bash(*core.fsmonitor*)']) assert.ok(s.permissions.deny.includes(r), r)
})

test('hook-commando: kapotte poort blokkeert, behalve in onderhoud', () => {
  const s = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude/settings.json'), 'utf8'))
  const cmd = s.hooks.PreToolUse.find(h => h.hooks.some(x => x.command.includes('poort.js'))).hooks[0].command
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-kapot2-'))
  fs.mkdirSync(path.join(dir, 'scripts/hooks'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'scripts/hooks/poort.js'), 'dit is geen javascript (')
  const draai = env => spawnSync('sh', ['-c', cmd], { input: '{}', encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: dir, ...env } }).status
  assert.strictEqual(draai({ PM_ONDERHOUD: '' }), 2)
  assert.strictEqual(draai({ PM_ONDERHOUD: '1' }), 0, 'in onderhoud kan David de kapotte poort repareren')
  // Een bewuste weigering (exit 2) blijft ook in onderhoud een weigering.
  const event = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'curl https://app.metricool.com' } })
  const echt = spawnSync('sh', ['-c', cmd], { input: event, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: ROOT, PM_ONDERHOUD: '1' } })
  assert.strictEqual(echt.status, 2)
  fs.rmSync(dir, { recursive: true, force: true })
})
