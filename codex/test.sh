#!/bin/sh
set -eu
cd "$(dirname "$0")"
dir="$(mktemp -d)"
trap 'rm -f "$dir/tests"; rmdir "$dir"' EXIT
swiftc -enable-bare-slash-regex LocalTranslator.swift Transcript.swift Pane.swift Tests.swift -o "$dir/tests"
output="$("$dir/tests")"
printf "%s\n" "$output"
printf "%s\n" "$output" | grep -q "cache checks passed\."
python3 -B test_hook.py
