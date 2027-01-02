[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Executable,
    [ValidateRange(1, 120)][int]$IdleSeconds = 10,
    [ValidateRange(1, 2)][int]$Runs = 2,
    [ValidateSet('proxy', 'dom', 'react')][string]$Candidate = 'proxy',
    [ValidateSet('ordinary', 'large')][string]$Size = 'ordinary',
    [switch]$Keyboard,
    [switch]$Hybrid,
    [switch]$SaveDuringRun,
    [switch]$Advisory
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
if ($Keyboard) { Add-Type -AssemblyName System.Windows.Forms }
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
    if (($Keyboard -or $Hybrid) -and ($Candidate -eq 'proxy' -or $SaveDuringRun)) { throw 'Keyboard and hybrid modes require a rich editor candidate without SaveDuringRun.' }
    if ($Keyboard -and $Hybrid) { throw 'Choose either Keyboard or Hybrid mode.' }
    $process = Start-Process -FilePath $exe -WorkingDirectory (Split-Path -Parent $exe) -PassThru
    if ($Candidate -eq 'proxy') {
        $button = Wait-Control $process 'Run benchmark' ([System.Windows.Automation.ControlType]::Button)
        $output = Wait-Control $process 'Benchmark result' ([System.Windows.Automation.ControlType]::Edit)
    } else {
        $candidateName = if ($Candidate -eq 'dom') { 'Lightweight DOM' } else { 'React' }
        $sizeName = if ($Size -eq 'ordinary') { '5,000 words, 100 equations' } else { '50,000 words, 500 equations' }
        $candidateControl = Wait-Control $process $candidateName ([System.Windows.Automation.ControlType]::RadioButton)
        $sizeControl = Wait-Control $process $sizeName ([System.Windows.Automation.ControlType]::RadioButton)
        $candidateControl.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern).Select()
        $sizeControl.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern).Select()
        $load = Wait-Control $process 'Load rich note' ([System.Windows.Automation.ControlType]::Button)
        $load.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
        $button = Wait-Control $process 'Run editor benchmark' ([System.Windows.Automation.ControlType]::Button)
        $output = Wait-Control $process 'Editor benchmark result' ([System.Windows.Automation.ControlType]::Edit)
        $loadTimer = [Diagnostics.Stopwatch]::StartNew()
        while (-not $button.Current.IsEnabled) {
            if ($loadTimer.Elapsed.TotalSeconds -gt 120) { throw 'Timed out loading the rich note.' }
            Start-Sleep -Milliseconds 100
        }
        if ($SaveDuringRun) {
            $saveToggle = Wait-Control $process 'Save a synthetic snapshot during the benchmark' ([System.Windows.Automation.ControlType]::CheckBox)
            $saveToggle.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern).Toggle()
        }
        if ($Keyboard) {
            $button = Wait-Control $process 'Start keyboard benchmark' ([System.Windows.Automation.ControlType]::Button)
            $output = Wait-Control $process 'Keyboard benchmark result' ([System.Windows.Automation.ControlType]::Edit)
            $keyboardNote = Wait-Control $process 'Benchmark rich note' ([System.Windows.Automation.ControlType]::Edit)
        }
        if ($Hybrid) {
            $button = Wait-Control $process 'Run math input benchmark' ([System.Windows.Automation.ControlType]::Button)
            $output = Wait-Control $process 'Math input benchmark result' ([System.Windows.Automation.ControlType]::Edit)
        }
    }
    if ($Candidate -eq 'proxy' -and $SaveDuringRun) { throw 'SaveDuringRun is available only for editor candidates.' }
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
    for ($i = 1; $i -le $Runs; $i++) {
        Write-Host "Sampling idle process tree for run $i of $Runs..."
        $idle = Measure-Idle $process.Id
        $invoke.Invoke()
        # Wait until the value changes to Running before accepting the next result.
        $timer = [Diagnostics.Stopwatch]::StartNew()
        $runningLabel = if ($Keyboard) { 'Typing' } else { 'Running' }
        while ($valuePattern.Current.Value -ne $runningLabel) {
            if ($timer.Elapsed.TotalSeconds -gt 10) { throw 'Benchmark did not start.' }
            Start-Sleep -Milliseconds 25
        }
        if ($Keyboard) {
            # A previous run can recreate the editor's accessibility element.
            # Refresh it after the benchmark starts instead of retaining a stale reference.
            $keyboardNote = Wait-Control $process 'Benchmark rich note' ([System.Windows.Automation.ControlType]::Edit)
            $keyboardNote.SetFocus()
            $focusTimer = [Diagnostics.Stopwatch]::StartNew()
            while ($true) {
                $focused = [System.Windows.Automation.AutomationElement]::FocusedElement
                if ($null -ne $focused -and [System.Windows.Automation.Automation]::Compare($focused, $keyboardNote)) { break }
                if ($focusTimer.Elapsed.TotalSeconds -ge 3) { throw 'The benchmark editor did not receive focus; no keys were sent.' }
                Start-Sleep -Milliseconds 25
            }
            for ($key = 0; $key -lt 110; $key++) {
                $focused = [System.Windows.Automation.AutomationElement]::FocusedElement
                if ($null -eq $focused -or -not [System.Windows.Automation.Automation]::Compare($focused, $keyboardNote)) {
                    # Check whether the focused control is a replacement for the same editor.
                    # Never send input to a different focused window or control.
                    $currentNote = Wait-Control $process 'Benchmark rich note' ([System.Windows.Automation.ControlType]::Edit)
                    $focused = [System.Windows.Automation.AutomationElement]::FocusedElement
                    if ($null -eq $focused -or -not [System.Windows.Automation.Automation]::Compare($focused, $currentNote)) {
                        throw "The benchmark editor lost focus at key $($key + 1); no result was saved."
                    }
                    $keyboardNote = $currentNote
                }
                [System.Windows.Forms.SendKeys]::SendWait('a')
                Start-Sleep -Milliseconds 35
            }
        }
        $data = Wait-Result $valuePattern
        if ($Hybrid) {
            if ($data.rendered.samplesMs.Count -ne 100 -or $data.visual.samplesMs.Count -ne 100) { throw 'Unexpected math sample count.' }
            foreach ($part in @($data.rendered, $data.visual)) {
                if ($part.menus -ne 100 -or $part.accepted -ne 100 -or $part.caretMatches -ne 100 -or $part.undos -ne 100) { throw 'Math interaction verification failed.' }
            }
            $hybridRun = [ordered]@{
                schema = 1; kind = 'synthetic-hybrid-math'; build = 'release'; advisory = [bool]$Advisory; commit = $head; worktreeDirty = $dirty; executableSha256 = $hash
                os = "$($os.Caption) $($os.Version)"; cpu = $cpuName.Trim(); powerMode = $power; webview = $webview; display = "$display Hz"
                seed = 42; candidate = $Candidate; workload = $Size; runKind = 'warm'; data = $data
                idle = @{ memoryMiB = $idle.memory; cpuPercentOneCore = $idle.cpu; seconds = $IdleSeconds; processCount = $idle.count }
            }
            $path = Join-Path $outDir "hybrid-$id-$i.json"
            [IO.File]::WriteAllText($path, ($hybridRun | ConvertTo-Json -Depth 10), [Text.UTF8Encoding]::new($false))
            Write-Host "Saved $path"
            continue
        }
        if ($data.samplesMs.Count -ne 100 -or (-not $Keyboard -and $data.frameIntervalsMs.Count -ne 100)) { throw 'Unexpected number of samples.' }
        if ($Keyboard -and (-not $data.textMatches -or $data.inputCount -ne 110)) { throw 'Keyboard input did not produce the expected note.' }
        if ($SaveDuringRun -and $data.snapshot.PSObject.Properties['error']) { throw "Snapshot failed: $($data.snapshot.error)" }
        $resourceScope = "sum of working sets for $($idle.count) Lens and descendant processes at end of ${IdleSeconds}s idle interval; MiB; shared pages may be counted more than once"
        $cpuScope = "sum of CPU time for $($idle.count) Lens and descendant processes over ${IdleSeconds}s idle; percent of one logical CPU"
        $run = [ordered]@{
            schema = 1; build = 'release'; advisory = [bool]$Advisory; commit = $head; worktreeDirty = $dirty; executableSha256 = $hash
            os = "$($os.Caption) $($os.Version)"; cpu = $cpuName.Trim(); powerMode = $power; webview = $webview; display = "$display Hz"
            fixture = $(if ($Candidate -eq 'proxy') { 'lens-synthetic-fixtures-v1' } else { 'lens-rich-editor-v1' }); seed = 42; workload = $(if ($Candidate -eq 'proxy') { $data.workload } elseif ($Keyboard) { "rich editor $Size keyboard" } elseif ($SaveDuringRun) { "rich editor $Size with save" } else { "rich editor $Size" }); warmup = $(if ($Keyboard) { '10 Windows-generated keypresses per run' } else { '10 synthetic edits per run' }); runKind = 'warm'
            measurements = @{ startup = $null; inputToPaint = @{ definition = $data.definition; kind = 'proxy'; metric = $null; samplesMs = @($data.samplesMs) }; network = $null }
            resources = @{ longFrames = $(if ($Keyboard) { $null } else { @{ value = $data.longFrames; definition = 'count of paired requestAnimationFrame intervals over 16.7 ms during 100 measured edits; scheduling proxy' } }); memory = @{ value = $idle.memory; definition = $resourceScope }; idleCpu = @{ value = $idle.cpu; definition = $cpuScope } }
            networkNote = 'No network request in this workload.'
        }
        if ($Keyboard) {
            $run['candidate'] = $Candidate
            $run['keyboardValidation'] = @{ inputCount = $data.inputCount; textMatches = $data.textMatches; source = 'Windows SendKeys; not physical keyboard' }
            $run['eventTiming'] = $data.eventTiming
        } elseif ($Candidate -ne 'proxy') {
            $run['candidate'] = $Candidate
            $run['savingSamplesMs'] = @($data.savingSamplesMs)
            $run['snapshot'] = $data.snapshot
            $run['saveDuringRun'] = [bool]$SaveDuringRun
        }
        if (-not $Keyboard) { $run['rawFrameIntervalsMs'] = @($data.frameIntervalsMs) }
        $path = Join-Path $outDir "interaction-$id-$i.json"
        [IO.File]::WriteAllText($path, ($run | ConvertTo-Json -Depth 8), [Text.UTF8Encoding]::new($false))
        Write-Host "Saved $path"
    }
    if (-not $Hybrid -and $Runs -eq 2) { Write-Host "Compare with: node scripts/study-report.mjs benchmark-results/interaction-$id-2.json benchmark-results/interaction-$id-1.json" }
} finally {
    [Environment]::SetEnvironmentVariable('WEBVIEW2_USER_DATA_FOLDER', $previousProfile, 'Process')
    if ($null -ne $process) {
        $process.Refresh()
        if (-not $process.HasExited) { $null = $process.CloseMainWindow(); if (-not $process.WaitForExit(5000)) { Stop-Process -Id $process.Id } }
        $process.Dispose()
    }
}
