#!/bin/sh
# tools/tour.sh <map> <out dir> [bots]  A short autopilot race with four pictures, for a quick look at a map.
U="${URL:-http://127.0.0.1:5170}/?solo=$1&bots=${3:-7}&autopilot"
I='JSON.stringify({s:Math.round(gravityKart.race.me.state.s),kmh:Math.round(gravityKart.race.me.state.speed*3.6),w:gravityKart.world.stats()})'
exec node tools/shot.mjs "$U" "$2/$1-1.jpg" --timeout=60000 --delay=3500 -- "$2/$1-2.jpg" --delay=9000 --eval="$I" -- "$2/$1-3.jpg" --delay=8000 --eval="$I" -- "$2/$1-4.jpg" --delay=8000 --eval="$I"
