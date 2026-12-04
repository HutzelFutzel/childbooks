# Invoice fonts

Used by `src/invoices/render.ts`. Licensed under the SIL Open Font License 1.1 (see the `OFL-*.txt` files).

- **Fraunces** 600 and 400 italic: from `@expo-google-fonts/fraunces`, unchanged.
- **Inter** 400, 500, 600 and 700: from `@expo-google-fonts/inter`, pre-cleaned.

pdf-lib's font subsetter drops glyphs of the stock Inter files, which leaves letters missing in the PDF. The Inter files here are reduced with fonttools first: Latin, Latin Extended, Greek and Cyrillic are kept; hinting and every layout feature except kerning are removed. To regenerate them:

```bash
pip install fonttools
python3 -m fontTools.subset Inter_400Regular.ttf \
  --unicodes='U+0000-024F,U+0370-03FF,U+0400-04FF,U+1E00-1EFF,U+2000-206F,U+20A0-20CF,U+2100-214F,U+2190-21FF,U+2212,U+2022,U+00A0-00FF' \
  --layout-features='kern' --no-hinting --output-file=assets/fonts/Inter_400Regular.ttf
```
