# Herkomst: agency-agents (selectie)

- Bron: github.com/msitarzewski/agency-agents, MIT-licentie (Copyright (c) 2025 AgentLand Contributors).
- Commit: 8ae6164602c95ca78828b148b9052460ee426885 (8-11-2026), opgehaald op 30-11-2026.
- Wat: een kleine selectie, gekopieerd naar `.claude/agents/agency-*.md`. Scripts en de installatie-app uit de bronrepo zijn niet overgenomen.

| Bestand | Bron |
|---|---|
| `agency-frontend-developer.md` | `engineering/engineering-frontend-developer.md` |
| `agency-ui-designer.md` | `design/design-ui-designer.md` |
| `agency-reality-checker.md` | `testing/testing-reality-checker.md` |
| `agency-ai-code-auditor.md` | `security/security-ai-generated-code-auditor.md` |
| `agency-reddit-community-builder.md` | `marketing/marketing-reddit-community-builder.md` |
| `agency-ad-creative-strategist.md` | `paid-media/paid-media-creative-strategist.md` |
| `agency-agents-orchestrator.md` | `specialized/agents-orchestrator.md` |

- Ad Creative Strategist op 30-11-2026 alsnog toegevoegd op verzoek van David. PeptideMan draait geen betaalde advertenties; deze agent schrijft alleen concepten en testplannen, zet niets live en geeft geen budget uit.

## Aanpassingen ten opzichte van de bron
- Frontmatter: `name` is een kleine slug met voorvoegsel `agency-`; `color`, `emoji`, `vibe` (en `author`) zijn weg; aan `description` is een herkomstzin toegevoegd.
- `tools` staat vast per agent. Na de beveiligingsaudit van 30-11: wie het web leest, schrijft niet (Reddit en advertenties geven concepten terug als tekst; de UI-designer leest het web niet meer); de frontend-developer heeft geen shell meer (renderen doet de hoofdsessie); de orchestrator verdeelt alleen werk (Read, Grep, Glob, Agent). De reality-checker en de code-auditor lezen en testen alleen.
- Bovenaan elke agent een blok met de eigen afspraken die voorgaan, en een blok "Specifiek voor deze agent". Het blok bovenaan verwijst naar `kennis/peptideman.md` en `CLAUDE.md`; de keten, de poort-hook en `node scripts/pm.js shield` blijven gelden.
- De orchestrator verwijst naar agents die hier niet bestaan; het blok bovenaan wijst naar de juiste. Een subagent kan geen subagents starten, dus draai hem als hoofdsessie: `claude --agent agency-agents-orchestrator`.
- Verder is de tekst ongewijzigd (Engels).

## Bijwerken
De bronrepo opnieuw ophalen, `git diff` op de bronbestanden hierboven nalezen, de blokken bovenaan laten staan en deze herkomst aanpassen.
