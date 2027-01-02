[CmdletBinding()]
param([Parameter(Mandatory = $true)][ValidateSet('sv', 'nb')][string]$Layout)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$raw = Get-Clipboard -Raw
if ([string]::IsNullOrWhiteSpace($raw)) { throw 'Clipboard is empty. Copy the complete editor benchmark result first.' }
try { $record = $raw | ConvertFrom-Json }
catch { throw 'Clipboard is not a JSON interaction recording.' }
if (-not $record.PSObject.Properties['entries'] -or -not $record.PSObject.Properties['candidate'] -or -not $record.PSObject.Properties['definition']) {
    throw 'Clipboard is not a manual interaction recording. Copy the complete editor benchmark result first.'
}
$repo = Split-Path -Parent $PSScriptRoot
$outDir = Join-Path $repo 'benchmark-results'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$path = Join-Path $outDir ("manual-$Layout-" + [guid]::NewGuid().ToString('N') + '.json')
$stream = [IO.File]::Open($path, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
try {
    $bytes = [Text.UTF8Encoding]::new($false).GetBytes($raw)
    $stream.Write($bytes, 0, $bytes.Length)
} finally { $stream.Dispose() }
Write-Host "Saved $path"
Write-Host "Recorded $(@($record.entries).Count) events. Layout is recorded in the filename."
