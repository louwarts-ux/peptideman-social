#!/usr/bin/env node
// PreToolUse-poort: houdt deterministisch tegen wat nooit mag, wat de agent ook denkt.
// - Schrijven in posts/**/*.md: de nieuwe inhoud moet door `checkPost` komen.
// - De poort zelf, de regels, de agents en de tests (scripts/, .claude/, tests/, .agents/, CLAUDE.md,
//   package.json, .gitignore) zijn dicht voor Write/Edit/MultiEdit/NotebookEdit, tenzij David
//   PM_ONDERHOUD=1 zet. Zo kan een agent die een webpagina las de controles niet uitzetten.
// - Metricool: alleen gegevens lezen (get*) en concepten aanmaken of wijzigen (draft: true, nooit
//   autoPublish), met schone tekst in alle publieke velden en beeld. Al het andere is dicht.
// - Bash: geen schrijfopdrachten naar diezelfde beschermde bestanden (omleiding, tee, sed -i, cp/mv/rm ...),
//   geen wijziging aan git-hooks of git-config en geen rechtstreekse aanroep van Metricool (tenzij
//   PM_ONDERHOUD=1, behalve Metricool: dat blijft altijd via de MCP-tools en deze poort lopen).
//   Grens: een shell kan dit altijd op een andere manier (python -c, base64 ...). Dit vangt de gewone
//   manieren af; de eerste verdediging blijft dat agents die het web lezen geen shell hebben.
// Exit 2 blokkeert de tool; de melding op stderr gaat terug naar Claude.
// Faalt de poort zelf (kapotte regels.js, rare invoer), dan blokkeert hij ook: liever dicht dan open.
const fs = require('fs')
const path = require('path')

const MEDIA_SITE = 'https://peptideman-media-hspj.netlify.app/'
const PIN_LINK = /^https:\/\/(www\.)?peptideman\.nl(\/|$)/
const BESCHERMD = /^(scripts|\.claude|tests|\.agents|\.git|node_modules)\/|^(claude\.md|package(-lock)?\.json|\.gitignore|\.mcp\.json|skills-lock\.json)$/i
// Buiten de repo: de instellingen van Claude Code zelf (hooks uitzetten, PM_ONDERHOUD zetten, MCP-servers).
const INSTELLINGEN_BUITEN = /(^|\/)\.claude\/settings(\.local)?\.json$|(^|\/)\.claude\.json$/i
const METRICOOL_ACTIES = ['createScheduledPost', 'updateScheduledPost']
const SCHRIJVEN = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit']

// Bash (audit-review 30-11). Een beschermd pad zoals het in een shellopdracht kan staan.
const KERN = String.raw`(?:\./|~/)?(?:(?:scripts|\.claude|tests|\.agents|\.git|node_modules)(?:/|(?=[\s"';|&)]|$))|(?:CLAUDE\.md|package(?:-lock)?\.json|\.gitignore|\.mcp\.json|skills-lock\.json|\.claude\.json)(?![\w.-]))`
const PAD = String.raw`(?:^|[\s"'=:(/])` + KERN
const SCHRIJF_BASH = [
  new RegExp(String.raw`>>?\s*["']?` + KERN, 'i'),                     // > of >> naar een beschermd pad
  new RegExp(String.raw`\btee\b[^|;&]*` + PAD, 'i'),
  new RegExp(String.raw`\bsed\b[^|;&]*\s-[a-zA-Z]*i[^|;&]*` + PAD, 'i'),
  new RegExp(String.raw`\b(?:cp|mv|rm|ln|chmod|chown|truncate|install|rsync|touch|dd|unlink|rmdir)\b[^|;&]*` + PAD, 'i'),
  new RegExp(String.raw`\b(?:perl|ruby)\b[^|;&]*\s-[a-zA-Z]*i[^|;&]*` + PAD, 'i'),
  /\bgit\b[^|;&]*\b(?:config|update-index)\b/i,
  /\bgit\b[^|;&]*\s-c\s+core\./i,
  /\bcore\.(?:hookspath|fsmonitor|sshcommand|editor|pager)\b/i,
]
const METRICOOL_BASH = /metricool\.com|\bmetricool\b[^|;&]*\b(?:curl|wget|http|fetch|requests)\b|\b(?:curl|wget|http|fetch|requests)\b[^|;&]*metricool/i

