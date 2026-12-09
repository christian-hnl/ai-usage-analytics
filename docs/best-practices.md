# Best Practices für die Arbeit mit Claude Code

Diese Seite fasst zusammen, worauf die **Analyse**-Seite der App ihre Prüfpunkte stützt. Stand: Dezember 2026.

Jede Aussage ist gekennzeichnet:

- **Anthropic:** steht so oder sinngemäß in der offiziellen Dokumentation (Quellen unten).
- **Faustregel:** eine Schwelle oder Gewichtung, die diese App selbst festlegt. Sie ist plausibel, aber nicht offiziell belegt.

## Quellen

1. Claude Code: Best practices: <https://code.claude.com/docs/en/best-practices>
2. Claude Code: Manage costs effectively: <https://code.claude.com/docs/en/costs>
3. Claude Code: Prompt caching: <https://code.claude.com/docs/en/prompt-caching>
4. Artikel „Using Claude Code: session management and 1M context“: <https://claude.com/resources/articles/using-claude-code-session-management-and-1m-context>
5. Prompt engineering: Be clear and direct: <https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/be-clear-and-direct>

## 1. Kontext und Sessions

| Empfehlung | Beleg | Prüfpunkt in der App |
| --- | --- | --- |
| Jede Anfrage schickt den ganzen bisherigen Verlauf mit. Großer Kontext kostet bei jeder Antwort erneut und macht Claude ungenauer. | Anthropic [1][2] | **Große Kontexte**: Kostenanteil von Anfragen mit über 200k Tokens Kontext. Schwelle 200k: Faustregel. |
| Neue Aufgabe, neue Session: zwischen unabhängigen Aufgaben `/clear`. | Anthropic [1][4] | **Lange Sessions ohne Neustart**: ab 40 Prompts ohne `/clear` oder `/compact` (Faustregel). |
| Lieber selbst und gezielt kompaktieren, z. B. `/compact behalte die API-Änderungen`, statt auf das automatische Zusammenfassen zu warten. | Anthropic [2][4] | **Kompaktierung selbst steuern**: Verhältnis automatisch zu selbst ausgelöst. |

## 2. Prompt-Cache

| Empfehlung | Beleg | Prüfpunkt |
| --- | --- | --- |
| Gelesene Cache-Tokens kosten etwa 10 % des normalen Inputs. Ein stabiler Anfang (CLAUDE.md, Tools) hält die Quote hoch. | Anthropic [3] | **Cache-Quote** mit geschätzter Ersparnis. |
| Der Cache verfällt: mit API-Key nach etwa 5 Minuten, im Abo nach etwa einer Stunde. Nach einer langen Pause wird der ganze Kontext neu eingelesen. | Anthropic [2][3] | **Cache verfallen nach Pausen**: Anfragen nach über 5 Minuten Pause mit großem Kontext und wenig Cache-Treffern. |
| `/usage` weist auf lange Kontexte und Cache-Misses über 10 % hin. | Anthropic [2] | fließt in die Bewertung der Cache-Quote ein. |

## 3. Modellwahl

| Empfehlung | Beleg | Prüfpunkt |
| --- | --- | --- |
| Für Routinearbeit reicht oft Sonnet, das ist deutlich günstiger. Das größte Modell lohnt sich bei schweren Aufgaben. | Anthropic [2] | **Kleine Aufgaben mit großem Modell**: kurze Sessions (unter 8 Antworten) mit Opus oder Fable. Schwelle: Faustregel. |
| Subagenten können mit `model: haiku` laufen und sollen kurze Zusammenfassungen zurückgeben. | Anthropic [2] | **Modell der Subagenten**. |
| Agent-Teams brauchen ein Vielfaches an Tokens (Größenordnung 7×). | Anthropic [2] | Hinweis bei **Ausreißer-Tagen**. |

## 4. Prompts

