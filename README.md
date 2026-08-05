# 🌊 Super Splash Slide

A 3D water slide game. Ride a giant twisting flume down from a very tall tower,
grab coins, dodge the floaties, jump the rails for big air — then launch off the
gold ramp at the end and make the biggest splash you can in the pool.

Two ways to play: **Free Ride** for a random slide and a high score, or
**Levels** to race a rival slider down endlessly bigger courses.

**To play: open `index.html`.** Double-click it, or drag it into a browser. No
installing, no internet needed — everything, including the 3D engine, is inside
that one file.

## Controls

| | Keyboard | Touch |
|---|---|---|
| Steer | `←` `→` or `A` `D` | Hold the left or right half of the screen |
| Jump | `W` or `↑` | 🆙 button |
| Tuck (go faster) | `Space` | ⚡ button |
| Start / ride again | `Enter` or `R` | the buttons |
| Mute | `M` | — |

## Level mode 🏁

Levels never run out. Each one is a brand new slide — longer, taller and twistier
than the last — and a rival slider races you down it. First to the end of the
flume wins.

**To move on, just finish the level in the pool.** Beating the rival is what
earns you the extra star, not what unlocks the next slide. Only missing the pool
completely means you have to run it again.

Three stars per level:

- ⭐ beat the rival
- ⭐ land in the pool
- ⭐ collect 70% of the coins

The slides curve hard, so the sideways push in the spirals will throw you at the
rail if you don't manage your line — but going over the rail is recoverable.
While you're in the air your flight turns to follow the flume below, so if you
let go of the steering you'll drop back into the chute further down and collect
an air bonus. Steering nudges that aim; steering hard against it for the whole
flight is how you miss, and hitting the ground starts the level over.

## How to play

- **Coins** are laid out in weaving lines — steer along them. Five in a row is a
  combo bonus.
- **Beach balls, ducks and rubber rings** are in the way. Hit one and you lose
  speed and your combo, so steer around them.
- **Blue boost pads** in the middle of the chute give you a little push. Ride
  low through the middle to catch them.
- **Ride high on the wall** in the spirals to score a wall-ride bonus.
- **Jump** to fly high out of the chute. Land back in it and you get an air bonus
  (and a shortcut if you skipped a chunk of the slide) — but if you touch the
  **ground**, the run starts over from the top, so pick your moment. Jump out of
  a tuck for extra height, and steer in mid-air to line up your landing.
- **Going over the rail** happens easily on the tight turns. That counts as
  flying too — hands off the steering and you'll usually drop back into the
  chute further down the slide, which pays an air bonus. Steer away from the
  flume and you'll miss it, and hitting the ground restarts the run.
- **The gold ramp at the end** launches you at the pool. Press **JUMP** as you
  hit it for a **PERFECT LAUNCH** — much more height, much more distance, +300.
- Land in the pool for a full score. Miss it and you only keep 40%. Hit the
  bullseye in the middle for +500.

## Coins and the shop

Coins you collect are banked when you finish a run (crash and you lose that
run's coins). Spend them in the **🛒 Shop**:

- **Skins** — Swimmer, Scuba Diver, Pirate, Superhero, Robo-Kid
- **Floaties** — Classic Ring, Rubber Duck, Flamingo, Sea Turtle, Unicorn
- **Turbo Floaty** — five speed upgrades that cut drag and push you along faster

## Daily gift

Come back each day for a **🎁 Daily Gift**: coins, a locked floaty, or a locked
skin. Claim it on consecutive days to build a streak — the longer the streak,
the bigger the coin bonus (up to 7 days).

Progress (coins, unlocks, best score, streak) is saved in the browser, so use
the same browser to keep it.

Every run uses a different slide layout — press **🎲 New Slide** for a fresh one.

## Working on the game

The playable file is generated, so don't edit `index.html` by hand:

```
src/game.js             the game (this is the file to edit)
src/shell.html          the page, HUD, menus and CSS
src/three.module.min.js three.js r160, vendored (MIT)
build.mjs               stitches the three into index.html
```

```bash
node build.mjs          # rebuild index.html after changing anything in src/
```

The build inlines three.js and wraps the game in its own scope, which is what
lets the finished page run straight from the filesystem with no server and no
network.
