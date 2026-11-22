#!/bin/sh
set -eu

repo_root=$(CDPATH='' cd "$(dirname "$0")/.." && pwd)
installer="$repo_root/install.sh"
source="$repo_root/salvo"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT HUP INT TERM

pass=0
fail=0
ok() { printf '  ok   %s\n' "$1"; pass=$((pass + 1)); }
bad() { printf '  FAIL %s\n' "$1"; fail=$((fail + 1)); }
check() {
  label=$1
  shift
  if "$@"; then ok "$label"; else bad "$label"; fi
}

home="$tmp/home"
mkdir -p "$home"
HOME="$home" sh "$installer" >/dev/null
target="$home/.local/bin/salvo"
completion="$home/.zfunc/_salvo"
comp_source="$repo_root/completions/zsh/_salvo"
check "clean install creates a symlink" test -L "$target"
check "clean install points at this checkout" test "$(readlink "$target")" = "$source"
check "clean install links zsh completion" test -L "$completion"
check "completion points at this checkout" test "$(readlink "$completion")" = "$comp_source"

HOME="$home" sh "$installer" >/dev/null
check "reinstalling the same checkout is idempotent" test "$(readlink "$target")" = "$source"
check "reinstall leaves the completion link" test "$(readlink "$completion")" = "$comp_source"

rm -f "$completion"
ln -s "$tmp/other-completion" "$completion"
if HOME="$home" sh "$installer" >/dev/null 2>&1; then
  bad "a foreign completion symlink is refused"
else
  ok "a foreign completion symlink is refused"
fi
check "a refused completion symlink is untouched" test "$(readlink "$completion")" = "$tmp/other-completion"
check "a refused completion leaves the command link" test "$(readlink "$target")" = "$source"

HOME="$home" sh "$installer" --force >/dev/null
check "--force replaces a foreign completion symlink" test "$(readlink "$completion")" = "$comp_source"

rm -f "$target"
printf 'keep me\n' > "$target"
if HOME="$home" sh "$installer" >/dev/null 2>&1; then
  bad "a regular-file collision is refused"
else
  ok "a regular-file collision is refused"
fi
check "a refused regular file is untouched" test "$(sed -n '1p' "$target")" = "keep me"

HOME="$home" sh "$installer" --force >/dev/null
check "--force explicitly replaces a regular file" test "$(readlink "$target")" = "$source"

rm -f "$target"
ln -s "$tmp/somewhere-else" "$target"
if HOME="$home" sh "$installer" >/dev/null 2>&1; then
  bad "a foreign symlink is refused"
else
  ok "a foreign symlink is refused"
fi
check "a refused foreign symlink is untouched" test "$(readlink "$target")" = "$tmp/somewhere-else"

HOME="$home" sh "$installer" --force >/dev/null
check "--force explicitly replaces a foreign symlink" test "$(readlink "$target")" = "$source"

rm -f "$target"
mkdir "$target"
if HOME="$home" sh "$installer" --force >/dev/null 2>&1; then
  bad "even --force refuses a directory collision"
else
  ok "even --force refuses a directory collision"
fi
check "a refused directory is untouched" test -d "$target"

printf '%s\n' '---'
printf 'passed: %s   failed: %s\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