| Empfehlung | Beleg | Prüfpunkt |
| --- | --- | --- |
| Konkret sein: Datei, Symptom und Ziel nennen. „fix den bug“ zwingt Claude zum breiten Suchen. | Anthropic [1][5] | **Vage Aufträge**: 2 bis 6 Wörter mit Arbeitsverb und ohne Datei, Material oder Ziel. Erkennung per Muster: Faustregel. |
| Material direkt mitgeben: `@datei`, Screenshot, Fehlermeldung, Pipe. | Anthropic [1] | **Material mitgegeben**. |
| Claude etwas zum Prüfen geben: Test, erwartete Ausgabe, „fertig, wenn …“. | Anthropic [1] | **Prüfbares Ziel**. |
| Nach zwei erfolglosen Korrekturen: `/clear` und ein neuer, besserer Prompt mit dem Gelernten, oder mit `/rewind` (zweimal Esc) zurückspringen. | Anthropic [1][4] | **Korrekturschleifen**: Sessions mit drei oder mehr korrigierenden Prompts. |
| Größere Vorhaben erst besprechen oder sich interviewen lassen, Ergebnis in eine SPEC.md, dann in einer frischen Session umsetzen. | Anthropic [1] | Teil der Hinweise im KI-Review. |

## 5. Steuerung

| Empfehlung | Beleg | Prüfpunkt |
| --- | --- | --- |
| Früh mit Esc unterbrechen, wenn Claude in die falsche Richtung läuft, ist günstiger als später zu korrigieren. | Anthropic [1] | **Unterbrechungen**: Häufigkeit wird eingeordnet, nicht bestraft. |
| Plan Mode für größere Änderungen. | Anthropic [1][2] | Hinweis im KI-Review. |

## 6. Tools und Agenten

| Empfehlung | Beleg | Prüfpunkt |
| --- | --- | --- |
| Wichtige Befehle (Build, Test, Lint) und Stolperfallen in die CLAUDE.md, damit Claude sie nicht jedes Mal sucht. Selten gebrauchtes Wissen besser in Skills. | Anthropic [1][2] | **Fehlgeschlagene Tool-Aufrufe**. |
| MCP-Server kosten Kontext; wo es ein CLI-Werkzeug gibt, ist das oft günstiger. Hooks können lange Ausgaben kürzen. | Anthropic [2] | **Suchaufwand pro Auftrag**: über 25 Tool-Aufrufe pro Prompt (Faustregel). |

## 7. Kostenverlauf

| Empfehlung | Beleg | Prüfpunkt |
| --- | --- | --- |
| Durchschnitt laut Anthropic: etwa 13 $ pro Entwickler und aktivem Tag, 90 % bleiben unter 30 $. | Anthropic [2] | **Kosten pro aktivem Tag** vergleicht mit diesen Werten. |
| Tage über dem Dreifachen des typischen Tages genauer ansehen. | Faustregel | **Ausreißer-Tage**. |
| Output und Denken sind die teuersten Tokens; für einfache Aufgaben reicht ein niedrigeres Effort-Level. | Anthropic [2] | **Anteil Output und Denken**. |

## Score

Der Gesamtscore ist eine **Faustregel dieser App**: der gewichtete Mittelwert der Bereiche (Kontext 20 %, Cache 20 %, Modellwahl 15 %, Prompts 15 %, Steuerung 10 %, Tools 10 %, Kostenverlauf 10 %). Er dient zum Vergleichen über die Zeit, nicht als absolute Note. Ersparnisse sind grobe Schätzungen.

## KI-Review

Das optionale Review schickt eine Stichprobe von bis zu 30 Prompts (geschwärzt, je höchstens 1.200 Zeichen) an `claude-opus-5-5` mit einer Anweisung, die die Empfehlungen oben enthält. Zurück kommen ein Score, Stärken, Vorher-Nachher-Beispiele und drei Gewohnheiten für die nächste Woche. Das ist eine Einschätzung des Modells, keine Messung.
