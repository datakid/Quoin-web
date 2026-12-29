set -eu
work="$1"
run() { dotnet run --project tests/tom -c Release --no-build -- "$@"; }
dotnet build tests/tom -c Release
run make "$work/model.bim"
node tests/tom/edit.mjs "$work/model.bim" "$work/edited.bim"
run check "$work/model.bim" "$work/edited.bim"
if run check "$work/model.bim" "$work/model.bim"; then
  echo "FAIL the check accepted a file with no edits"
  exit 1
fi
echo "PASS the check rejects a file with no edits"
