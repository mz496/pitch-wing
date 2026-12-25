# List available recipes
default:
    @just --list

# Rebuild dist/bundle.js from src/
build:
    ./scripts/build.sh

# Serve the site locally at http://localhost:8000 (localhost counts as a secure context for the mic)
serve port="8000":
    python3 -m http.server {{port}}
