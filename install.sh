#!/bin/sh
set -eu

repo_root=$(CDPATH= cd "$(dirname "$0")" && pwd)
bin_dir="$HOME/.local/bin"
target="$bin_dir/salvo"

mkdir -p "$bin_dir"
chmod +x "$repo_root/salvo"
if [ -L "$target" ] || [ -e "$target" ]; then
  rm -f "$target"
fi
ln -s "$repo_root/salvo" "$target"

printf 'salvo installed: %s -> %s\n' "$target" "$repo_root/salvo"
