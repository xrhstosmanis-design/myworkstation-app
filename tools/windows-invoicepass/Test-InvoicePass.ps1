# Δοκιμή σε Windows PowerShell 5.1: σύνταξη, αυτόματη ενημέρωση και επαναφορά, με ψεύτικο server. Δεν αγγίζει Kiosk Manager.
$ErrorActionPreference = 'Stop'
$src = $PSScriptRoot; $root = Join-Path ([IO.Path]::GetTempPath()) ('invoicepass-' + [Guid]::NewGuid().ToString('N')); $null = New-Item -ItemType Directory $root
function Must([bool]$ok, [string]$t) { if (-not $ok) { throw "ΑΠΕΤΥΧΕ: $t" }; Write-Host "ok  $t" }
foreach ($f in Get-ChildItem $src -Filter *.ps1) {
  $t = $null; $e = $null; $ast = [Management.Automation.Language.Parser]::ParseFile($f.FullName, [ref]$t, [ref]$e)
  Must (-not @($e).Count) "σύνταξη $($f.Name)"
}
[IO.File]::WriteAllText("$root/mode", 'good')
$node = Start-Process node -ArgumentList "`"$src/Test-Server.mjs`"", "`"$root`"" -PassThru -NoNewWindow
try {
  for ($i = 0; $i -lt 50 -and -not (Test-Path "$root/port"); $i++) { Start-Sleep -Milliseconds 200 }
  $env:INVOICEPASS_TEST_SERVER = "http://127.0.0.1:$([IO.File]::ReadAllText("$root/port"))"; $env:INVOICEPASS_TEST_EXIT = '1'
  $exe = (Get-Process -Id $PID).Path
  function Version-In([string]$d) { if ([IO.File]::ReadAllText((Join-Path $d 'syndesi.ps1')) -match "\`$IpVersion = '([^']+)'") { return $Matches[1] } }
  function New-Install([string]$name) {
    $d = Join-Path $root $name; $null = New-Item -ItemType Directory $d
    foreach ($n in 'ekkinisi.ps1', 'InvoicePass.ps1', 'perasma.ps1', 'syndesi.ps1') { Copy-Item (Join-Path $src $n) $d }
    $p = Join-Path $d 'syndesi.ps1'; $x = [IO.File]::ReadAllText($p) -replace "\`$IpVersion = '[^']+'", "`$IpVersion = '1.0'"; [IO.File]::WriteAllText($p, $x, (New-Object Text.UTF8Encoding $true))
    . $p; Save-Config $d ('k' * 43) 'Δοκιμή' 'ΚΑΤ'
    return $d
  }
  function Start-Program([string]$d) {
    if (Test-Path "$root/log") { Remove-Item "$root/log" }
    $p = Start-Process $exe -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$d/ekkinisi.ps1`"" -PassThru -NoNewWindow; $null = $p.Handle
    if (-not $p.WaitForExit(120000)) { throw 'Το πρόγραμμα δεν έκλεισε σε 2 λεπτά.' }
    if (Test-Path "$root/log") { return [IO.File]::ReadAllText("$root/log") } else { return '' }
  }
  $d = New-Install 'good'; $log = Start-Program $d
  Must ((Version-In $d) -eq '9.9') 'μπήκε η νέα έκδοση'
  Must ((Version-In "$d/prin") -eq '1.0') 'κρατήθηκε η προηγούμενη'
  Must (-not (Test-Path "$d/enimerosi.json")) 'η νέα επιβεβαιώθηκε'
  Must ($log -match '/device/next 1\.0' -and $log -match '/device/update 1\.0' -and $log -match '/device/next 9\.9') 'ξανάνοιξε μόνο του με τη νέα'
  Must (([regex]::Matches($log, '/device/update')).Count -eq 1) 'κατέβηκε μία φορά'
  Must ($log -match 'Bearer k{43}') 'ζητά με το κλειδί του υπολογιστή'
  foreach ($mode in 'badhash', 'syntax') {
    [IO.File]::WriteAllText("$root/mode", $mode); $d = New-Install $mode; $null = Start-Program $d
    Must ((Version-In $d) -eq '1.0' -and -not (Test-Path "$d/enimerosi.json")) "$($mode): δεν μπήκε τίποτα"
  }
  foreach ($mode in 'crash', 'broken') {
    [IO.File]::WriteAllText("$root/mode", $mode); $d = New-Install $mode; $null = Start-Program $d
    Must ((Version-In $d) -eq '1.0') "$($mode): γύρισε στην προηγούμενη"
    Must (([IO.File]::ReadAllText("$d/kaki-ekdosi.txt")).Trim() -eq '9.9') "$($mode): θυμάται την κακή έκδοση"
    $log = Start-Program $d
    Must ($log -match '/device/next 1\.0' -and $log -notmatch '/device/update') "$($mode): δεν την ξανακατεβάζει"
  }
  # Κόπηκε το ρεύμα όσο αντιγράφονταν τα αρχεία
  [IO.File]::WriteAllText("$root/mode", 'good'); $d = New-Install 'cut'; $null = New-Item -ItemType Directory "$d/prin"
  foreach ($n in 'InvoicePass.ps1', 'perasma.ps1', 'syndesi.ps1') { Copy-Item "$d/$n" "$d/prin" }
  [IO.File]::WriteAllText("$d/InvoicePass.ps1", 'μισό {'); [IO.File]::WriteAllText("$d/enimerosi.json", '{"Version":"9.9","Tries":3}')
  $null = Start-Program $d
  Must ((Version-In $d) -eq '1.0' -and ([IO.File]::ReadAllText("$d/InvoicePass.ps1")).Length -gt 1000) 'διακοπή στη μέση: επαναφέρθηκε'
  # Στοιχεία από το Kiosk Manager: γράφονται σωστά, στέλνονται ολόκληρα και μετά σβήνονται από τον υπολογιστή
  $d = New-Install 'read'; $env:IP_FUNCTIONS_ONLY = '1'; . "$d/perasma.ps1"; Remove-Item Env:IP_FUNCTIONS_ONLY; . "$d/syndesi.ps1"
  $rows = New-Object Collections.ArrayList; for ($i = 0; $i -lt 3000; $i++) { $null = $rows.Add(@("$i", "ΚΕΦΙΡ ""1%"" \ $i`t")) }
  $sets = [ordered]@{ history = @{ Cols = @('ID', 'Περιγραφή είδους'); Rows = $rows }; items = @{ Cols = @('ID'); Rows = @(, @('7')) } }
  Write-Read "$d/stoixeia-abc-1.json" $true "αναφορά`r`nτέλος" $sets
  Must (-not (Send-Results $d ('k' * 43))) 'τα στοιχεία στάλθηκαν'
  Must (-not (Test-Path "$d/stoixeia-abc-1.json")) 'το αρχείο σβήστηκε μετά την αποστολή'
  $x = [IO.File]::ReadAllText("$root/read.json") | ConvertFrom-Json
  Must ($x.ok -eq $true -and $x.log -eq "αναφορά`r`nτέλος" -and $x.data.history.rows.Count -eq 3000 -and $x.data.history.rows[2999][1] -ceq "ΚΕΦΙΡ ""1%"" \ 2999`t" -and $x.data.items.rows[0][0] -eq '7') 'έφτασαν ίδια'
  Write-Host 'InvoicePass: όλα εντάξει'
} finally { if (-not $node.HasExited) { $node.Kill() }; Remove-Item Env:INVOICEPASS_TEST_SERVER, Env:INVOICEPASS_TEST_EXIT -ErrorAction SilentlyContinue }
