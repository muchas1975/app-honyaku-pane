#!/bin/sh
set -eu
cd "$(dirname "$0")"
export MACOSX_DEPLOYMENT_TARGET=26.4
/usr/bin/swiftc -enable-bare-slash-regex -O LocalTranslator.swift Transcript.swift Pane.swift App.swift -o "$1"
