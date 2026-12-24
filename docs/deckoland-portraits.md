# Deckoland portraits used by Space

The six portraits in Space are a derivative of Deckoland's player art, not a new character set. Source: Deckoland commit `2933ff0a60596e03b47b70a3ecc6e82819c4ea73` (`main` as verified for this import).

| Space key | Deckoland key | Game selection | Default dye |
| --- | --- | --- | --- |
| round | red | 둥근형 | #df6351 |
| wave | yellow | 물결형 | #e9ad52 |
| flat | green | 납작형 | #8fa65b |
| drop | drop | 물방울형 | #65beae |
| perk | tuft | 쫑긋형 | #eea466 |
| ray | ray | 가오리형 | #688fd6 |

Only the selectable portraits are included. The retired long Decko, NPCs, clothing, maps, and other game art are not included. Early Space profiles still keep their names, dyes, and movement preferences; the early seed shape resolves to the flat Decko. The three previously matching shape selections resolve to their official Deckoland models.

## Reproduction

1. Use the selectable order in `src/shared/content.ts`, labels from `src/client/ui/decko-shape.ts`, and dyes from `src/shared/avatar.ts`.
2. Load only `src/client/assets/decko.webp` and `src/client/assets/shore-friends.svg` in a local renderer. Use the matching six `SPRITES` from `src/client/render/atlas.ts` and the game’s `ActorArt` from `src/client/render/actor-art.ts`. The Space bake does not load `friends.webp` (the atlas also contains the retired shape) or the cutaway texture.
3. For every shape and dye offered by Space, take frame zero of `ActorArt.sprite(kind, color).atlas` and bake its eye layer separately. For attention, use the official `look-surprise-${kind}` eye texture. Draw each into a 300×238 transparent image with a 2× canvas transform, X = `75 − 1.72 × avatarSize.w × sprite.centre`, Y = `101 − 1.72 × avatarSize.h × sprite.sole`, and both dimensions scaled by 1.72. Eyes and body use the same geometry. Paint the eye layers solid `#311a0d`, keeping their alpha, so the eyes have no white catchlight. Compress with `cwebp -lossless -exact -z 7`.
4. Store `<shape>-<dye>.webp`, `<shape>-eyes.webp` and `<shape>-notice.webp` under `src/assets/decko`. Use the same original round body and eyes to generate the source package icon through `iconCanvas`.
5. Run `npm test` to confirm that every pair exists and has a unique icon. Check the setting, home/title-bar icon and favicon with a fresh browser profile.

Space reads these local, minimal derivatives. It does not reach the game server, access a Deckoland account, or load assets at runtime from another origin.
