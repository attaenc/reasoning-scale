#!/usr/bin/env bash
# Build a Windows x64 popup. The SDK is needed only at build time.
set -euo pipefail
if (( $# > 2 )); then
    echo '用法  bash tools/build-codex.sh [输入.cjs] [输出.exe]' >&2
    exit 2
fi

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
script=${1:-"$root/dist/auto.cjs"}
output=${2:-"$root/dist/推理刻度-Codex自动版.exe"}
compiler=/mnt/c/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe
if [[ ! -f "$compiler" ]]; then
    compiler=/mnt/c/Windows/Microsoft.NET/Framework/v4.0.30319/csc.exe
fi
if [[ ! -f "$compiler" || ! -s "$root/tools/logo.ico" ]]; then
    echo '未找到 Windows .NET Framework C# 编译器或程序图标。' >&2
    exit 1
fi
if [[ ! -s "$script" ]]; then
    echo '请先生成自动版脚本 dist/auto.cjs，或指定已打包的脚本。' >&2
    exit 1
fi
mkdir -p -- "$(dirname -- "$output")"
sdk=1.0.4402.50
archive="microsoft.web.webview2.$sdk.nupkg"
cache="${XDG_CACHE_HOME:-$HOME/.cache}/reasoning-scale"
package="${WEBVIEW2_NUPKG:-$cache/$archive}"
expected=ce932a5fc2e49a050839434eec3d31f8ff0b7cb8e2ffcc79cb541b256f4b1f2b
stage=$(mktemp -d "$(dirname -- "$output")/.webview-build-XXXXXXXX")
trap 'rm -f -- "$stage"/*.gz "$stage"/*.dll "$stage"/*.nupkg; rmdir -- "$stage"' EXIT
if [[ ! -f "$package" && -z "${WEBVIEW2_NUPKG:-}" ]]; then
    mkdir -p -- "$cache"
    curl -fsSL --proto '=https' --proto-redir '=https' --retry 2 --max-time 120 \
        "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$sdk/$archive" -o "$stage/$archive"
    printf '%s  %s\n' "$expected" "$stage/$archive" | sha256sum --check --status
    cp -- "$stage/$archive" "$package"
fi
if ! printf '%s  %s\n' "$expected" "$package" | sha256sum --check --status; then
    echo 'WebView2 SDK 缺失或内容校验失败，请检查 WEBVIEW2_NUPKG。' >&2
    exit 1
fi
python3 - "$package" "$stage" <<'PY'
from pathlib import Path
from zipfile import ZipFile
import gzip, sys
stage = Path(sys.argv[2])
with ZipFile(sys.argv[1]) as archive:
    for member in ('lib/net462/Microsoft.Web.WebView2.Core.dll',
                   'lib/net462/Microsoft.Web.WebView2.WinForms.dll',
                   'runtimes/win-x64/native/WebView2Loader.dll',
                   'LICENSE.txt', 'NOTICE.txt'):
        name = Path(member).name
        data = archive.read(member)
        if member.startswith('lib/'):
            (stage / name).write_bytes(data)
        (stage / (name + '.gz')).write_bytes(gzip.compress(data, mtime=0))
PY
resources=()
for item in "$stage"/*.gz; do
    resources+=("/resource:$(wslpath -aw "$item"),${item##*/}")
done
"$compiler" /nologo /utf8output /codepage:65001 /target:winexe /platform:x64 \
    /optimize+ /reference:System.Windows.Forms.dll /reference:System.Drawing.dll \
    "/reference:$(wslpath -aw "$stage/Microsoft.Web.WebView2.Core.dll")" \
    "/reference:$(wslpath -aw "$stage/Microsoft.Web.WebView2.WinForms.dll")" \
    "${resources[@]}" \
    "/resource:$(wslpath -aw "$script"),auto.cjs" \
    "/win32icon:$(wslpath -aw "$root/tools/logo.ico")" \
    "/out:$(wslpath -aw "$output")" "$(wslpath -aw "$root/tools/CodexLauncher.cs")" \
    "$(wslpath -aw "$root/tools/CodexPopup.cs")"
printf '已生成 %s\n' "$output"
