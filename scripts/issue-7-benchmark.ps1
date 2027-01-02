[CmdletBinding()]
param([ValidateRange(1, 120)][int]$IdleSeconds = 2)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$repo = Split-Path -Parent $PSScriptRoot
$previousTarget = [Environment]::GetEnvironmentVariable('CARGO_TARGET_DIR', 'Process')
$target = Join-Path $repo 'target/interaction-cargo'
$exe = Join-Path $target 'release/lens-desktop.exe'
$runner = Join-Path $PSScriptRoot 'interaction-benchmark.ps1'
Push-Location $repo
try {
    $runningPrototype = @(Get-Process -Name 'lens-desktop' -ErrorAction SilentlyContinue | Where-Object {
        try { $_.Path -eq $exe } catch { $false }
    })
    if ($runningPrototype.Count -gt 0) { throw 'Close the Lens measurement prototype window before running this benchmark; Windows cannot replace its executable while it is open.' }
    [Environment]::SetEnvironmentVariable('CARGO_TARGET_DIR', $target, 'Process')
    & npm.cmd run tauri -- build --no-bundle --config src-tauri/tauri.benchmark.conf.json -- --locked
    if ($LASTEXITCODE -ne 0) { throw 'Benchmark release build failed.' }
    [Environment]::SetEnvironmentVariable('CARGO_TARGET_DIR', $previousTarget, 'Process')
    foreach ($candidate in @('dom', 'react')) {
        foreach ($size in @('ordinary', 'large')) {
            foreach ($repetition in 1..2) {
                Write-Host "Running keyboard benchmark: $candidate $size, run $repetition of 2"
                & (Join-Path $PSHOME 'powershell.exe') -NoProfile -File $runner -Executable $exe -Candidate $candidate -Size $size -Keyboard -Runs 1 -IdleSeconds $IdleSeconds -Advisory
                if ($LASTEXITCODE -ne 0) { throw "Keyboard benchmark failed: $candidate $size, run $repetition" }
            }
        }
    }
    Write-Host 'Running math-input benchmark'
    & (Join-Path $PSHOME 'powershell.exe') -NoProfile -File $runner -Executable $exe -Candidate dom -Size ordinary -Hybrid -IdleSeconds $IdleSeconds -Advisory
    if ($LASTEXITCODE -ne 0) { throw 'Math-input benchmark failed.' }
    Write-Host 'Finished. Results are saved in benchmark-results. Tell the assistant that the run finished.'
} finally {
    [Environment]::SetEnvironmentVariable('CARGO_TARGET_DIR', $previousTarget, 'Process')
    Pop-Location
}
