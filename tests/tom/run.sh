set -eu
work="$1"
run() { dotnet run --project tests/tom -c Release --no-build -- "$@"; }
dotnet build tests/tom -c Release
for form in split plain; do
  run make "$work/$form.bim" "$form"
  node tests/tom/edit.mjs "$work/$form.bim" "$work/$form-edited.bim" "$form"
  run check "$work/$form.bim" "$work/$form-edited.bim"
done
if run check "$work/split.bim" "$work/split.bim"; then
  echo "FAIL the check accepted a file with no edits"
  exit 1
fi
echo "PASS the check rejects a file with no edits"
