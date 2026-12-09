# GlucoTwin reference anatomy

The interactive viewer and case portrait use the same BodyParts3D 4.0 reference body. The five selectable groups are the pancreas, liver, digestive tract, skeletal muscle and adipose tissue. The bones give spatial context. The fat patches are educational illustrations. See [credits and license](ATTRIBUTION.md) and [asset dimensions, anchors and checksum](anatomy_manifest.json).

The patient viewer opens on an anterior abdominal cutaway. Surface shows the outer body, Cutaway reveals the abdominal organs through a fixed window, and Inner anatomy shows the five tissue groups within a translucent outline. Rotating the model rotates that window with the body. Selecting an organ opens its detail view. The case portrait uses the same cutaway shape and material as the interactive viewer.

## Rebuild the model

Download the PART-OF and IS-A 99% reduction OBJ archives and the PART-OF compound-element table from the [BodyParts3D archive](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html). From the repository root, use a Python environment with NumPy and fast-simplification 0.2.0.

```sh
python tools/build_reference_anatomy.py partof_BP3D_4.0_obj_99.zip isa_BP3D_4.0_obj_99.zip partof_element_parts.txt
```

One transform sets the reference standing height to 1.75 m, with +Y up, +Z anterior and +X toward the reference subject's left. Named anchors use that frame. The browser adjusts the camera, crops the shell for torso inspection and draws timeline overlays separately. The model has no patient-specific geometry or clinical validation.

To regenerate the transparent case portrait, start the dashboard's Vite dev server and run `node scripts/render-anatomy-portrait.mjs http://127.0.0.1:5173` in the dashboard folder, using the server's actual port. The script uses Playwright Chromium. Set `CHROME_CHANNEL=chrome` to use an installed Chrome browser.
