#!/bin/sh
# Builds the Tauri app and runs the in-webview self-test (shims ↔ Rust host). Linux: needs xvfb-run.
set -e
cd "$(dirname "$0")/../src-tauri"
cargo build ${RELEASE:+--release} >/dev/null
BIN=target/${RELEASE:+release}${RELEASE:-debug}/fabro
export FABRO_DATA="${FABRO_DATA:-$(mktemp -d)}"
OUT=$(FABRO_SELFTEST=1 timeout 60 xvfb-run -a "$BIN" 2>/dev/null | grep '^SELFTEST' || true)
echo "$OUT" | sed 's/^SELFTEST //' | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s||"[]");for(const x of r)console.log((x.ok?"ok  ":"FAIL")+" "+x.name+(x.extra?" — "+x.extra:""));process.exit(r.length&&r.every(x=>x.ok)?0:1)})'
