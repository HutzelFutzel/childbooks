# Common-word lists

One file per book language (`<language>.txt.gz`, the base code of the language: `en`, `de`, …): the words common in that language, one per line, lowercased and case-folded (ß is spelled "ss"), most frequent first. The rare-word check (`books-frontend/src/core/story/wordLevel.ts`) flags a story's words that are not on its language's list; the line editor then judges each one. The backend reads them through `functions/src/commonWords.ts`, the story evaluation through `scripts/story-eval/eval.ts`.

## Source and license

Built from [wordfreq](https://github.com/rspeer/wordfreq) by Robyn Speer, whose word-frequency data is licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) and includes data from Google Books Ngrams, Wikipedia, OpenSubtitles, SUBTLEX, Twitter, Reddit and others (see wordfreq's README for each source's license). These lists are an adaptation of that data and are shared under the same license: credit wordfreq wherever the lists are redistributed.

## Regenerating

Every word with a Zipf frequency of 3.0 or more (about once per million words) in wordfreq's `best` list, made only of letters, apostrophes and hyphens:

```bash
pip install wordfreq
python3 - <<'PY'
import gzip, re
from wordfreq import iter_wordlist, zipf_frequency
ok = re.compile(r"^[^\W\d_]+(?:['’-][^\W\d_]+)*$")
for lang in ["en", "de", "fr", "nl", "tr", "pl", "es", "it", "pt"]:
    words = []
    for w in iter_wordlist(lang, "best"):
        if zipf_frequency(w, lang, "best") < 3.0:
            break
        if ok.match(w):
            words.append(w)
    with gzip.open(f"functions/data/common-words/{lang}.txt.gz", "wt", encoding="utf-8") as f:
        f.write("\n".join(words) + "\n")
PY
```

A new book language needs its list here as well (`yarn check:languages` fails without one).
