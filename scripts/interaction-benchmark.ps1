[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Executable,
    [ValidateRange(1, 120)][int]$IdleSeconds = 10,
    [switch]$Advisory
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$repo = Split-Path -Parent $PSScriptRoot
$exe = (Resolve-Path -LiteralPath $Executable).Path
$id = [guid]::NewGuid().ToString('N')
$profile = Join-Path $repo "target\interaction-profile-$id"
New-Item -ItemType Directory -Path $profile | Out-Null
$previousProfile = [Environment]::GetEnvironmentVariable('WEBVIEW2_USER_DATA_FOLDER', 'Process')
[Environment]::SetEnvironmentVariable('WEBVIEW2_USER_DATA_FOLDER', $profile, 'Process')

function Find-Control($root, [string]$name, $type) {
    $a = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, $name)
    $b = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, $type)
    return $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, (New-Object System.Windows.Automation.AndCondition($a, $b)))
}
function Wait-Control($process, [string]$name, $type) {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    while ($timer.Elapsed.TotalSeconds -lt 30) {
        $process.Refresh()
        if ($process.HasExited) { throw 'Benchmark process exited before its controls appeared.' }
        $handle = $process.MainWindowHandle
        if ($null -ne $handle -and $handle -ne [IntPtr]::Zero) {
            try {
                $root = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
                $control = Find-Control $root $name $type
                if ($null -ne $control) { return $control }
            } catch [System.Windows.Automation.ElementNotAvailableException] { }
        }
        Start-Sleep -Milliseconds 50
    }
    throw "Timed out waiting for '$name'; an unlocked interactive Windows desktop is required."
}
function Get-Tree([int]$rootId) {
    $all = @(Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId)
    $ids = [System.Collections.Generic.HashSet[int]]::new()
    $null = $ids.Add($rootId)
    do {
        $count = $ids.Count
        foreach ($p in $all) { if ($ids.Contains([int]$p.ParentProcessId)) { $null = $ids.Add([int]$p.ProcessId) } }
    } while ($count -ne $ids.Count)
    $entries = @{}
    foreach ($processId in $ids) {
        $p = Get-Process -Id $processId -ErrorAction SilentlyContinue
        if ($null -eq $p) { throw 'A benchmark descendant exited while sampling; retry on an idle system.' }
        $entries["$processId"] = @{ cpu = $p.TotalProcessorTime.TotalSeconds; bytes = $p.WorkingSet64; started = $p.StartTime.ToUniversalTime().Ticks }
    }
    return $entries
}
function Measure-Idle([int]$processId) {
    $start = Get-Tree $processId
    $watch = [Diagnostics.Stopwatch]::StartNew()
    Start-Sleep -Seconds $IdleSeconds
    $end = Get-Tree $processId
    $watch.Stop()
    if ($start.Count -ne $end.Count) { throw 'Benchmark process tree changed during idle sampling; retry.' }
    $cpu = 0.0; $bytes = 0L
    foreach ($key in $start.Keys) {
        if (-not $end.ContainsKey($key) -or $end[$key].started -ne $start[$key].started) { throw 'Benchmark process tree changed during idle sampling; retry.' }
        $cpu += $end[$key].cpu - $start[$key].cpu
        $bytes += $end[$key].bytes
    }
    return @{ memory = [Math]::Round($bytes / 1MB, 2); cpu = [Math]::Round(100 * $cpu / $watch.Elapsed.TotalSeconds, 2); count = $end.Count }
}
function Wait-Result($pattern) {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    while ($timer.Elapsed.TotalSeconds -lt 30) {
        $value = $pattern.Current.Value
        if ($value.StartsWith('{')) {
            $data = $value | ConvertFrom-Json
            if ($data.PSObject.Properties['error']) { throw "Workload failed: $($data.error)" }
            return $data
        }
        Start-Sleep -Milliseconds 50
    }
    throw 'Timed out waiting for the interaction result.'
}

