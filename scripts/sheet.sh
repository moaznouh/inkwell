#!/bin/zsh
# usage: sheet.sh out.png cols w files...
out=$1; cols=$2; w=$3; shift 3
d=$(mktemp -d); i=0
for f in "$@"; do cp "$f" "$d/$(printf %03d $i).png"; ((i++)); done
rows=$(( (i+cols-1)/cols ))
ffmpeg -loglevel error -y -framerate 1 -i "$d/%03d.png" -vf "scale=$w:-1,tile=${cols}x${rows}:padding=6:color=black" -frames:v 1 "$out"
