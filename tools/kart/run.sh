#!/bin/sh
# Rebuilds public/assets/kart. Needs the ambientCG sets and MPFB from the caches below. Usage: run.sh [textures|driver|karts|crowd ...]
H=$(cd "$(dirname "$0")" && pwd); OUT=$H/../../public/assets/kart
C=${C:-$HOME/.cache/gravity-kart-assets/kart}; A=${A:-$HOME/.cache/hollow-six-assets}
export BLENDER_USER_RESOURCES=$A/cfg
bl() { flock /tmp/gravity-kart-blender.lock "$A/blender/blender" -b --python-exit-code 1 -P "$@"; }
for step in ${*:-textures driver karts}; do case $step in
  textures) python3 -I "$H/textures.py" "$C" "$OUT" ;;
  driver) bl "$H/driver.py" -- "$OUT" ;;
  karts) bl "$H/karts.py" -- "$OUT" $KARTS ;;
  crowd) mkdir -p "$C/crowd" && bl "$H/crowd.py" -- "$A/x" "$C/crowd" && python3 -I "$H/atlas.py" "$C/crowd" "$OUT/../props" ;;
esac || exit 1; done
ls -l "$OUT"
