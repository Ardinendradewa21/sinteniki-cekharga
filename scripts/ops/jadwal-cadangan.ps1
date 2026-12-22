<#
Jadwal cadangan harian di Windows Task Scheduler. Hanya membaca produksi.

Pasang (ulangi setelah scripts/cadangkan-data.mjs berubah):
  powershell -ExecutionPolicy Bypass -File scripts\ops\jadwal-cadangan.ps1 -Pasang -EnvFile C:\laragon\www\sinteniki-cekharga\.env.local
Copot:
  Unregister-ScheduledTask -TaskName "CekHarga cadangan harian"

Skrip disalin ke <Folder>\alat supaya jadwal tidak bergantung pada branch yang
sedang dibuka. Kredensial tidak disalin: tetap dibaca dari berkas EnvFile.

Hasil tiap jalan dicatat di <Folder>\log.txt. Bila gagal, berkas
"CADANGAN CEKHARGA GAGAL.txt" muncul di Desktop dan hilang saat cadangan berikutnya berhasil.
#>
param(
  [string]$Folder = "C:\laragon\www\cekharga-cadangan",
  [string]$PgBin = "C:\laragon\bin\postgresql\postgresql\bin",
  [string]$Jam = "12:00",
  [Parameter(Mandatory = $true)][string]$EnvFile,
  [switch]$Pasang
)

$taskName = "CekHarga cadangan harian"
$tools = Join-Path $Folder "alat"

if ($Pasang) {
  $ErrorActionPreference = "Stop"
  $repo = Split-Path (Split-Path $PSScriptRoot)
  foreach ($path in $EnvFile, (Join-Path $PgBin "pg_dump.exe")) {
    if (-not (Test-Path $path)) { throw "Tidak ditemukan: $path" }
  }
  $client = (Get-Content (Join-Path $repo "package.json") -Raw | ConvertFrom-Json).dependencies.'@supabase/supabase-js'
  New-Item -ItemType Directory -Force $tools | Out-Null
  Copy-Item (Join-Path $repo "scripts\cadangkan-data.mjs"), $PSCommandPath $tools -Force
  # Tanpa BOM: npm menolak package.json yang diawali BOM.
  [IO.File]::WriteAllText((Join-Path $tools "package.json"), (@{ private = $true; dependencies = @{ '@supabase/supabase-js' = $client } } | ConvertTo-Json))
  & npm.cmd install --prefix $tools --no-audit --no-fund --loglevel=error
  if ($LASTEXITCODE -ne 0) { throw "npm install gagal ($LASTEXITCODE)" }

  $script = Join-Path $tools (Split-Path $PSCommandPath -Leaf)
  $arguments = "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`" -Folder `"$Folder`" -PgBin `"$PgBin`" -EnvFile `"$EnvFile`""
  $action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $arguments
  $trigger = New-ScheduledTaskTrigger -Daily -At $Jam
  # Laptop: jalan juga saat memakai baterai, dan menyusul bila jam jadwal terlewat.
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -RunOnlyIfNetworkAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 1)
  Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Force `
    -Description "Cadangan database dan foto CekHarga ke $Folder, diuji pulih setiap kali." | Out-Null
  Write-Output "Terpasang: '$taskName', setiap hari pukul $Jam."
  exit 0
}

$log = Join-Path $Folder "log.txt"
$notice = Join-Path ([Environment]::GetFolderPath("Desktop")) "CADANGAN CEKHARGA GAGAL.txt"
$env:PG_BIN = $PgBin
$code = 1
# Dicoba tiga kali: jaringan sering belum siap tepat setelah laptop bangun.
foreach ($attempt in 1..3) {
  if ($attempt -gt 1) { Start-Sleep -Seconds 300 }
  $global:LASTEXITCODE = 1
  try { $output = & node "--env-file=$EnvFile" (Join-Path $tools "cadangkan-data.mjs") $Folder --uji-pulih 2>&1 | ForEach-Object { "$_" } |
      Where-Object { $_ -ne "System.Management.Automation.RemoteException" } }
  catch { $output = "$_" }
  $code = $LASTEXITCODE
  $lines = @("== $(Get-Date -Format 'yyyy-MM-dd HH:mm') percobaan $attempt, kode $code") + $output
  $history = if (Test-Path $log) { Get-Content $log -Encoding UTF8 -Tail 1000 } else { @() }
  @($history) + $lines | Set-Content $log -Encoding UTF8
  if ($code -eq 0) { break }
}

if ($code -eq 0) { Remove-Item $notice -ErrorAction SilentlyContinue }
else { "Cadangan CekHarga gagal pada $(Get-Date -Format 'yyyy-MM-dd HH:mm'). Rincian: $log" | Set-Content $notice -Encoding UTF8 }
exit $code
