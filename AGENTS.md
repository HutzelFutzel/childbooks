# Instructions for coding agents

This repository keeps its working rules as skills in `.claude/skills/<name>/SKILL.md`. Claude Code loads them automatically. Other agents: before a task, read every skill below whose "Read when" matches it, and follow it.

| Skill | Read when |
| --- | --- |
| [dev-workflow](.claude/skills/dev-workflow/SKILL.md) | At the start of every session that changes files; creating, committing to, pushing or merging a branch. |
| [product-changes](.claude/skills/product-changes/SKILL.md) | Adding, changing, repricing, retiring or deleting anything sold (print formats, ebook, Spark packs and gifts, membership plans) or a new kind of purchase; touching prices, currencies, markets, shipping, tax codes, coupons, checkout, payments, webhooks or invoices. |
| [config-keys](.claude/skills/config-keys/SKILL.md) | Code starts reading a new key, token, secret, endpoint URL, env var or per-environment value; integrating a new third-party service; a feature that falls back while something is unset. |
| [ui-components](.claude/skills/ui-components/SKILL.md) | Creating or changing any interface in `books-frontend`. |
| [guide-agent-skills](.claude/skills/guide-agent-skills/SKILL.md) | Adding or changing a skill of the Chat studio's guide. |
| [add-book-language](.claude/skills/add-book-language/SKILL.md) | Adding a book (content) language or region; changing a language's rhyme, syllable, phrase or example rules in `core/languages`; any story code that would treat one language differently from another. |
| [multi-language-books](.claude/skills/multi-language-books/SKILL.md) | Reading or writing a book's words (`spread.text`, `config.storyText`, text box spans, `storyBoxOf`, the page-words gate, the book merge); anything that shows, edits, translates or prints them; building any part of `docs/MULTI_LANGUAGE.md`. |
| `gsap-*` | Writing animation with GSAP. |

More background: `docs/INVOICES.md`, `docs/LEGAL_TEXTS.md`, `docs/MULTI_LANGUAGE.md`.
