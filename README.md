# Gravity Kart

Online downhill racing in the browser. The karts have no engine: gravity does the work, and you do the rest.

Play it at https://games.r34p3r-dhan.in/gravity-kart/

| | |
|---|---|
| ![Sky Deck](docs/skydeck.jpg) | ![Sky Deck, from the driver's seat](docs/skydeck-seat.jpg) |
| ![Kaltenpass](docs/alpine.jpg) | ![Dry Creek Mesa](docs/mesa.jpg) |
| ![Old Harbour](docs/town.jpg) | ![Mount Ember](docs/ember.jpg) |

- Five courses of 2.3 to 3.2 km from line to finish: a narrow deck on stilts over a forest, an alpine pass, a desert canyon, a harbour town at night in the rain, and a volcano.
- Up to eight racers, people and bots together. Public rooms, private rooms with a code, or solo.
- Real rigid-body physics: four sprung wheels, tyre slip, load transfer, air drag, slipstream and contact between karts.
- Weight matters. Sandbags on the road make you heavier, so you roll faster and corner worse. Throw one off to lighten up, and to give the kart behind you something to think about.
- Keyboard, gamepad and touch.

## Run it

```
npm install
npm run build
npm start          # http://localhost:8791
```

`npm run dev` runs the game server and Vite together. `npm test` runs the tests.
Open the page from another device on your network to race against it.

## Controls

| | Keyboard | Gamepad |
|---|---|---|
| Steer | A D or arrow keys | Left stick |
| Tuck (push with your foot when slow) | W or up | A or right trigger |
| Brake | S or down | Left trigger |
| Slide the rear | Space | B |
| Throw a sandbag | E or Shift | X |
| Back on the road | R | View / Select |
| Camera, look back, horn | C, B, H | Y, left bumper, right bumper |

Press W as the lights go green for a good push start.

## How it is put together

- `src/core/track.js` compiles a short list of sections (`src/tracks/*.js`) into the road, its banking and jumps, and the land around it. Physics, picture and server all use the same surface.
- `src/sim` is the physics and the bots: plain JavaScript, 120 steps a second, deterministic, tested in Node.
- `src/world` draws land, road, sky, weather and post-processing. `src/world/dress` builds the scenery of each course.
- `src/kart` is the karts and drivers, modelled by the Blender scripts in `tools/kart`.
- `src/fx`, `src/audio`, `src/ui` are particles and cameras, sound, and menus.
- `tools/packs.js` joins the assets into a few packs at build time, so opening the game takes under 20 requests. List a new asset there, or it loads as a file of its own.
- `src/net` and `server` are online play. Each player simulates their own kart; the server owns rooms, the clock, sandbags and results, and refuses impossible movement. It runs on Node or as a Cloudflare Worker with a Durable Object.

## Credits

Textures, skies, models and sounds from other people are CC0 or otherwise free to redistribute. They are listed in [`public/assets/CREDITS.md`](public/assets/CREDITS.md).
