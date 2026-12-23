#!/usr/bin/env bash
set -uo pipefail
cd "$(dirname "$0")"; M=/tmp/bin/sides_escrow_mainnet.so; V=/tmp/bin/sides_escrow_devnet.so
one() { id=$(echo "$1" | cut -d'|' -f1); solo=$(echo "$1" | cut -d'|' -f2); so=/tmp/m/$id.so
  if [ "$solo" = modelo ]; then r=$(timeout 200 node modelo.cjs --so $so --red mainnet --n 60 --desde 1 --pasos 60 --parar 1 2>&1 | grep -E '^FALLO' | cut -c1-150)
  else o=$(timeout 200 node dirigidas.cjs --so $so --red mainnet --solo "$solo" 2>&1); r=$(echo "$o" | grep -E '^MAL' | head -1 | cut -c1-200); echo "$o" | grep -q '^dirigidas' || r="SIN TERMINAR"; fi
  if [ -n "$r" ]; then echo "$id CAZADO | $r"; else echo "$id VIVO | $solo"; fi; }
export -f one
case "$1" in
  vivos)
    date +%T; (node dirigidas.cjs --so $M --red mainnet > /tmp/d1.txt & node dirigidas.cjs --so $V --red devnet > /tmp/d2.txt & grep . vivos.txt | xargs -P 2 -d '\n' -I{} bash -c 'one "{}"' > /tmp/v.txt & wait)
    cut -c1-200 /tmp/d1.txt; echo; cut -c1-200 /tmp/d2.txt; echo; cat /tmp/v.txt; date +%T
    (node modelo.cjs --so $M --red mainnet --n 100000 --desde 1000 --pasos 60 --segundos 330 > /tmp/a.txt & node modelo.cjs --so $M --red mainnet --n 100000 --desde 3000000 --pasos 60 --segundos 330 > /tmp/b.txt &
     node modelo.cjs --so $M --red mainnet --n 100000 --desde 5000000 --pasos 250 --segundos 330 > /tmp/c.txt & node modelo.cjs --so $V --red devnet --n 100000 --desde 9000000 --pasos 60 --segundos 330 > /tmp/d.txt & wait); cat /tmp/a.txt /tmp/b.txt /tmp/c.txt /tmp/d.txt; date +%T;;
esac