$process = $null
try {
    $process = Start-Process -FilePath $exe -WorkingDirectory (Split-Path -Parent $exe) -PassThru
    $button = Wait-Control $process 'Run benchmark' ([System.Windows.Automation.ControlType]::Button)
    $output = Wait-Control $process 'Benchmark result' ([System.Windows.Automation.ControlType]::Edit)
    $invoke = $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
    $valuePattern = $output.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    $os = Get-CimInstance Win32_OperatingSystem
    $cpuName = Get-CimInstance Win32_Processor | Select-Object -First 1 -ExpandProperty Name
    $display = @(Get-CimInstance Win32_VideoController | ForEach-Object { $_.CurrentRefreshRate } | Where-Object { $_ }) -join ','
    $webview = 'unknown'
    foreach ($key in @(Get-ChildItem 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients' -ErrorAction SilentlyContinue)) {
        $entry = Get-ItemProperty $key.PSPath -ErrorAction SilentlyContinue
        if ($entry -and $entry.PSObject.Properties['name'] -and $entry.name -eq 'Microsoft Edge WebView2 Runtime' -and $entry.PSObject.Properties['pv']) { $webview = $entry.pv; break }
    }
    $head = (& git -C $repo rev-parse HEAD).Trim()
    $dirty = [bool](@(& git -C $repo status --porcelain).Count)
    $power = (& powercfg.exe /getactivescheme | Out-String).Trim()
    $hasher = [Security.Cryptography.SHA256]::Create()
    $stream = [IO.File]::OpenRead($exe)
    try { $hash = [BitConverter]::ToString($hasher.ComputeHash($stream)).Replace('-', '') }
    finally { $stream.Dispose(); $hasher.Dispose() }
    $outDir = Join-Path $repo 'benchmark-results'
    New-Item -ItemType Directory -Force -Path $outDir | Out-Null
    for ($i = 1; $i -le 2; $i++) {
        Write-Host "Sampling idle process tree for run $i of 2..."
        $idle = Measure-Idle $process.Id
        $invoke.Invoke()
        # Wait until the value changes to Running before accepting the next result.
        $timer = [Diagnostics.Stopwatch]::StartNew()
        while ($valuePattern.Current.Value -ne 'Running') {
            if ($timer.Elapsed.TotalSeconds -gt 10) { throw 'Benchmark did not start.' }
            Start-Sleep -Milliseconds 25
        }
        $data = Wait-Result $valuePattern
        if ($data.samplesMs.Count -ne 100 -or $data.frameIntervalsMs.Count -ne 100) { throw 'Unexpected number of samples.' }
        $resourceScope = "sum of working sets for $($idle.count) Lens and descendant processes at end of ${IdleSeconds}s idle interval; MiB; shared pages may be counted more than once"
        $cpuScope = "sum of CPU time for $($idle.count) Lens and descendant processes over ${IdleSeconds}s idle; percent of one logical CPU"
        $run = [ordered]@{
            schema = 1; build = 'release'; advisory = [bool]$Advisory; commit = $head; worktreeDirty = $dirty; executableSha256 = $hash
            os = "$($os.Caption) $($os.Version)"; cpu = $cpuName.Trim(); powerMode = $power; webview = $webview; display = "$display Hz"
            fixture = 'lens-synthetic-fixtures-v1'; seed = 42; workload = $data.workload; warmup = '10 synthetic edits per run'; runKind = 'warm'
            measurements = @{ startup = $null; inputToPaint = @{ definition = $data.definition; kind = 'proxy'; metric = $null; samplesMs = @($data.samplesMs) }; network = $null }
            resources = @{ longFrames = @{ value = $data.longFrames; definition = 'count of paired requestAnimationFrame intervals over 16.7 ms during 100 measured edits; scheduling proxy' }; memory = @{ value = $idle.memory; definition = $resourceScope }; idleCpu = @{ value = $idle.cpu; definition = $cpuScope } }
            rawFrameIntervalsMs = @($data.frameIntervalsMs); networkNote = 'No network request in this workload.'
        }
        $path = Join-Path $outDir "interaction-$id-$i.json"
        [IO.File]::WriteAllText($path, ($run | ConvertTo-Json -Depth 8), [Text.UTF8Encoding]::new($false))
        Write-Host "Saved $path"
    }
    Write-Host "Compare with: node scripts/study-report.mjs benchmark-results/interaction-$id-2.json benchmark-results/interaction-$id-1.json"
} finally {
    [Environment]::SetEnvironmentVariable('WEBVIEW2_USER_DATA_FOLDER', $previousProfile, 'Process')
    if ($null -ne $process) {
        $process.Refresh()
        if (-not $process.HasExited) { $null = $process.CloseMainWindow(); if (-not $process.WaitForExit(5000)) { Stop-Process -Id $process.Id } }
        $process.Dispose()
    }
}
