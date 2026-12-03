# Textures

All textures are crops of CC0 scans from Poly Haven (wood: Jenelle van Heerden;
book cloth: Rob Tuytel).
License: CC0 1.0 (public domain). Free for commercial use, no attribution
required.

- `oak-shelf-front.jpg`, `oak-shelf-top.jpg`: horizontal crops of the
  **Oak Veneer 03** diffuse map (2k): https://polyhaven.com/a/oak_veneer_03
  Used by `src/ui/components/WoodShelf.tsx`.
- `oak-frame-h.jpg`, `oak-frame-v.jpg`: the same Oak Veneer 03 grain as
  short strips, with the grain running along the strip, for the top/bottom
  (`-h`) and side (`-v`) bars of a picture frame.
- `walnut-frame-h.jpg`, `walnut-frame-v.jpg`: strips of the **Walnut Veneer**
  diffuse map (2k): https://polyhaven.com/a/walnut_veneer
  `-h` has the grain running horizontally (top/bottom bars), `-v` vertically
  (side bars); both come from the same slice of the scan.
  Used by `src/ui/components/PhotoFrame.tsx`.
- `book-linen.jpg`: the **Book Pattern** colour map (`col1`, 2k), scaled to
  1024², converted to neutral light grey and contrast-normalised so it can be
  multiply-tinted to any cloth colour. Still tiles seamlessly.
  https://polyhaven.com/a/book_pattern
  Used by `src/ui/library/LinenCover.tsx`.
