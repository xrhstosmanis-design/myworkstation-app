# InvoicePass - εγκατάσταση για τον χρήστη των Windows, χωρίς δικαιώματα διαχειριστή
$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.Encoding]::UTF8
$to = Join-Path $env:LOCALAPPDATA 'InvoicePass'
$run = @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -like "*$to*" })
if ($run.Count) { Write-Host 'Το InvoicePass είναι ανοιχτό. Κλείσε το πρώτα: δεξί κλικ στο εικονίδιο δίπλα στην ώρα, «Έξοδος». Μετά ξανατρέξε την εγκατάσταση.' -ForegroundColor Yellow; $null = Read-Host 'Πάτα Enter'; exit 1 }
$null = New-Item -ItemType Directory -Force $to
foreach ($n in 'enimerosi.json', 'kaki-ekdosi.txt') { if (Test-Path (Join-Path $to $n)) { Remove-Item (Join-Path $to $n) -Force } }
foreach ($n in 'ekkinisi.ps1', 'InvoicePass.ps1', 'syndesi.ps1', 'perasma.ps1') { Copy-Item (Join-Path $PSScriptRoot $n) $to -Force; Unblock-File (Join-Path $to $n) }
$sh = New-Object -ComObject WScript.Shell
foreach ($d in [Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Startup')) {
  $l = $sh.CreateShortcut((Join-Path $d 'InvoicePass.lnk')); $l.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
  $l.Arguments = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$to\ekkinisi.ps1`""; $l.WorkingDirectory = $to; $l.WindowStyle = 7; $l.IconLocation = "$env:SystemRoot\System32\imageres.dll,97"; $l.Save()
}
Write-Host 'Το InvoicePass εγκαταστάθηκε. Θα το βρεις στην επιφάνεια εργασίας και θα ανοίγει μόνο του με τα Windows.' -ForegroundColor Green
Start-Process (Join-Path ([Environment]::GetFolderPath('Desktop')) 'InvoicePass.lnk')
Start-Sleep -Seconds 4
