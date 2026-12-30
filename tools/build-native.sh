#!/usr/bin/env bash
set -euo pipefail
root=$(cd -- "$(dirname -- "$0")/.." && pwd -P)
cd "$root"
framework=/mnt/c/Windows/Microsoft.NET/Framework64/v4.0.30319
refs=()
for dll in UIAutomationClient UIAutomationTypes WindowsBase; do
  refs+=("/reference:$(wslpath -aw "$framework/WPF/$dll.dll")")
done
base=( /nologo /utf8output /codepage:65001 /platform:x64 /optimize+ /langversion:5 /define:NATIVE
   /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll
   "${refs[@]}" "/resource:$(wslpath -aw dist/native.cjs),native.cjs" "/win32icon:$(wslpath -aw tools/logo.ico)"
   "$(wslpath -aw tools/CodexLauncher.cs)" "$(wslpath -aw tools/NativeControls.cs)"
   "$(wslpath -aw tools/NativeAssistant.cs)" "$(wslpath -aw tools/NativePill.cs)" )
if [[ "${1:-}" == --test ]]; then
  out=$(mktemp -d ./dist/.native-check-XXXXXXXX)
  trap 'rm -f -- "$out/test.exe"; rmdir -- "$out"' EXIT
  "$framework/csc.exe" /target:exe /main:NativeTests "/out:$(wslpath -aw "$out/test.exe")" "${base[@]}" "$(wslpath -aw tests/NativeTests.cs)"
  "$out/test.exe" "${@:2}"
else
  dest=dist/推理刻度-原生助手.exe
  "$framework/csc.exe" /target:winexe "/out:$(wslpath -aw "$dest")" "${base[@]}"
  "$dest" --check
  echo "原生助手自检通过 $dest"
fi