function bash(command, env) {
  const cmd = String(command ?? '')
  if (METRICOOL_BASH.test(cmd)) {
    return 'Metricool alleen via de Metricool-tools (en dus via deze poort), niet rechtstreeks vanuit de shell.'
  }
  if (env.PM_ONDERHOUD === '1') return null
  if (SCHRIJF_BASH.some(re => re.test(cmd))) {
    return 'Deze shellopdracht schrijft naar beschermde bestanden (poort, regels, agents, tests, git) of past git-instellingen aan. Alleen David doet dit: start de sessie met PM_ONDERHOUD=1.'
  }
  return null
}

// Pas laden als het nodig is: een kapotte regels.js mag het repareren ervan (met PM_ONDERHOUD=1) niet blokkeren.
const regels = () => require('../lib/regels')

function nieuweInhoud(tool, input) {
  if (tool === 'Write') return input.content ?? ''
  let tekst = fs.existsSync(input.file_path) ? fs.readFileSync(input.file_path, 'utf8') : ''
  const edits = tool === 'MultiEdit' ? input.edits ?? [] : [input]
  for (const e of edits) {
    tekst = e.replace_all ? tekst.split(e.old_string).join(e.new_string) : tekst.replace(e.old_string, () => e.new_string)
  }
  return tekst
}

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)

// Alle velden van een Metricool-post die iemand te zien krijgt.
function publiekeTekst(info) {
  const delen = [info.text, info.firstCommentText]
  for (const [k, v] of Object.entries(info)) {
    if (/Data$/.test(k) && isObject(v)) delen.push(v.title, v.pinTitle, v.description)
  }
  for (const d of Array.isArray(info.descendants) ? info.descendants : []) if (isObject(d)) delen.push(d.text)
  delen.push(...(Array.isArray(info.mediaAltText) ? info.mediaAltText : [info.mediaAltText]))
  return delen.filter(t => typeof t === 'string' && t.trim()).join('\n')
}

