#!/usr/bin/env bash
set -e
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
echo "SpotiVinyl is available at http://127.0.0.1:8000/"
echo "Open this address in your browser. Press Ctrl+C to stop."
exec python3 -m http.server 8000 --bind 127.0.0.1
