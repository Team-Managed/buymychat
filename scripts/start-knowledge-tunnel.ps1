param(
  [Parameter(Mandatory = $true)]
  [string]$ListingEns,
  [int]$Port = 4022
)

$cloudflaredCommand = Get-Command cloudflared -ErrorAction SilentlyContinue
$cloudflaredPath = $cloudflaredCommand.Source
if (-not $cloudflaredPath) {
  $installedPath = Join-Path ([Environment]::GetFolderPath("ProgramFilesX86")) "cloudflared\cloudflared.exe"
  if (Test-Path -LiteralPath $installedPath) {
    $cloudflaredPath = $installedPath
  } else {
    throw "cloudflared is required. Install it before starting a quick tunnel."
  }
}

$stdoutPath = [System.IO.Path]::GetTempFileName()
$stderrPath = [System.IO.Path]::GetTempFileName()
$tunnelProcess = $null

try {
  $localUrl = "http://127.0.0.1:$Port"
  $tunnelProcess = Start-Process `
    -FilePath $cloudflaredPath `
    -ArgumentList @("tunnel", "--url", $localUrl) `
    -WindowStyle Hidden `
    -PassThru `
    -RedirectStandardOutput $stdoutPath `
    -RedirectStandardError $stderrPath

  $publicUrl = $null
  for ($attempt = 0; $attempt -lt 120 -and -not $publicUrl; $attempt++) {
    if ($tunnelProcess.HasExited) {
      throw "cloudflared exited before it published a tunnel URL. Check that the knowledge agent is listening on port $Port."
    }
    $log = Get-Content -LiteralPath $stderrPath -Raw -ErrorAction SilentlyContinue
    if ($log -match "https://[a-z0-9-]+\.trycloudflare\.com") {
      $publicUrl = $Matches[0]
      break
    }
    Start-Sleep -Milliseconds 500
  }

  if (-not $publicUrl) {
    throw "Timed out waiting for a Cloudflare quick-tunnel URL."
  }

  Write-Host "Tunnel URL: $publicUrl"
  & pnpm --filter @buymychat/agents exec node src/knowledge/update-listing-url.ts $ListingEns $publicUrl
  if ($LASTEXITCODE -ne 0) {
    throw "Could not update the ENS url record for $ListingEns."
  }
  Write-Host "Tunnel is running. Press Ctrl+C to stop it."
  $tunnelProcess.WaitForExit()
} finally {
  if ($tunnelProcess -and -not $tunnelProcess.HasExited) {
    Stop-Process -Id $tunnelProcess.Id -Force -ErrorAction SilentlyContinue
  }
  Remove-Item -LiteralPath $stdoutPath, $stderrPath -Force -ErrorAction SilentlyContinue
}
