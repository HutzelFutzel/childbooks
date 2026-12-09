# Style

- **Plain language.** Short sentences, active voice, "wir/Sie" in German,
  "we/you" in English. Legal terms where they are the precise word
  (Widerrufsrecht, Verantwortlicher), explained once if not obvious.
- **German first.** It is the binding text for German consumers. The English
  version is a faithful translation, not a rewrite: same sections, same order,
  same headings (translated), same facts. Where English law terms differ,
  translate the meaning and keep the German statute citation (§ 312g BGB).
- **Structure.** `#` document title, `##` chapters, `###` sub-sections.
  Numbered chapters (`## 1. Geltungsbereich`) are fine in the Terms; keep the
  catalogue chapter headings unnumbered **or** make sure the anchor still
  matches (anchors are the slugified heading text, so "## 9. Widerrufsbelehrung"
  becomes `9-widerrufsbelehrung` and breaks the link). Prefer unnumbered for
  catalogue chapters.
- **No filler.** No "we take your privacy very seriously", no repeating the
  law back at the reader, no "not applicable" sections.
- **Dates and versions.** End each document with "Stand: {month year}" /
  "Last updated: {month year}" only if the user doesn't use the admin's
  effective date (the page already shows version and effective date).
- **Links.** Internal links as relative paths: `/legal/privacy`,
  `/legal/terms#withdrawal`, `/cancel`. Never hard-code the domain.
- **Formatting.** Markdown only; tables are fine (GFM). No HTML unless a table
  needs it. No emoji.
- **Statutory models** (withdrawal notice and form) keep their official wording
  and layout, including the instructions in the model that must be followed
  when filling it in (and then removed).
