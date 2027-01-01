[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Executable,
    [ValidateRange(1, 200)][int]$Samples = 20,
    [ValidateRange(1, 120)][int]$TimeoutSeconds = 20,
    [switch]$ColdAfterBoot,
    [switch]$Offline
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

$repo = Split-Path -Parent $PSScriptRoot
$exe = (Resolve-Path -LiteralPath $Executable).Path
if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) { throw "Executable not found: $Executable" }
if ([System.IO.Path]::GetExtension($exe) -ne '.exe') { throw 'Expected a Windows release executable.' }

# Keep the synthetic WebView profile separate from the user's real Lens data.
$runId = [guid]::NewGuid().ToString('N')
$profile = Join-Path $repo "target\desktop-smoke-$runId"
New-Item -ItemType Directory -Path $profile | Out-Null
$priorProfile = [Environment]::GetEnvironmentVariable('WEBVIEW2_USER_DATA_FOLDER', 'Process')
[Environment]::SetEnvironmentVariable('WEBVIEW2_USER_DATA_FOLDER', $profile, 'Process')

function Find-Control($root, [string]$name, $controlType) {
    $nameCondition = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::NameProperty, $name)
    $typeCondition = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty, $controlType)
    $condition = New-Object System.Windows.Automation.AndCondition($nameCondition, $typeCondition)
    return $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
}

function Wait-ForControl($process, [string]$name, $controlType) {
    $deadline = [Diagnostics.Stopwatch]::StartNew()
    while ($deadline.Elapsed.TotalSeconds -lt $TimeoutSeconds) {
        $process.Refresh()
        if ($process.HasExited) { throw "Lens exited before '$name' appeared (exit $($process.ExitCode))." }
        if ($process.MainWindowHandle -ne [IntPtr]::Zero) {
            try {
                $root = [System.Windows.Automation.AutomationElement]::FromHandle($process.MainWindowHandle)
                $item = Find-Control $root $name $controlType
                if ($null -ne $item -and $item.Current.IsEnabled -and -not $item.Current.IsOffscreen) { return $item }
            } catch [System.Windows.Automation.ElementNotAvailableException] { }
        }
        Start-Sleep -Milliseconds 25
    }
    $process.Refresh()
    if (-not $process.HasExited -and $process.MainWindowHandle -ne [IntPtr]::Zero) {
        $root = [System.Windows.Automation.AutomationElement]::FromHandle($process.MainWindowHandle)
        $nodes = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
        foreach ($node in $nodes) {
            try {
                if ($node.Current.ControlType -eq [System.Windows.Automation.ControlType]::StatusBar) {
                    Write-Host ("Status on timeout: {0}" -f $node.Current.Name)
                }
            } catch [System.Windows.Automation.ElementNotAvailableException] { }
        }
    }
    throw "Timed out waiting for '$name' after $TimeoutSeconds seconds. An unlocked interactive desktop is required."
}

function Run-Launch([string]$label) {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $process = Start-Process -FilePath $exe -WorkingDirectory (Split-Path -Parent $exe) -PassThru
    try {
        $button = Wait-ForControl $process 'Check connection' ([System.Windows.Automation.ControlType]::Button)
        $field = Wait-ForControl $process 'Name' ([System.Windows.Automation.ControlType]::Edit)
        $elapsed = [Math]::Round($timer.Elapsed.TotalMilliseconds, 2)
        # Allow the WebView event loop to settle; this is outside the readiness timing.
        Start-Sleep -Milliseconds 500
        # Invoke through the actual window accessibility tree, with synthetic input.
        $value = $field.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
        $click = $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
        $value.SetValue('Lens')
        $click.Invoke()
        $null = Wait-ForControl $process 'Hello, Lens! The native connection is working.' ([System.Windows.Automation.ControlType]::Text)
        $verified = [Math]::Round($timer.Elapsed.TotalMilliseconds, 2)
        $timer.Stop()
        $value.SetValue('')
        $click.Invoke()
        $null = Wait-ForControl $process 'Enter a name to check the connection.' ([System.Windows.Automation.ControlType]::Text)
        Write-Host ("{0}: controls {1} ms; verified response {2} ms; error verified" -f $label, $elapsed, $verified)
        return [pscustomobject]@{ readiness_ms = $elapsed; verified_response_ms = $verified }
    } finally {
        if ($null -ne $process) {
            $process.Refresh()
            if (-not $process.HasExited) {
                $null = $process.CloseMainWindow()
                if (-not $process.WaitForExit(5000)) { Stop-Process -Id $process.Id }
            }
            $process.Dispose()
        }
    }
}

