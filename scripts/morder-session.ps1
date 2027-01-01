[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet("Start", "Stop")]
  [string]$Action,

  [Parameter(Mandatory = $true)]
  [string]$ProjectRoot
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

# START_MORDER.cmd takes no arguments. Automated checks set these two to 1 instead.
$localOnly = $env:MORDER_LOCAL_ONLY -eq "1"
$skipBrowser = $env:MORDER_SKIP_BROWSER -eq "1"

$resolvedProjectRoot = (Resolve-Path -LiteralPath $ProjectRoot).Path
$runtimeDirectory = Join-Path $resolvedProjectRoot ".morder-runtime"
$sessionFile = Join-Path $runtimeDirectory "session.json"
$lockFile = Join-Path $runtimeDirectory "session.lock"
$runtimeLog = Join-Path $runtimeDirectory "runtime.log"
$runtimeScript = Join-Path $resolvedProjectRoot "scripts\morder-runtime.mjs"
$loopback = "127.0.0.1"
$hostUrl = "http://127.0.0.1:5183/"
$morderPorts = @(3101, 5183, 5184)

# Two double-clicks at once would otherwise build and start on top of each other.
function Enter-SessionLock {
  New-Item -ItemType Directory -Path $runtimeDirectory -Force | Out-Null
  $deadline = [DateTime]::UtcNow.AddSeconds(90)
  $told = $false
  while ($true) {
    try {
      return [System.IO.File]::Open($lockFile, "OpenOrCreate", "ReadWrite", "None")
    }
    catch [System.IO.IOException] {
      if ([DateTime]::UtcNow -gt $deadline) {
        throw "Another Morder start or stop is still in progress. Finish it in its own window, then try again."
      }
      if (-not $told) {
        Write-Host "Another Morder start or stop is in progress. Waiting for it..."
        $told = $true
      }
      Start-Sleep -Milliseconds 500
    }
  }
}

function Remove-SessionFile {
  if (Test-Path -LiteralPath $sessionFile) {
    Remove-Item -LiteralPath $sessionFile -Force
  }
}

# Nothing when there is no record. A record that cannot be trusted may still belong to
# a running game, so it is kept and never read as "not running".
function Read-Session {
  if (-not (Test-Path -LiteralPath $sessionFile)) {
    return $null
  }

  $session = $null
  $valid = $false
  try {
    $session = Get-Content -LiteralPath $sessionFile -Raw | ConvertFrom-Json
    $valid = $session -is [System.Management.Automation.PSCustomObject] -and
      $session.version -is [int] -and $session.version -eq 2 -and
      $session.pid -is [int] -and $session.pid -gt 0 -and
      $session.startTimeUtcTicks -is [long] -and $session.startTimeUtcTicks -gt 0 -and
      $session.projectRoot -is [string] -and $session.projectRoot -ne "" -and
      $session.phoneAddress -is [string] -and $session.phoneAddress -match '^\d+(\.\d+){3}$'
  }
  catch {
    $valid = $false
  }
  if (-not $valid) {
    throw "The record of the running game is damaged or from another version: $sessionFile. Morder may still be running. Nothing was started or stopped, and the record was kept. When you have made sure that Morder is not running, delete that file and try again."
  }
  return $session
}

