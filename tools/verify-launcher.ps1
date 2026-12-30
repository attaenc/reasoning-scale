# Check extraction twice in a disposable folder, without changing the user's profile.
$ErrorActionPreference = 'Stop'
$Dist = Join-Path (Split-Path -Parent $PSScriptRoot) 'dist'
$Exe = Get-ChildItem -LiteralPath $Dist -Filter '*.exe' | Select-Object -First 1
$Page = [IO.Path]::ChangeExtension($Exe.FullName, '.html')
$Target = [IO.Path]::GetFullPath((Join-Path ([IO.Path]::GetTempPath()) ('reasoning-scale-' + [Guid]::NewGuid().ToString('N'))))
$Method = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes($Exe.FullName)).GetType('Launcher').GetMethod('Extract', [Reflection.BindingFlags]'NonPublic, Static')
$Expected = (Get-FileHash -LiteralPath $Page).Hash
try {
    foreach ($Pass in 1,2) {
        $Output = $Method.Invoke($null, @([string]$Target))
        if ((Get-FileHash -LiteralPath $Output).Hash -ne $Expected) { throw 'Embedded HTML mismatch' }
    }
    Write-Output "OK - Launcher extraction and upgrade matched $Expected"
} finally {
    if ([IO.Path]::GetDirectoryName($Target) -eq [IO.Path]::GetTempPath().TrimEnd('\') -and
        [IO.Path]::GetFileName($Target) -match '^reasoning-scale-[0-9a-f]{32}$' -and
        (Test-Path -LiteralPath $Target)) {
        Remove-Item -LiteralPath $Target -Recurse -Force
    }
}
