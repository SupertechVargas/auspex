#!/bin/bash
# Lance Auspex depuis le Terminal (alternative à Auspex.app). Ctrl+C pour arrêter.
cd "$(dirname "$0")" || exit 1
if [ ! -x bin/macmon ] && ! command -v macmon >/dev/null 2>&1; then
  echo "macmon est absent : les capteurs resteront vides (voir README.md)."
fi
mkdir -p logs
exec /usr/bin/python3 -I server.py --log logs "$@"
