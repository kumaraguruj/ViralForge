#!/usr/bin/env bash
# Generates the bundled music bed and SFX with ffmpeg synthesis, so every sound we ship is our own (no licences to track).
set -euo pipefail
out="$(dirname "$0")/../public/audio"
mkdir -p "$out"
# 64 s mellow pad: three detuned sines (A minor-ish) with slow tremolo, low-passed.
ffmpeg -y -loglevel error \
  -f lavfi -i "sine=frequency=220:duration=64" -f lavfi -i "sine=frequency=261.63:duration=64" -f lavfi -i "sine=frequency=329.63:duration=64" \
  -filter_complex "[0][1][2]amix=inputs=3,tremolo=f=0.25:d=0.4,lowpass=f=1200,volume=0.6,afade=t=in:d=2,afade=t=out:st=62:d=2" \
  -ac 2 -b:a 128k "$out/music-bed.mp3"
# Punchline pop: short rising chirp with fast decay.
ffmpeg -y -loglevel error -f lavfi -i "sine=frequency=880:duration=0.25" \
  -af "asetrate=44100*1.5,aresample=44100,afade=t=out:st=0.05:d=0.2,volume=0.8" -ac 2 -b:a 128k "$out/sfx-pop.mp3"
echo "wrote $out/music-bed.mp3 and $out/sfx-pop.mp3"
