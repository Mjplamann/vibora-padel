# assets/tex — tileable detail normal maps

| File | Source | Licence |
|---|---|---|
| `orange-peel-normal.webp` | @pmndrs/assets 1.7.0 `normals/0027.webp.js` | CC0 1.0 (as distributed by @pmndrs/assets) |
| `grit-normal.webp` | @pmndrs/assets 1.7.0 `normals/0015.webp.js` | CC0 1.0 (as distributed by @pmndrs/assets) |
| `grain-normal.webp` | @pmndrs/assets 1.7.0 `normals/0004.webp.js` | CC0 1.0 (as distributed by @pmndrs/assets) |

The files are the package's base64 payloads decoded to plain WebP (512 x 512) without any other
change. @pmndrs/assets (https://github.com/pmndrs/assets) is published under CC0 1.0 Universal; its
README points to https://github.com/emmelleppi/normal-maps for previews of the normal maps. That
repository carries no separate licence file, so the CC0 grant of @pmndrs/assets is the licence on
record for these three files.

Used as world-space triplanar detail normals (`src/render/detailMaps.js`): orange-peel powder coat on
the court steel, grit on concrete / walls / bark, grain on the bench wood.

## Photographed surfaces (Poly Haven)

| File | Source | Licence |
|---|---|---|
| `ph-floor-diff.webp` | Poly Haven "Concrete Floor Worn 001" (polyhaven.com/a/concrete_floor_worn_001), colour | CC0 1.0 |
| `ph-floor-nor.webp` | Poly Haven "Concrete Floor Worn 001", normal (OpenGL) | CC0 1.0 |
| `ph-floor-rough.webp` | Poly Haven "Concrete Floor Worn 001", roughness | CC0 1.0 |
| `ph-tiles-diff.webp` | Poly Haven "Concrete Tiles 02" (polyhaven.com/a/concrete_tiles_02), colour | CC0 1.0 |
| `ph-tiles-nor.webp` | Poly Haven "Concrete Tiles 02", normal (OpenGL) | CC0 1.0 |
| `ph-tiles-rough.webp` | Poly Haven "Concrete Tiles 02", roughness | CC0 1.0 |

Downloaded as JPG from Poly Haven, resized (colour and normal 1024, roughness 512) and re-encoded as
WebP. Used by `src/render/photoMaps.js` on the club hall floor and the sunset terrace.
