#!/bin/sh
set -eu

force=0
case "${1:-}" in
  "") ;;
  --force) force=1 ;;
  *) printf 'usage: %s [--force]\n' "$0" >&2; exit 2 ;;
esac

repo_root=$(CDPATH='' cd "$(dirname "$0")" && pwd)
bin_dir="$HOME/.local/bin"
target="$bin_dir/salvo"
source="$repo_root/salvo"

mkdir -p "$bin_dir"
chmod +x "$source"

if [ -d "$target" ] && [ ! -L "$target" ]; then
  printf 'salvo install refused: %s is a directory\n' "$target" >&2
  exit 1
fi

if [ -L "$target" ]; then
  current=$(readlink "$target")
  if [ "$current" = "$source" ]; then
    printf 'salvo already installed: %s -> %s\n' "$target" "$source"
    exit 0
  fi
  if [ "$force" -ne 1 ]; then
    printf 'salvo install refused: %s already links to %s\n' "$target" "$current" >&2
    printf 'remove it yourself or re-run with --force\n' >&2
    exit 1
  fi
elif [ -e "$target" ]; then
  if [ "$force" -ne 1 ]; then
    printf 'salvo install refused: %s already exists\n' "$target" >&2
    printf 'move it aside or re-run with --force\n' >&2
    exit 1
  fi
fi

if [ -L "$target" ] || [ -e "$target" ]; then
  rm -f "$target"
fi
ln -s "$source" "$target"

printf 'salvo installed: %s -> %s\n' "$target" "$source"
