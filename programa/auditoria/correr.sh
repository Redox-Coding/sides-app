#!/usr/bin/env bash
# uso: correr.sh SHARD TOTAL  (desde programa/)
set -uo pipefail
S=$1; N=$2; mkdir -p out/so
SRC=programs/sides_escrow/src; cp -r $SRC /tmp/src0
cargo build-sbf --features mainnet > /tmp/b.txt 2>&1 || { tail -30 /tmp/b.txt; exit 1; }
sha256sum target/deploy/sides_escrow.so | tee out/base_$S.txt
cp target/deploy/sides_escrow.so out/so/_base.so
i=0
for id in $(python3 auditoria/cambios.py list); do
  i=$((i+1)); [ $((i % N)) -eq "$S" ] || continue
  rm -rf $SRC; cp -r /tmp/src0 $SRC
  python3 auditoria/cambios.py apply "$id" || { echo "$id NOAPLICA" | tee -a out/res_$S.txt; continue; }
  t0=$(date +%s)
  if ! cargo build-sbf --features mainnet > /tmp/b.txt 2>&1; then echo "$id NOCOMPILA $(grep -m1 -E '^error' /tmp/b.txt)" | tee -a out/res_$S.txt; continue; fi
  cp target/deploy/sides_escrow.so out/so/$id.so
  t1=$(date +%s)
  if cmp -s out/so/$id.so out/so/_base.so; then echo "$id IDENTICO" | tee -a out/res_$S.txt; continue; fi
  (cd bateria && timeout 400 node bateria.cjs --so ../out/so/$id.so --red mainnet --azar 40 --semilla 1 > /tmp/r.txt 2>&1); c=$?
  if [ $c -eq 0 ]; then (cd bateria && timeout 900 node bateria.cjs --so ../out/so/$id.so --red mainnet --azar 300 --semilla 1 > /tmp/r.txt 2>&1); c=$?; fi
  t2=$(date +%s)
  d=$(grep -c '^FAIL' /tmp/r.txt); a=$(grep '^FAIL' /tmp/r.txt | grep -vc '^FAIL random'); q=$(grep -m1 '^FAIL' /tmp/r.txt | cut -c1-110)
  if [ $c -eq 0 ]; then e=VIVO; else e=CAZADO; fi
  echo "$id $e c=$c dirigidas=$a azar=$((d-a)) build=$((t1-t0))s bat=$((t2-t1))s | $q" | tee -a out/res_$S.txt
done
rm -rf $SRC; cp -r /tmp/src0 $SRC
