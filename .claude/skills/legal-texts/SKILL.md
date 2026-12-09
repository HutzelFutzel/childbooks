---
name: legal-texts
description: Write, update or review the shop's legal texts - Imprint (Impressum), Privacy Policy (Datenschutzerklärung), Terms (AGB) with withdrawal notice (Widerrufsbelehrung), cookies, AI-content, accessibility, DMCA, affiliate terms - in German and English, using the business details as {{placeholders}} so every fact lives in one place. Use whenever asked to generate, draft, translate, fill in, check or change any legal or policy text for this project, or when a feature change (new processor, new payment option, new data use) may require a legal text to change.
---

# Legal texts

The shop's legal texts are published in **Admin → Legal documents** (one text per document and language, served at `/legal/{slug}`). This skill writes those texts. It does not publish them: the user pastes each draft into the document's **Text** tab and clicks **Publish**.

**Not legal advice.** Every draft ends with a short list of points for a lawyer or legal-text service (eRecht24, IT-Recht Kanzlei, Händlerbund, …) to check. Say so in your answer, once, without hedging every sentence.

## The single source of truth

Facts that several texts repeat (name, address, email, VAT ID, register entry, responsible person, data protection authority, …) are entered once under **Business details** and stored in `appConfig/legal.facts`. Texts refer to them as placeholders, filled in when the page renders:

```markdown
{{business.name}}
{{address.full}}
E-Mail: {{contact.email}}
```

Rules:

1. **Never type a fact that exists as a placeholder.** Not in the Imprint, not in the Privacy Policy's controller section, not in the Terms' "who we are". Use the placeholder, even if the user told you the value.
2. The keys are defined in `books-frontend/src/core/config/legalFacts.ts` (`LEGAL_FACTS`, `DERIVED_LEGAL_FACTS`). **Read that file first**: it is the authoritative list; `references/facts.md` explains each one. Don't invent keys. If a text needs a fact that has no key (for example a second address, or a DPO's email), either write it out and flag it, or propose adding a key to `LEGAL_FACTS` (and to `references/facts.md` and the invariants in `scripts/legal-invariants.ts`).
3. A placeholder whose fact is empty renders as nothing. So a line like `VAT ID: {{tax.vatId}}` must only be in the text when the business has a VAT ID. Decide which lines to include from the answers you collected (see *Questions* below), not by hoping the value exists.
4. Values the user gave you that belong in Business details: list them at the end of your answer under **Enter in Business details**, key by key, so they can type them in. Never put private data (home address, phone number, tax number) anywhere else: not in a commit, not in a file in the repository.

## Workflow

### 1. Find out what exists

- Which documents and chapters the shop has, and their headings: `LEGAL_DOC_CATALOG` in `books-frontend/src/core/config/legal.ts`. Chapters (withdrawal, refunds, cookies, AI content, accessibility, DMCA) live **inside** Terms or Privacy and are found by their heading; use the headings from each entry's `anchors` exactly (e.g. `## Widerrufsbelehrung` / `## Right of withdrawal`), or the chapter links break.
- How the product actually works. Legal texts must describe reality, so read the code, not your assumptions. `references/discovery.md` lists where to look (processors, data stored, payments, emails, analytics, cookies, AI, print, children's photos).
- If the user pasted an existing text, treat it as the starting point and keep what is still right.

### 2. Ask what the code can't tell you

Read `references/questions.md`. It lists, per document, what must be known and which answers have a safe default. Then:

- Ask **only** questions whose answer is required and not already clear from the conversation, the code or Business details. Don't ask what you can find out.
- Use the `AskUserQuestion` tool for choices (up to 4 questions per call, 2–4 options each, recommended option first). Ask free-text facts (names, addresses, register numbers) in plain chat, all at once.
- Never guess a legally relevant fact (legal form, VAT status, whether there is a DPO, number of employees, whether the business takes part in arbitration, whether ads/pixels run, whether US users are targeted). If it is unknown and has no safe default, ask. If the user doesn't know, write the safer variant and flag it.
- Explain a question in one short clause when its effect isn't obvious ("Do you have a VAT ID? Only then does it go into the imprint").

### 3. Write

- One file per document and language: `legal-drafts/{slug}.{locale}.md` (the folder is git-ignored; create it). Markdown only. `#` title, `##` chapters, `###` sub-sections.
- German is the binding version for German consumers; write German first, then English as a faithful translation (`references/style.md`). Same structure and headings order in both.
- Follow the per-document requirements in `references/documents.md`. Cover every mandatory item; leave out whole sections that don't apply instead of writing "not applicable".
- Statutory model texts (Muster-Widerrufsbelehrung, Muster-Widerrufsformular) are used **verbatim** in their statutory wording, with only the bracketed parts filled in.
- Plain, short sentences. No marketing tone. No invented facts, figures, deadlines or providers.

### 4. Check before handing over

- Every `{{key}}` used exists in `legalFacts.ts`: `grep -o '{{[^}]*}}' legal-drafts/*.md | sort -u` and compare.
- Chapter headings match the catalogue anchors (both languages).
- No fact typed out that has a placeholder (search the drafts for the email, street, name).
- The German and English versions say the same thing.
- Nothing contradicts the code (prices shown incl. VAT? which payment methods? retention periods in `functions/src/cleanup.ts`?).

### 5. Hand over

Answer with:

1. The files written, as links.
2. **Enter in Business details**: the facts to type in, by label.
3. **Publish**: for each file, which document and language tab it goes into; and whether the version must be raised first (material change → raise the version under *Settings*, save, publish, then *Email all users* from the ⋯ menu if users must be told).
4. **For your lawyer**: 3–8 concrete points that need a professional check (not generic disclaimers).

## Changing a text later

- A new processor, data use, payment method or price model usually changes the Privacy Policy or Terms. When a code change in this session adds one, say so and offer to update the text.
- Typo fixes keep the version. Material changes raise it (users are asked to accept again at signup; `Email all users` notifies existing ones).
- Never rewrite a whole document for a small change: change the affected section and show a short before/after.

## Related skills

For a review of a contract someone sent, a DPA, a DSAR, a PIA or a GDPR check of code, the `legal:*`, `privacy-legal:*` and `gdprgard-compliance:*` skills fit better. This skill is for the shop's own published texts.
