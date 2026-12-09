# Instructions for coding agents

This repository keeps its working rules as skills in `.claude/skills/<name>/SKILL.md`. Claude Code loads them automatically. Other agents: before a task, read every skill below whose "Read when" matches it, and follow it.

| Skill | Read when |
| --- | --- |
| [dev-workflow](.claude/skills/dev-workflow/SKILL.md) | At the start of every session that changes files; creating, committing to, pushing or merging a branch. |
| [product-changes](.claude/skills/product-changes/SKILL.md) | Adding, changing, repricing, retiring or deleting anything sold (print formats, ebook, Spark packs and gifts, membership plans) or a new kind of purchase; touching prices, currencies, markets, shipping, tax codes, coupons, checkout, payments, webhooks or invoices. |
| [ui-components](.claude/skills/ui-components/SKILL.md) | Creating or changing any interface in `books-frontend`. |
| [guide-agent-skills](.claude/skills/guide-agent-skills/SKILL.md) | Adding or changing a skill of the Chat studio's guide. |
| `gsap-*` | Writing animation with GSAP. |

More background: `docs/INVOICES.md`, `docs/LEGAL_TEXTS.md`.