# The command that Start-Morder gives Node, for this folder only.
function Test-RuntimeCommand {
  param([AllowNull()][string]$CommandLine, [string]$AddressPattern = '\d+(\.\d+){3}')

  return $CommandLine -match ([regex]::Escape("`"$runtimeScript`" serve ") + $AddressPattern + '\s*$')
}

# A missing or outdated record does not prove that the game has stopped. Nothing found
# here is ended: without a record that fits, it cannot be told for certain what it is.
function Assert-NoUnrecordedRuntime {
  $listenerIds = @(Get-NetTCPConnection -State Listen |
    Where-Object { $morderPorts -contains $_.LocalPort } | ForEach-Object { $_.OwningProcess })
  foreach ($entry in @(Get-CimInstance -ClassName Win32_Process -Filter "Name = 'node.exe'")) {
    if (Test-RuntimeCommand -CommandLine $entry.CommandLine) {
      throw "Morder is still running from this folder as node.exe number $($entry.ProcessId), but no record fits it. Nothing was started or stopped, and any record was kept. End that one process in Task Manager under Details, then try again."
    }
    if ([string]$entry.CommandLine -eq "" -and $listenerIds -contains $entry.ProcessId) {
      throw "node.exe number $($entry.ProcessId) uses a Morder port, but this account may not see what it runs. It may be Morder started as administrator. Nothing was started or stopped, and any record was kept."
    }
  }
}

# Nothing when the recorded process is gone. Otherwise the process itself, held open so
# Windows cannot give its number to another program before it is stopped.
function Get-TrackedProcess {
  param([Parameter(Mandatory = $true)]$Session)

  $process = Get-Process -Id $Session.pid -ErrorAction SilentlyContinue
  if ($null -eq $process) { return $null }

  try {
    $process.Handle | Out-Null
    $startTicks = $process.StartTime.ToUniversalTime().Ticks
  }
  catch {
    # Ended just now, or a program this account may not open. Windows still tells when that one started.
    $entry = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId = $($Session.pid)"
    if ($null -eq $entry -or [Math]::Abs($entry.CreationDate.ToUniversalTime().Ticks - $Session.startTimeUtcTicks) -gt [TimeSpan]::TicksPerSecond) {
      return $null
    }
    throw "The recorded process $($Session.pid) could not be checked. It may have been started as administrator. Nothing was started or stopped."
  }
  if ($startTicks -ne $Session.startTimeUtcTicks) { return $null }

  if ($Session.projectRoot -ine $resolvedProjectRoot) {
    throw "Morder runtime state belongs to a different project path. Nothing was started or stopped."
  }
  $entry = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId = $($Session.pid)"
  if ($null -eq $entry -or -not (Test-RuntimeCommand -CommandLine $entry.CommandLine -AddressPattern ([regex]::Escape($Session.phoneAddress)))) {
    throw "The recorded process $($Session.pid) is not this folder's Morder. Nothing was started or stopped."
  }
  return $process
}

function Get-ListeningMorderPorts {
  $activePorts = [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port
  return @($morderPorts | Where-Object { $activePorts -contains $_ })
}

# True only when the runtime holds exactly the intended addresses and nobody else
# listens on the same ports.
function Test-MorderListeners {
  param(
    [Parameter(Mandatory = $true)][int]$ProcessId,
    [Parameter(Mandatory = $true)][string]$PhoneAddress
  )

  $expected = @("${loopback}:3101", "${loopback}:5183", "${PhoneAddress}:3101", "${PhoneAddress}:5184") |
    ForEach-Object { "$_ $ProcessId" } | Sort-Object -Unique
  $actual = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
    Where-Object { $morderPorts -contains $_.LocalPort -or $_.OwningProcess -eq $ProcessId } |
    ForEach-Object { "$($_.LocalAddress):$($_.LocalPort) $($_.OwningProcess)" } | Sort-Object -Unique
  return (@($expected) -join ",") -eq (@($actual) -join ",")
}

function Get-PrivateAddresses {
  return @(Get-NetIPAddress -AddressFamily IPv4 -AddressState Preferred -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -match '^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)' } |
    Sort-Object InterfaceAlias, IPAddress)
}

function Select-PhoneAddress {
  if ($localOnly) { return $loopback }

  $candidates = @(Get-PrivateAddresses)
  if ($candidates.Count -eq 0) {
    Write-Host "No private network address was found. Morder starts on this computer only."
    return $loopback
  }

  Write-Host "Who should be able to join?"
  Write-Host "  [Enter] This computer only (default)"
  for ($index = 0; $index -lt $candidates.Count; $index += 1) {
    Write-Host "  [$($index + 1)]     Phones on $($candidates[$index].InterfaceAlias), address $($candidates[$index].IPAddress)"
  }
  Write-Host "Choose a number only for a home network you trust. Do not choose a VPN or a public network."
  while ($true) {
    $answer = ([string](Read-Host "Your choice")).Trim()
    if ($answer -eq "") { return $loopback }
    if ($answer -match '^[1-9]\d?$' -and [int]$answer -le $candidates.Count) {
      return $candidates[[int]$answer - 1].IPAddress
    }
    Write-Host "Press Enter, or type a number from 1 to $($candidates.Count)."
  }
}

function Assert-PortsFree {
  $occupiedPorts = @(Get-ListeningMorderPorts)
  if ($occupiedPorts.Count -gt 0) {
    throw "Cannot start Morder because required port(s) $($occupiedPorts -join ', ') are already in use by another program. No process was stopped."
  }
}

function Build-Morder {
  # A space reaches Vite and is trimmed to nothing by the apps. An empty value would
  # remove the variable and let a local .env file decide. Each page then finds the
  # game server under the name it was opened with.
  $env:VITE_SERVER_URL = " "
  $env:VITE_PLAYER_PORT = "5184"
  $env:NODE_ENV = "production"

  Write-Host "Building the game..."
  Push-Location -LiteralPath $resolvedProjectRoot
  try {
    & npm.cmd run build | Out-Host
    if ($LASTEXITCODE -ne 0) {
      throw "The build failed with code $LASTEXITCODE. Nothing was started."
    }
  }
  finally {
    Pop-Location
  }
}

function Show-Ready {
  param([Parameter(Mandatory = $true)][string]$PhoneAddress)

  Write-Host "Morder is ready at $hostUrl"
  if ($PhoneAddress -eq $loopback) {
    Write-Host "Only this computer can join."
  }
  else {
    Write-Host "Phones on the same network can join through $PhoneAddress. The shared screen stays on this computer."
  }
  if (-not $skipBrowser) {
    try {
      Start-Process $hostUrl
    }
    catch {
      Write-Host "The browser could not be opened, but Morder is running. Open $hostUrl yourself. Use STOP_MORDER.cmd when you are finished."
      # A double-clicked window would close before anybody could read this. Stop must not wait for it.
      $lock.Dispose()
      try { Read-Host "Press Enter to close this window" | Out-Null } catch { }
    }
  }
}

function Start-Morder {
  $existingSession = Read-Session
  if ($null -ne $existingSession) {
    $existingProcess = Get-TrackedProcess -Session $existingSession
    if ($null -ne $existingProcess) {
      $phoneAddress = $existingSession.phoneAddress
      if ($localOnly -and $phoneAddress -ne $loopback) {
        throw "Morder is already running for phones on $phoneAddress. Run STOP_MORDER.cmd before a start on this computer only."
      }
      if ($phoneAddress -ne $loopback -and @(Get-PrivateAddresses | ForEach-Object { $_.IPAddress }) -notcontains $phoneAddress) {
        throw "Morder is running for $phoneAddress, but this computer no longer has that address. Run STOP_MORDER.cmd, then start again."
      }
      if (-not (Test-MorderListeners -ProcessId $existingProcess.Id -PhoneAddress $phoneAddress)) {
        throw "Morder is running, but not on exactly the expected addresses. Run STOP_MORDER.cmd, then start again."
      }
      Write-Host "Morder is already running (PID $($existingProcess.Id))."
      Show-Ready -PhoneAddress $phoneAddress
      return
    }

    Assert-NoUnrecordedRuntime
    Write-Host "Removing stale Morder runtime state."
    Remove-SessionFile
  }
  else {
    Assert-NoUnrecordedRuntime
  }

  Assert-PortsFree
  $phoneAddress = Select-PhoneAddress
  Build-Morder
  Assert-PortsFree

  if (Test-Path -LiteralPath $runtimeLog) {
    Remove-Item -LiteralPath $runtimeLog -Force
  }
  # Ask Node for its own path, so a version manager's shim is not tracked instead.
  $nodePath = & node.exe -p "process.execPath"
  $runtime = $null
  $ready = $false
  try {
    # No output redirection: it would let the hidden process hold on to the caller's handles.
    $runtime = Start-Process `
      -FilePath $nodePath `
      -ArgumentList "`"$runtimeScript`" serve $phoneAddress" `
      -WorkingDirectory $resolvedProjectRoot `
      -WindowStyle Hidden `
      -PassThru

    $session = [ordered]@{
      version = 2
      projectRoot = $resolvedProjectRoot
      pid = $runtime.Id
      startTimeUtcTicks = $runtime.StartTime.ToUniversalTime().Ticks
      phoneAddress = $phoneAddress
      createdAtUtc = [DateTime]::UtcNow.ToString("o")
    }
    $temporarySessionFile = "$sessionFile.tmp"
    $session | ConvertTo-Json | Set-Content -LiteralPath $temporarySessionFile -Encoding UTF8
    Move-Item -LiteralPath $temporarySessionFile -Destination $sessionFile -Force

    $deadline = [DateTime]::UtcNow.AddSeconds(30)
    while (-not $ready) {
      if ($runtime.HasExited) {
        $reason = if (Test-Path -LiteralPath $runtimeLog) { Get-Content -LiteralPath $runtimeLog -Raw } else { "No reason was recorded." }
        throw "Morder stopped during startup. $reason"
      }
      if ([DateTime]::UtcNow -gt $deadline) {
        throw "Morder did not get its expected addresses to itself within 30 seconds and was stopped."
      }
      $ready = Test-MorderListeners -ProcessId $runtime.Id -PhoneAddress $phoneAddress
      if (-not $ready) { Start-Sleep -Milliseconds 300 }
    }
  }
  finally {
    # Also after Ctrl+C: either the whole game runs, or nothing does.
    if (-not $ready) {
      if ($null -ne $runtime -and -not $runtime.HasExited) {
        $runtime.Kill()
        $runtime.WaitForExit(5000) | Out-Null
      }
      Remove-SessionFile
    }
  }

  Show-Ready -PhoneAddress $phoneAddress
}

function Stop-Morder {
  $session = Read-Session
  if ($null -eq $session) {
    Assert-NoUnrecordedRuntime
    Write-Host "Morder is already stopped; no tracked session exists."
    return
  }

  $process = Get-TrackedProcess -Session $session
  if ($null -eq $process) {
    Assert-NoUnrecordedRuntime
    Write-Host "The tracked Morder process is no longer running. Removing stale runtime state."
    Remove-SessionFile
    return
  }

  # The game is this one process. Only the process checked above is ended.
  Write-Host "Stopping tracked Morder PID $($process.Id)..."
  try { $process.Kill() } catch { Write-Host "Windows answered: $($_.Exception.Message)" }
  if (-not $process.WaitForExit(5000)) {
    throw "The tracked Morder process could not be stopped. Runtime state was retained for another attempt."
  }

  Remove-SessionFile

  $deadline = [DateTime]::UtcNow.AddSeconds(10)
  do {
    $listeningPorts = @(Get-ListeningMorderPorts)
    if ($listeningPorts.Count -eq 0) {
      Write-Host "Morder stopped. Ports 3101, 5183, and 5184 are released."
      return
    }
    Start-Sleep -Milliseconds 500
  } while ([DateTime]::UtcNow -lt $deadline)

  throw "The tracked Morder process stopped, but port(s) $($listeningPorts -join ', ') remain in use. They were not killed because they may belong to unrelated processes."
}

$lock = $null
try {
  $lock = Enter-SessionLock
  if ($Action -eq "Start") { Start-Morder } else { Stop-Morder }
  exit 0
}
catch {
  Write-Host "ERROR: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}
finally {
  if ($null -ne $lock) { $lock.Dispose() }
}
