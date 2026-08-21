# Clean start dev script - kills stale Vite process on port 5173 if it belongs to this project
# Usage: powershell -ExecutionPolicy Bypass -File scripts/start-dev.ps1

$port = 5173
$maxWaitSeconds = 5
$checkIntervalMs = 200

# Helper function to check if port is free
function Is-PortFree {
    param([int]$Port)
    try {
        $connections = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
        return $null -eq $connections -or $connections.Count -eq 0
    }
    catch {
        # If we can't check, assume it's free and let npm run dev handle any issues
        return $true
    }
}

# Check if port is currently in use
$connections = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue

if ($null -ne $connections) {
    # Force to array for consistent iteration (Get-NetTCPConnection returns single object or array)
    if ($connections -isnot [array]) {
        $connections = @($connections)
    }

    foreach ($conn in $connections) {
        $targetPid = $conn.OwningProcess

        # Try to get process info
        $proc = $null
        try {
            $proc = Get-CimInstance Win32_Process -Filter "ProcessId = $targetPid" -ErrorAction Stop
        }
        catch {
            Write-Host "Warning: Could not retrieve process info for PID $targetPid (may have already exited)"
            continue
        }

        # If process info couldn't be retrieved, skip it (process may have exited)
        if ($null -eq $proc) {
            Write-Host "Warning: Process with PID $targetPid no longer exists"
            continue
        }

        # Check if this is a Vite process from this project
        # Both conditions must be present: "2D_CAD_Web" and "vite"
        $cmdLine = $proc.CommandLine
        if (($null -ne $cmdLine) -and
            ($cmdLine -like "*2D_CAD_Web*") -and
            ($cmdLine -like "*vite*")) {

            Write-Host "Found stale Vite process for this project: PID $targetPid"
            Write-Host "Stopping process..."

            try {
                Stop-Process -Id $targetPid -Force -ErrorAction Stop
                Write-Host "Process stopped successfully"
            }
            catch {
                Write-Host "Error: Could not stop process: $_"
                exit 1
            }
        }
        else {
            # This is a different process - do NOT kill it
            Write-Host ""
            Write-Host "ERROR: Port $port is in use by another process (not the stale Vite from this project)"
            Write-Host ""
            if ($null -ne $proc.Name) {
                Write-Host "  Process: $($proc.Name)"
            }
            Write-Host "  PID: $targetPid"
            if ($null -ne $cmdLine) {
                Write-Host "  Command: $cmdLine"
            }
            else {
                Write-Host "  Command: (not available - may require admin privileges)"
            }
            Write-Host ""
            Write-Host "This process must be stopped manually. Please investigate and stop it, then try again."
            Write-Host ""
            exit 1
        }
    }
}

# Wait for port to be free after stopping any stale process
if (-not (Is-PortFree -Port $port)) {
    Write-Host "Waiting for port $port to be fully released..."
    $elapsed = 0
    while (-not (Is-PortFree -Port $port) -and $elapsed -lt ($maxWaitSeconds * 1000)) {
        Start-Sleep -Milliseconds $checkIntervalMs
        $elapsed += $checkIntervalMs
    }

    if (-not (Is-PortFree -Port $port)) {
        Write-Host "ERROR: Port $port is still in use after waiting $maxWaitSeconds seconds"
        exit 1
    }
}

# Port is free - start the dev server
Write-Host "Port $port is free. Starting Vite dev server..."
Write-Host ""
npm run dev
