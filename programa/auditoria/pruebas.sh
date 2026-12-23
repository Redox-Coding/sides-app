#!/usr/bin/env bash
set -uo pipefail
cd "$(dirname "$0")"; M=/tmp/bin/sides_escrow_mainnet.so; V=/tmp/bin/sides_escrow_devnet.so
case "$1" in
  modelo) node modelo.cjs --so $M --red mainnet --n 200 --desde 1 --pasos 60 --segundos 120;;
  dirigidas) node dirigidas.cjs --so $M --red mainnet; echo; node dirigidas.cjs --so $V --red devnet;;
  todo) node dirigidas.cjs --so $M --red mainnet; echo; node dirigidas.cjs --so $V --red devnet; echo; node modelo.cjs --so $M --red mainnet --n 300 --desde 1 --pasos 60 --segundos 150;;
  largo) (node modelo.cjs --so $M --red mainnet --n 100000 --desde 1000 --pasos 70 --segundos 840 > /tmp/a.txt &
          node modelo.cjs --so $M --red mainnet --n 100000 --desde 5000000 --pasos 200 --segundos 840 > /tmp/b.txt &
          node modelo.cjs --so $V --red devnet --n 100000 --desde 9000000 --pasos 70 --segundos 840 > /tmp/c.txt & wait); cat /tmp/a.txt /tmp/b.txt /tmp/c.txt;;
esac
