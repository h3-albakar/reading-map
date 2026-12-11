#!/bin/sh
# Copies the canonical skill into the plugin and the upload folder, and (optionally) zips the upload folder.
set -e
cd "$(dirname "$0")"
SRC=../skill/reading-map-helper/SKILL.md
cp "$SRC" reading-map/skills/reading-map-helper/SKILL.md
cp "$SRC" skill-upload/reading-map-helper/SKILL.md
if [ "$1" = "--zip" ]; then (cd skill-upload && rm -f ../reading-map-helper.zip && zip -qr ../reading-map-helper.zip reading-map-helper && echo "wrote plugin/reading-map-helper.zip"); fi
