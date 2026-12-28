# InvoicePass - εκκίνηση. Δεν αλλάζει με τις ενημερώσεις: ανοίγει το πρόγραμμα και, αν μια νέα έκδοση δεν δουλεύει, γυρίζει στην προηγούμενη.
$ErrorActionPreference = 'Stop'
$dir = $PSScriptRoot; $flag = Join-Path $dir 'enimerosi.json'; $old = Join-Path $dir 'prin'
function Go-Back {
  $v = ''; try { $v = [string]([IO.File]::ReadAllText($flag) | ConvertFrom-Json).Version } catch { }
  foreach ($n in 'InvoicePass.ps1', 'perasma.ps1', 'syndesi.ps1') { Copy-Item (Join-Path $old $n) $dir -Force }
  [IO.File]::WriteAllText((Join-Path $dir 'kaki-ekdosi.txt'), $v); Remove-Item $flag -Force
}
$quiet = $false
for ($round = 0; $round -lt 1000; $round++) {
  if (Test-Path $flag) {
    $tries = 3; try { $x = [IO.File]::ReadAllText($flag) | ConvertFrom-Json; $tries = [int]$x.Tries } catch { }
    if ($tries -ge 3) { Go-Back } else { [IO.File]::WriteAllText($flag, (@{ Version = $x.Version; Tries = $tries + 1 } | ConvertTo-Json)) }
  }
  $a = "-NoProfile -STA -ExecutionPolicy Bypass -File `"$(Join-Path $dir 'InvoicePass.ps1')`""; if ($quiet) { $a += ' -Quiet' }
  $exe = (Get-Process -Id $PID).Path
  # Όχι -Wait: θα περίμενε και τα παράθυρα που άνοιξε το πρόγραμμα, π.χ. την αναφορά στο Σημειωματάριο
  $p = Start-Process $exe -ArgumentList $a -WorkingDirectory $dir -PassThru -NoNewWindow; $null = $p.Handle; $p.WaitForExit()
  if ($p.ExitCode -eq 42) { $quiet = $true; continue }
  # Έκλεισε απότομα πριν προλάβει να επιβεβαιώσει τη νέα έκδοση
  if ($p.ExitCode -ne 0 -and (Test-Path $flag)) { Go-Back; $quiet = $true; continue }
  break
}
