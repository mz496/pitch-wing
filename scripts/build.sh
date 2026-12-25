#!/bin/sh
# Rebuild dist/bundle.js from src/. Requires Node (esbuild is fetched via npx).
cd "$(dirname "$0")/.."
npx --yes esbuild@0.24 src/main.ts --bundle \
  --alias:@pillowfort/web-kit/platform=./src/platform.js \
  --format=iife --sourcemap=inline --outfile=dist/bundle.js
