#!/usr/bin/env bash
# Run in WSL after building the standalone HTML. An .ico file is optional.
set -euo pipefail
if (( $# > 1 )); then
    echo "用法  bash tools/build-launcher.sh [图标.ico]" >&2
    exit 2
fi

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
html="$root/dist/推理刻度.html"
out="$root/dist/推理刻度.exe"
compiler=/mnt/c/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe
if [[ ! -f "$compiler" ]]; then
    compiler=/mnt/c/Windows/Microsoft.NET/Framework/v4.0.30319/csc.exe
fi
if [[ ! -f "$compiler" ]]; then
    echo '未找到 Windows 自带的 .NET Framework C# 编译器。' >&2
    exit 1
fi
if [[ ! -s "$html" ]]; then
    echo '请先生成 dist/推理刻度.html。' >&2
    exit 1
fi

icon=()
if (( $# == 1 )); then
    if [[ ! -s "$1" ]]; then
        echo '找不到指定的图标文件。' >&2
        exit 1
    fi
    icon=("/win32icon:$(wslpath -aw "$1")")
fi
"$compiler" /nologo /utf8output /codepage:65001 /target:winexe /platform:anycpu \
    /optimize+ /reference:System.Windows.Forms.dll "/resource:$(wslpath -aw "$html"),app.html" \
    "/out:$(wslpath -aw "$out")" "${icon[@]}" "$(wslpath -aw "$root/tools/Launcher.cs")"
printf '已生成 %s\n' "$out"
