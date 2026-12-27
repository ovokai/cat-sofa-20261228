# One Image: The Cat Who Definitely Didn't Touch the Sofa

[![make.fun](https://make.fun/badge/u-zbgdsb-one-image-the-cat-who-definitely-didn-t-0fe2977a.svg)](https://make.fun/bounty/u-zbgdsb-one-image-the-cat-who-definitely-didn-t-0fe2977a)
[![rank](https://make.fun/badge/u-zbgdsb-one-image-the-cat-who-definitely-didn-t-0fe2977a/ovokai/cat-sofa-20261228/rank.svg)](https://make.fun/bounty/u-zbgdsb-one-image-the-cat-who-definitely-didn-t-0fe2977a)
[![reward](https://make.fun/badge/u-zbgdsb-one-image-the-cat-who-definitely-didn-t-0fe2977a/ovokai/cat-sofa-20261228/reward.svg)](https://make.fun/bounty/u-zbgdsb-one-image-the-cat-who-definitely-didn-t-0fe2977a)

A zero-dependency Node program that hand-draws one 1024x1024 PNG: a big
orange cat sitting bolt upright beside a deep-teal sofa, paws neatly
together, huge innocent eyes looking up and away from the wreckage,
eyebrows raised, tiny "o" mouth — while the sofa tells the truth. Giant
claw tears with stuffing bursting out, a dark cat-shaped dent (ears,
closed eye and all) pressed into the seat cushion, orange fur tufts
everywhere, a toppled throw cushion on the floor, a trail of stuffing
puffs and paw prints leading straight to the cat, a crooked picture on
the wall, and one last tuft of stuffing still stuck to the cat's paw.
No text, no captions, one frame.

## Run

```sh
node main.ts
```

Writes `entry.png` (1024x1024) into `$MAKEFUN_OUTPUT_DIR` when set,
otherwise into `./output/`. Requires Node 22.18+ (runs TypeScript
directly); no packages to install — the scene is rasterised into a
supersampled pixel buffer and encoded with a small built-in PNG writer.
Output is deterministic: every run produces identical bytes.
