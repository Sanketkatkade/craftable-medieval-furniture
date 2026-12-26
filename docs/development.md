# Development

| Folder | Content |
|---|---|
| `behavior` | Blocks, items, entities, recipes and the script |
| `resource` | Models, textures, icons and text |
| `docs` | Guides |

## How large pieces work

A custom block model can be at most 30 x 30 x 30 pixels, so large pieces are split into parts. Each part is the same block with a different `medieval_furniture:part` state, and `medieval_furniture:row` when there are more than 16 parts. The `medieval_furniture:furniture` component lists where each part sits next to part 0. The script checks the space, places all parts, and removes them together.

| Parameter | Meaning |
|---|---|
| `front` | Side of the model that faces the player |
| `parts` | Position of each part, in blocks from part 0 |
| `columns` | Number of values of the part state |
| `seats` | Places where a player can sit |
| `dyeable` | Can be coloured with dye |
| `wall` | Can only be placed on the side of a block |

## Release

Raise the version in both manifests and add a section to `CHANGELOG.md`. A push builds the `.mcaddon` and publishes the release for that version.

## Branches

`main` is always for the latest Minecraft version. When an update needs different code, the old `main` is renamed to its game version.
