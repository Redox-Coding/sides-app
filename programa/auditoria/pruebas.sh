#!/usr/bin/env bash
set -uo pipefail
cd "$(dirname "$0")"; M=/tmp/bin/sides_escrow_mainnet.so; V=/tmp/bin/sides_escrow_devnet.so
case "$1" in
  modelo) node modelo.cjs --so $M --red mainnet --n 200 --desde 1 --pasos 60 --segundos 120;;
  dirigidas) node dirigidas.cjs --so $M --red mainnet; echo; node dirigidas.cjs --so $V --red devnet;;
  todo) node dirigidas.cjs --so $M --red mainnet; echo; node dirigidas.cjs --so $V --red devnet; echo; node modelo.cjs --so $M --red mainnet --n 300 --desde 1 --pasos 60 --segundos 150;;
  largo) (node dirigidas.cjs --so $M --red mainnet > /tmp/d.txt; node dirigidas.cjs --so $V --red devnet >> /tmp/d.txt) &
         (node modelo.cjs --so $M --red mainnet --n 100000 --desde 1000 --pasos 70 --segundos 600 > /tmp/a.txt &
          node modelo.cjs --so $M --red mainnet --n 100000 --desde 5000000 --pasos 200 --segundos 600 > /tmp/b.txt &
          node modelo.cjs --so $V --red devnet --n 100000 --desde 9000000 --pasos 70 --segundos 600 > /tmp/c.txt & wait); wait; cat /tmp/d.txt /tmp/a.txt /tmp/b.txt /tmp/c.txt;;
  vivos) one() { id=$1; b=; a=$(node dirigidas.cjs --so /tmp/m/$id.so --red mainnet 2>&1 | grep '^MAL' | cut -c1-110); [ -z "$a" ] && b=$(node modelo.cjs --so /tmp/m/$id.so --red mainnet --n 80 --pasos 60 --parar 1 2>&1 | grep '^FALLO' | cut -c1-140); if [ -n "$a" ]; then echo "$id CAZADO dirigidas $(echo "$a" | wc -l) | $(echo "$a" | head -1)"; elif [ -n "$b" ]; then echo "$id CAZADO modelo | $b"; else echo "$id VIVO"; fi; }; export -f one
    one _base; tr ' ' '\n' < vivos.txt | grep . | xargs -P 4 -I{} bash -c 'one {}' ;;
esac
