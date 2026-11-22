#!/bin/sh
set -eu

force=0
case "${1:-}" in
  "") ;;
  --force) force=1 ;;
  *) printf 'usage: %s [--force]\n' "$0" >&2; exit 2 ;;
esac

repo_root=$(CDPATH='' cd "$(dirname "$0")" && pwd)

# Link dest -> source. Refuse to replace a foreign file unless --force.
# A directory is always refused, including with --force.
install_link() {
  label=$1
  dest=$2
  src=$3

  mkdir -p "$(dirname "$dest")"
  if [ -d "$dest" ] && [ ! -L "$dest" ]; then
    printf '%s install refused: %s is a directory\n' "$label" "$dest" >&2
    exit 1
  fi

  if [ -L "$dest" ]; then
    current=$(readlink "$dest")
    if [ "$current" = "$src" ]; then
      printf '%s already installed: %s -> %s\n' "$label" "$dest" "$src"
      return 0
    fi
    if [ "$force" -ne 1 ]; then
      printf '%s install refused: %s already links to %s\n' "$label" "$dest" "$current" >&2
      printf 'remove it yourself or re-run with --force\n' >&2
      exit 1
    fi
  elif [ -e "$dest" ]; then
    if [ "$force" -ne 1 ]; then
      printf '%s install refused: %s already exists\n' "$label" "$dest" >&2
      printf 'move it aside or re-run with --force\n' >&2
      exit 1
    fi
  fi

  if [ -L "$dest" ] || [ -e "$dest" ]; then
    rm -f "$dest"
  fi
  ln -s "$src" "$dest"
  printf '%s installed: %s -> %s\n' "$label" "$dest" "$src"
}

chmod +x "$repo_root/salvo"
install_link salvo "$HOME/.local/bin/salvo" "$repo_root/salvo"
install_link "salvo completion" "$HOME/.zfunc/_salvo" "$repo_root/completions/zsh/_salvo"