function Get-Sha256([string]$path) {
    $hash = [System.Security.Cryptography.SHA256]::Create()
    $stream = [System.IO.File]::OpenRead($path)
    try { return [BitConverter]::ToString($hash.ComputeHash($stream)).Replace('-', '') }
    finally { $stream.Dispose(); $hash.Dispose() }
}

function Get-Percentile([double[]]$data, [int]$percentile) {
    $sorted = @($data | Sort-Object)
    return $sorted[[Math]::Ceiling($percentile * $sorted.Count / 100.0) - 1]
}

try {
    $first = Run-Launch $(if ($ColdAfterBoot) { 'Cold-after-boot (operator attested)' } else { 'Warm-up' })
    $runs = @()
    for ($i = 1; $i -le $Samples; $i++) { $runs += Run-Launch "Warm $i/$Samples" }
    $warm = @($runs | ForEach-Object { $_.readiness_ms })
    $verifiedWarm = @($runs | ForEach-Object { $_.verified_response_ms })
    $os = Get-CimInstance Win32_OperatingSystem
    $cpu = Get-CimInstance Win32_Processor | Select-Object -First 1 -ExpandProperty Name
    $display = @(Get-CimInstance Win32_VideoController | ForEach-Object { $_.CurrentRefreshRate } | Where-Object { $_ })
    $webview = $null
    $edgeClients = 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients'
    foreach ($key in @(Get-ChildItem -Path $edgeClients -ErrorAction SilentlyContinue)) {
        $entry = Get-ItemProperty -Path $key.PSPath -ErrorAction SilentlyContinue
        if ($entry -and $entry.PSObject.Properties['name'] -and $entry.name -eq 'Microsoft Edge WebView2 Runtime' -and $entry.PSObject.Properties['pv']) {
            $webview = $entry.pv
            break
        }
    }
    $head = (& git -C $repo rev-parse HEAD 2>$null)
    $dirty = [bool](@(& git -C $repo status --porcelain 2>$null).Count)
    $report = [ordered]@{
        definition = 'Process start to enabled, onscreen Name and Check connection controls in Windows UI Automation; proxy, not verified display paint.'
        cold_after_boot_ms = $(if ($ColdAfterBoot) { $first.readiness_ms } else { $null })
        cold_verified_response_ms = $(if ($ColdAfterBoot) { $first.verified_response_ms } else { $null })
        cold_after_boot_operator_attested = [bool]$ColdAfterBoot
        warmup_ms = $(if ($ColdAfterBoot) { $null } else { $first.readiness_ms })
        warm_samples_ms = $warm
        warm_verified_response_ms = $verifiedWarm
        warm_count = $warm.Count
        warm_p50_ms = Get-Percentile $warm 50
        warm_p95_ms = Get-Percentile $warm 95
        warm_p99_ms = Get-Percentile $warm 99
        warm_max_ms = ($warm | Measure-Object -Maximum).Maximum
        warm_verified_response_p95_ms = Get-Percentile $verifiedWarm 95
        offline_operator_attested = [bool]$Offline
        os = $os.Caption + ' ' + $os.Version
        cpu = $cpu
        power_plan = (& powercfg.exe /getactivescheme 2>$null | Out-String).Trim()
        fixture = 'Fixed synthetic Lens greeting and empty input; no random seed.'
        display_refresh_hz = $display
        webview_version = $webview
        executable_sha256 = (Get-Sha256 $exe)
        git_head = $head
        worktree_dirty = $dirty
        profile = 'Fresh isolated synthetic WebView profile, reused for all launches in this run.'
        sample_scope = 'Release executable; response time includes a 500 ms settling delay and accessibility interaction after readiness; no timing threshold enforced.'
    }
    $outDir = Join-Path $repo 'benchmark-results'
    New-Item -ItemType Directory -Force -Path $outDir | Out-Null
    $outFile = Join-Path $outDir "desktop-smoke-$runId.json"
    $report | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $outFile -Encoding UTF8
    Write-Host ("Warm n={0} p50={1} ms p95={2} ms p99={3} ms max={4} ms" -f $report.warm_count, $report.warm_p50_ms, $report.warm_p95_ms, $report.warm_p99_ms, $report.warm_max_ms)
    Write-Host ("Verified-response p95={0} ms (includes 500 ms delay and test interaction)." -f $report.warm_verified_response_p95_ms)
    Write-Host "Readiness is an accessibility proxy, not a paint measurement. Results: $outFile"
} finally {
    [Environment]::SetEnvironmentVariable('WEBVIEW2_USER_DATA_FOLDER', $priorProfile, 'Process')
}