function metricool(actie, input) {
  if (/^get[A-Za-z]*$/.test(actie)) return null
  if (!METRICOOL_ACTIES.includes(actie)) {
    return `Metricool ${actie} is dicht. Alleen gegevens lezen en concepten aanmaken of wijzigen (createScheduledPost/updateScheduledPost met "draft": true); David zet ze zelf op ingepland.`
  }
  let info
  try {
    info = typeof input.info === 'string' ? JSON.parse(input.info) : input.info ?? {}
  } catch {
    return 'Kan "info" niet lezen als JSON.'
  }
  if (!isObject(info)) return '"info" moet een object zijn.'
  if (Array.isArray(input.mediaFiles) && input.mediaFiles.length) return '"mediaFiles" is dicht; zet beelden in "media" (van de media-site).'
  const varianten = Object.keys(info).filter(k => /^(draft|auto_?publish)$/i.test(k) && k !== 'draft' && k !== 'autoPublish')
  if (varianten.length) return `Onbekende schrijfwijze ${varianten.join(', ')}; gebruik precies "draft" en "autoPublish".`
  // Het Metricool-abonnement heeft geen goedkeuringsflow, dus een concept is de enige veilige route:
  // dat gaat nooit vanzelf live. Ook een wijziging moet een concept blijven.
  if (info.draft !== true) {
    return 'Alleen concepten: zet "draft": true. Een post op ingepland zetten doet David zelf in Metricool.'
  }
  if (info.autoPublish !== undefined && info.autoPublish !== false) {
    return '"autoPublish" moet false zijn (of weg).'
  }
  // Terugtrekken: een bestaande post terugzetten naar concept zonder automatisch publiceren mag ook op een
  // stil kanaal of zonder beeld. De tekst, de links en de beelden worden wel getoetst (review 30-11): anders
  // kon een agent een schoon concept herschrijven tot een concept vol claims.
  const terugtrekken = actie === 'updateScheduledPost' && info.autoPublish === false

  const providers = info.providers ?? []
  if (!Array.isArray(providers) || !providers.every(isObject)) return '"providers" moet een lijst met objecten zijn.'
  const media = info.media ?? []
  if (!Array.isArray(media) || !media.every(m => typeof m === 'string')) return '"media" moet een lijst met links zijn.'

  const netwerken = providers.map(p => p.network)
  const problemen = []
  const { checkText, KANALEN } = regels()
  const anders = netwerken.filter(n => !KANALEN.includes(n))
  if (anders.length && !terugtrekken) problemen.push(`kanaal ${anders.join(', ')} ligt stil; alleen TikTok en Pinterest`)
  if (!media.length && !terugtrekken) problemen.push('geen beeld: Pinterest en TikTok weigeren een post zonder beeld')
  for (const m of media) {
    if (!/^https:\/\//.test(m)) problemen.push(`beeld "${m}" is geen openbare https-link`)
    // Een bestaande post kan beelden op Metricools eigen opslag hebben; een nieuwe komt van de media-site.
    else if (actie === 'createScheduledPost' && !m.startsWith(MEDIA_SITE)) problemen.push(`beeld "${m}" staat niet op ${MEDIA_SITE}`)
  }
  const pinLink = isObject(info.pinterestData) ? info.pinterestData.pinLink : undefined
  if (pinLink !== undefined && pinLink !== '' && !PIN_LINK.test(String(pinLink))) problemen.push(`pin-link "${pinLink}" gaat niet naar peptideman.nl`)
  problemen.push(...checkText(publiekeTekst(info), { kanaal: netwerken.join(' ') }).fout)
  // De disclaimer hoort in de posttekst zelf, niet ergens in een alt-tekst of reactie.
  if (typeof info.text === 'string' && info.text.trim() && !/uitsluitend voor onderzoek/i.test(info.text)) {
    problemen.push('de posttekst eindigt niet met "Uitsluitend voor onderzoek."')
  }
  return problemen.length ? `Metricool-post tegengehouden:\n- ${problemen.join('\n- ')}` : null
}

function beoordeel({ tool_name: tool, tool_input: input } = {}, projectDir = process.cwd(), env = process.env) {
  if (!isObject(input)) input = {}
  if (tool === 'Bash') return bash(input.command, env)
  if (SCHRIJVEN.includes(tool)) {
    const doel = input.file_path ?? input.notebook_path ?? ''
    const rel = path.relative(projectDir, path.resolve(projectDir, String(doel))).split(path.sep).join('/')
    if (rel.startsWith('../') || path.isAbsolute(rel)) {
      const abs = path.resolve(projectDir, String(doel)).split(path.sep).join('/')
      return INSTELLINGEN_BUITEN.test(abs) && env.PM_ONDERHOUD !== '1'
        ? `${abs} zijn instellingen van Claude Code (hooks, rechten). Alleen David past dit aan, met PM_ONDERHOUD=1.`
        : null
    }
    if (BESCHERMD.test(rel)) {
      return env.PM_ONDERHOUD === '1' ? null
        : `${rel} is beschermd (poort, regels, agents, tests). Alleen David past dit aan: start de sessie met PM_ONDERHOUD=1.`
    }
    if (!/^posts\/.+\.md$/i.test(rel)) return null
    if (tool === 'NotebookEdit') return `Posts bewerk je met Write of Edit, niet met NotebookEdit.`
    const { fout } = regels().checkPost(nieuweInhoud(tool, input))
    return fout.length ? `Post ${rel} houdt zich niet aan de regels:\n- ${fout.join('\n- ')}` : null
  }
  // Elke tool met metricool in de naam; wat niet precies een bekende actie is, is dicht.
  const naam = String(tool ?? '')
  if (/^mcp__/.test(naam) && /metricool/i.test(naam)) return metricool(naam.split('__').pop(), input)
  return null
}

module.exports = { beoordeel, publiekeTekst, bash }

if (require.main === module) {
  let raw = ''
  process.stdin.on('data', d => (raw += d))
  process.stdin.on('end', () => {
    let reden
    try {
      const event = JSON.parse(raw)
      // Zonder CLAUDE_PROJECT_DIR: de repo waar deze poort in staat (niet de huidige map: die kan een submap zijn).
      reden = beoordeel(event, process.env.CLAUDE_PROJECT_DIR || path.resolve(__dirname, '../..'))
    } catch (e) {
      reden = `De poort kon dit niet controleren (${e.message}), dus het gaat niet door. Herstel de poort of de regels (met PM_ONDERHOUD=1).`
    }
    if (reden) {
      process.stderr.write(`${reden}\nPas de tekst aan (zie kennis/peptideman.md, "Regels voor alle teksten") en probeer opnieuw.\n`)
      process.exit(2)
    }
  })
}
