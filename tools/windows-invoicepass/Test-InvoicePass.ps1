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
    . $p; Save-Config $d ('k' * 43) 'Δοκιμή' 'ΚΑΤ' (Exact 'ΚΑΤ')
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
  # Είδη που ακρίβυναν: μένουν μέχρι να αποφασίσει ο χρήστης
  $log = "== ΔΗΜΗΤΡΙΟΥ 21340 (10/12/2026), 62,43 €`r`n   ΑΚΡΙΒΥΝΕ: ΜΟΥΣΤΟΚΟΥΛΟΥΡΟ 460ΓΡ: αγορά 2,5 -> 2,65 € (+6%) | λιανική 5 €, κέρδος 77% -> 67%, για το ίδιο κέρδος 5,30 €`r`n   ΑΚΡΙΒΥΝΕ: ΠΟΤΗΡΙ: αγορά 0,42 -> 0,77 € (+83,3%) | χωρίς λιανική στην κάρτα`r`n"
  $dear = Dear-FromLog $log
  Must ($dear.Count -eq 1 -and $dear[0].Name -eq 'ΜΟΥΣΤΟΚΟΥΛΟΥΡΟ 460ΓΡ' -and $dear[0].New -eq 2.65 -and $dear[0].Vat -eq 0.13 -and $dear[0].From -like 'ΔΗΜΗΤΡΙΟΥ 21340*') 'βρίσκει όσα είχαν ακριβύνει σε παλιά αναφορά'
  Must ((Same-Profit $dear[0]) -eq 5.3 -and (Profit $dear[0] 5) -eq 67) 'προτείνει λιανική με το ίδιο κέρδος'
  Must ((Read-Money '5,3') -eq 5.3 -and (Read-Money '5.30 €') -eq 5.3 -and $null -eq (Read-Money '5,333') -and $null -eq (Read-Money '0') -and $null -eq (Read-Money '-2') -and $null -eq (Read-Money 'α')) 'διαβάζει μόνο σωστές τιμές'
  $more = Merge-Dear $dear @([pscustomobject]@{ Name = 'ΜΟΥΣΤΟΚΟΥΛΟΥΡΟ 460ΓΡ'; Old = 2.65; New = 2.8; Sale = 5; Vat = 0.13; From = 'β' }, [pscustomobject]@{ Name = 'ΚΕΙΚ'; Old = 1; New = 1.1; Sale = 2; Vat = 0.13; From = 'γ' })
  Must ($more.Count -eq 2 -and $more[0].Old -eq 2.5 -and $more[0].New -eq 2.8) 'δεύτερη ακρίβυνση κρατά την πρώτη παλιά τιμή'
  # Παράθυρο: τικ, νέα τιμή, «Αλλαγή τιμών». Στη θέση του Kiosk Manager ένα πρόγραμμα που απαντά ότι άλλαξε.
  $d = New-Install 'prices'; [IO.File]::WriteAllText("$root/mode", 'same'); Save-Dear $d $more
  [IO.File]::WriteAllText("$d/perasma.ps1", 'param([string]$File, [switch]$Auto, [switch]$Prices, [string]$Dir); $a = [IO.File]::ReadAllText((Join-Path $Dir $File)) | ConvertFrom-Json; [IO.File]::WriteAllText((Join-Path $Dir ("apotelesma-" + $File)), (@{ items = @(@{ Name = $a.Items[0].Name; Ok = ($a.Items[0].NewSale -eq 5.4 -and $a.Items[0].Sale -eq 5); Why = "λάθος τιμή" }); stop = ""; log = "αναφορά" } | ConvertTo-Json -Depth 4)); [IO.File]::WriteAllText((Join-Path $Dir ([IO.Path]::ChangeExtension("apotelesma-" + $File, ".txt"))), "ΑΛΛΑΞΕ: ΜΟΥΣΤΟΚΟΥΛΟΥΡΟ 460ΓΡ: 5 -> 5,4 €")', (New-Object Text.UTF8Encoding $true))
  $env:INVOICEPASS_TEST_PRICE = '5,40'; $env:INVOICEPASS_TEST_SHOT = Join-Path $(if ($env:RUNNER_TEMP) { $env:RUNNER_TEMP } else { $root }) 'invoicepass-prices.png'; $shot = $env:INVOICEPASS_TEST_SHOT
  # Δεύτερο κατάστημα στον ίδιο υπολογιστή: δικό του κλειδί, φάκελος και λίστα
  $d2 = New-StoreDir $d; Save-Config $d2 ('m' * 43) 'Δοκιμή' 'ΒΟΥΛΑ' (Exact 'ΒΟΥΛΑ'); Save-Dear $d2 @([pscustomobject]@{ Name = 'ΝΕΡΟ'; Old = 1; New = 1.1; Sale = 2; Vat = 0.13; From = 'δ' })
  $log = Start-Program $d; Remove-Item Env:INVOICEPASS_TEST_PRICE, Env:INVOICEPASS_TEST_SHOT
  $left = Read-Dear $d
  Must ($left.Count -eq 1 -and $left[0].Name -eq 'ΚΕΙΚ') 'έφυγε από τη λίστα μόνο όσο άλλαξε'
  $x = [IO.File]::ReadAllText("$root/prices.json") | ConvertFrom-Json
  Must ($x.rows.Count -eq 1 -and $x.rows[0].name -eq 'ΜΟΥΣΤΟΚΟΥΛΟΥΡΟ 460ΓΡ' -and $x.rows[0].from -eq 5 -and $x.rows[0].to -eq 5.4 -and $x.asked -eq 1 -and $x.log -eq 'αναφορά' -and -not @(Get-ChildItem $d -Filter 'allages-*.json').Count) 'ο server έμαθε ποια τιμή άλλαξε'
  Must ($log -match '/device/next 1\.0 Bearer k{43}' -and $log -match '/device/next 1\.0 Bearer m{43}' -and $log -match '/device/prices  Bearer k{43}' -and $log -notmatch '/device/prices  Bearer m') 'κάθε κατάστημα ρωτά με το δικό του κλειδί'
  $two = Read-Stores $d
  Must ($two.Count -eq 2 -and $two[0].Store -eq 'ΚΑΤ' -and $two[1].Store -eq 'ΒΟΥΛΑ' -and $two[1].Dir -eq $d2 -and (Read-Dear $d2)[0].Name -eq 'ΝΕΡΟ' -and (New-StoreDir $d) -like '*3') 'τα στοιχεία των καταστημάτων δεν ανακατεύονται'
  Must ((Kiosk-Name 'ΚΥΛ. ΒΟΥΛΑΣ (2) | BackOffice 1.2 | Kiosk Manager') -eq 'ΚΥΛ. ΒΟΥΛΑΣ (2)' -and -not (Kiosk-Name 'Τιμοκατάλογος') -and 'ΚΥΛ. ΒΟΥΛΑΣ (2)' -match (Exact 'ΚΥΛ. ΒΟΥΛΑΣ (2)') -and 'ΚΑΤ 2' -notmatch (Exact 'ΚΑΤ')) 'ξεχωρίζει τα Kiosk Manager από το όνομα'
  # Φωτογραφίες: μικραίνουν, γυρίζουν όρθιες, και ο φάκελος δείχνει μόνο τις νέες
  Must (Test-Path ([IO.Path]::ChangeExtension($shot, '.photos.png'))) 'η καρτέλα με τις φωτογραφίες ανοίγει'
  Add-Type -AssemblyName System.Drawing; $pf = Join-Path $root 'viber'; $null = New-Item -ItemType Directory $pf; $b = New-Object Drawing.Bitmap 3600, 1800; $rnd = New-Object Random 1; $gr = [Drawing.Graphics]::FromImage($b); for ($i = 0; $i -lt 900; $i++) { $gr.FillRectangle((New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb($rnd.Next(255), $rnd.Next(255), $rnd.Next(255)))), $rnd.Next(3600), $rnd.Next(1800), 120, 60) }; $gr.Dispose(); $b.Save("$pf/a.jpg", [Drawing.Imaging.ImageFormat]::Jpeg)
  $pi = [Runtime.Serialization.FormatterServices]::GetUninitializedObject([Drawing.Imaging.PropertyItem]); $pi.Id = 274; $pi.Type = 3; $pi.Len = 2; $pi.Value = [byte[]](6, 0); $b.SetPropertyItem($pi); $b.Save("$pf/b.jpg", [Drawing.Imaging.ImageFormat]::Jpeg); $b.Dispose(); [IO.File]::WriteAllText("$pf/c.txt", 'x' * 40000)
  $im = [Drawing.Image]::FromStream((New-Object IO.MemoryStream (, [Convert]::FromBase64String((Photo-Text "$pf/a.jpg"))))); $im2 = [Drawing.Image]::FromStream((New-Object IO.MemoryStream (, [Convert]::FromBase64String((Photo-Text "$pf/b.jpg")))))
  Must ($im.Width -eq 2400 -and $im.Height -eq 1200 -and $im2.Width -eq 1200 -and $im2.Height -eq 2400) 'η φωτογραφία μικραίνει και γυρίζει όρθια'
  Save-Folder $d $pf ([DateTime]::UtcNow.AddDays(-1).Ticks); $np = New-Photos (Read-Folder $d); Save-Folder $d $pf ([DateTime]::UtcNow.AddMinutes(1).Ticks)
  Must ($np.Count -eq 2 -and (New-Photos (Read-Folder $d)).Count -eq 0 -and (New-Photos $null).Count -eq 0) 'ο φάκελος δείχνει μόνο τις νέες φωτογραφίες'
  # Μήνυμα για την ομαδική: μόνο όσα άλλαξαν σήμερα σε αυτό το κατάστημα
  Must (Test-Path ([IO.Path]::ChangeExtension($shot, '.message.png'))) 'μετά την αλλαγή ανοίγει το μήνυμα για την ομάδα'
  [IO.File]::WriteAllText("$d2/apotelesma-times-1.txt", "ΑΛΛΑΞΕ: ΚΕΦΙΡ 1%: 2,5 -> 2,6 €`r`nΔΕΝ ΑΛΛΑΞΕ: ΓΑΛΑ: 1 -> 2 €`r`nΑΛΛΑΞΑΝ: 1 από 2"); [IO.File]::WriteAllText("$d2/apotelesma-times-2.txt", "ΑΛΛΑΞΕ: ΚΕΦΙΡ 1%: 2,6 -> 2,8 €`r`nΑΛΛΑΞΕ: ΝΕΡΟ: 1 -> 1,2 €"); [IO.File]::WriteAllText("$d2/apotelesma-times-0.txt", 'ΑΛΛΑΞΕ: ΠΑΛΙΟ: 1 -> 3 €')
  (Get-Item "$d2/apotelesma-times-0.txt").LastWriteTime = (Get-Date).AddDays(-1); (Get-Item "$d2/apotelesma-times-1.txt").LastWriteTime = (Get-Date).Date.AddSeconds(1)
  $g = Changed-On $d2 (Get-Date); $text = Group-Text $g
  Must ($g.Count -eq 2 -and $text -match 'σε 2 είδη' -and $text -match 'ΚΕΦΙΡ 1%: 2,50 → 2,80 €' -and $text -match 'ΝΕΡΟ: 1,00 → 1,20 €' -and $text -notmatch 'ΠΑΛΙΟ|ΓΑΛΑ' -and -not (Changed-On $d2 (Get-Date).AddDays(-5)).Count) 'το μήνυμα έχει τις σωστές τιμές'
  # myDATA μέσα στο Kiosk Manager: τι έχει περαστεί και τι λείπει
  $day = (Get-Date -Year 2026 -Month 12 -Day 28).Date; $sup = @(@{ Code = '5'; Afm = '123456789' }); $ent = @(@{ Number = '0101'; Date = $day; Code = '5'; Net = [decimal]10; Mark = '900' }, @{ Number = '77'; Date = $day; Code = '9'; Net = [decimal]20; Mark = '' })
  function State($h) { $x = @{ Mark = ''; Afm = '123456789'; Number = '1'; Date = $day; Type = '1.1'; Net = [decimal]50 }; foreach ($k in $h.Keys) { $x[$k] = $h[$k] }; return (Find-Entered $x $ent $sup).State }
  Must ((State @{ Mark = '900' }) -eq 'ΠΕΡΑΣΜΕΝΟ' -and (State @{ Number = '101' }) -eq 'ΠΕΡΑΣΜΕΝΟ' -and (State @{ Number = '77'; Net = [decimal]20; Afm = '999999999' }) -eq 'ΠΕΡΑΣΜΕΝΟ') 'myDATA: βρίσκει τα περασμένα'
  Must ((State @{ Net = [decimal]10 }) -eq 'ΓΙΑ ΕΛΕΓΧΟ' -and (State @{}) -eq 'ΛΕΙΠΕΙ' -and (State @{ Afm = '999999999' }) -eq 'ΛΕΙΠΕΙ' -and (State @{ Type = '5.1' }) -eq 'ΟΧΙ ΤΙΜΟΛΟΓΙΟ ΑΓΟΡΑΣ') 'myDATA: βρίσκει όσα λείπουν'
  $doc = @{ State = 'ΛΕΙΠΕΙ'; Why = ''; Mark = '1'; Afm = '2'; Number = '3'; Date = $day; Type = '1.1'; Cells = @{ 'Προμηθευτής' = 'Α'; 'σύνολο' = '11,30' }; Lines = @(@{ 'ονομασία' = 'ΝΕΡΟ'; 'ποσότητα' = '6' }, @{ 'ονομασία' = 'ΓΑΛΑ' }) }
  $r2 = My-Rows $doc; $doc.Lines = @(); $r1 = My-Rows $doc
  Must ($r2.Count -eq 2 -and $r2[1].Count -eq $MyCols.Count -and $r2[0][13] -eq 'ΝΕΡΟ' -and $r2[0][11] -eq '11,30' -and $r1.Count -eq 1 -and $r1[0].Count -eq $MyCols.Count) 'myDATA: μία γραμμή για κάθε είδος'
  # myDATA: βρίσκει το κουμπί «λήψη» και όχι το Χ, και δέχεται μόνο το γνωστό μήνυμα
  function Ctl($cls, $t, $l, $tp, $r, $b) { return [pscustomobject]@{ Cls = $cls; Text = $t; L = $l; T = $tp; R = $r; B = $b; On = $true } }
  $form = @((Ctl 'x.SysDateTimePick32.y' '28/12/2026' 60 10 200 40), (Ctl 'x.SysDateTimePick32.y' '29/12/2026' 60 50 200 80), (Ctl 'x.BUTTON.y' '' 210 20 260 70), (Ctl 'x.BUTTON.y' '' 280 5 420 85), (Ctl 'x.BUTTON.y' 'τρέχουσα εγκατάσταση (branch)' 430 10 700 35), (Ctl 'x.BUTTON.y' '' 900 10 940 60))
  Must ((Fetch-Button $form).L -eq 280 -and $null -eq (Fetch-Button @($form | Where-Object { $_.L -ne 280 })) -and $null -eq (Fetch-Button @($form | Where-Object { $_.L -ne 430 }))) 'myDATA: βρίσκει τη λήψη ή δεν πατά τίποτα'
  Must ((Fetch-Count 'Βρέθηκαν 9 εγγραφές στο διάστημα από myDATA') -eq 9 -and (Fetch-Count 'Δεν βρέθηκαν εγγραφές') -eq 0 -and $null -eq (Fetch-Count 'Θέλετε να διαγραφούν 9 εγγραφές;')) 'myDATA: γνωστό μήνυμα λήψης'
  Must ((Card-Fits 'ΝΕΡΟ  500ml' @{ Name = 'ΝΕΡΟ 500ML'; Exact = $true }) -and -not (Card-Fits 'ΝΕΡΟ 500ML ΖΑΓΟΡΙ' @{ Name = 'ΝΕΡΟ 500ML'; Exact = $true }) -and (Card-Fits 'ΝΕΡΟ 500ML ΖΑΓΟΡΙ' @{ Name = 'ΝΕΡΟ 500ML' })) 'από φωτογραφία δέχεται μόνο την ίδια κάρτα'
  # Επιλογή κάρτας: ανοίγουν τα αληθινά παράθυρα με ψεύτικο server, και πατιούνται όπως θα τα πατούσε ο χρήστης
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $blue = [Drawing.Color]::Blue
  $ast = [Management.Automation.Language.Parser]::ParseFile("$src/InvoicePass.ps1", [ref]$null, [ref]$null)
  foreach ($fn in $ast.FindAll({ $args[0] -is [Management.Automation.Language.FunctionDefinitionAst] }, $true)) { if ($fn.Name -in 'Font', 'Money', 'Photo-State', 'Card-Text', 'Choose-Card', 'Show-Photo') { . ([scriptblock]::Create($fn.Extent.Text)) } }
  $S = @{ Cfg = @{ Token = 't' } }; $script:calls = New-Object Collections.ArrayList; $script:chosen = $false; $script:seen = @(); $script:ticks = 0; $script:wrong = ''
  function Say([string]$t) { }
  function Load-Photos { }
  function Call-Server([string]$path, $body, [string]$token) {
    $null = $script:calls.Add(@($path, ($body | ConvertTo-Json -Compress)))
    if ($path -like '*/choose') { $script:chosen = $true; return @{ Ok = $true; Data = @{ ok = $true } } }
    if ($path -eq '/device/cards') { return @{ Ok = $true; Data = [pscustomobject]@{ cards = @([pscustomobject]@{ name = 'ΜΑΣΤΟΡΑΣ ΚΡΙΚΟΣ ΖΕΑΣ  200g'; code = '1003975'; cost = 1.8; sale = 3 }) } } }
    $line = [pscustomobject]@{ name = 'ΚΡΙΤΣΙΝΙ ΖΕΑΣ 200g'; quantity = 5; unit = 'τεμ'; net = 9; pieces = 1; by = $null; state = 'PENDING'; card = $null; near = @([pscustomobject]@{ name = 'ΚΡΙΤΣΙΝΙ ΤΥΡΙ'; code = '1'; cost = 1; sale = 2 }) }
    if ($script:chosen) { $line.state = 'FOUND'; $line.by = 'CHOICE'; $line.near = @(); $line.card = [pscustomobject]@{ name = 'ΜΑΣΤΟΡΑΣ ΚΡΙΚΟΣ ΖΕΑΣ  200g'; code = '1003975' } }
    return @{ Ok = $true; Data = [pscustomobject]@{ status = 'READ'; supplier = 'ΔΟΚΙΜΗ'; number = '1'; lines = 1; why = @(); photo = [pscustomobject]@{ lines = @($line) } } }
  }
  $raise = [Windows.Forms.Control].GetMethod('OnDoubleClick', [Reflection.BindingFlags]'NonPublic, Instance'); $tick = New-Object Windows.Forms.Timer; $tick.Interval = 300
  $tick.Add_Tick({
    try {
      $script:ticks++; $forms = @([Windows.Forms.Application]::OpenForms); if ($script:ticks -gt 60) { throw 'δεν έκλεισαν τα παράθυρα' }
      $ask = @($forms | Where-Object { $_.Text -like '*Ποια κάρτα*' }); $main = @($forms | Where-Object { $_.Text -like '*ΔΟΚΙΜΗ*' })
      if ($ask.Count) {
        $lv = @($ask[0].Controls | Where-Object { $_ -is [Windows.Forms.ListView] })[0]; $btn = { param($t) @($ask[0].Controls | Where-Object { $_.Text -eq $t })[0] }
        if ($lv.Items[0].Text -ne 'ΜΑΣΤΟΡΑΣ ΚΡΙΚΟΣ ΖΕΑΣ  200g') { $script:seen += $lv.Items[0].Text; @($ask[0].Controls | Where-Object { $_ -is [Windows.Forms.TextBox] })[0].Text = 'ζεας'; (& $btn 'Αναζήτηση').PerformClick() }
        elseif (-not $lv.SelectedItems.Count) { @($ask[0].Controls | Where-Object { $_ -is [Windows.Forms.NumericUpDown] })[0].Value = 12; $lv.Items[0].Selected = $true }
        else { (& $btn 'Αυτή είναι').PerformClick() }
      } elseif ($main.Count) {
        $lv = @($main[0].Controls | Where-Object { $_ -is [Windows.Forms.ListView] })[0]
        if ($script:chosen) { $script:seen += $lv.Items[0].SubItems[4].Text; $tick.Stop(); $main[0].Close() } else { $lv.Items[0].Selected = $true; $tick.Stop(); $tick.Start(); $null = $raise.Invoke($lv, @([EventArgs]::Empty)) }
      }
    } catch { $script:wrong = $_.Exception.Message; $tick.Stop(); foreach ($x in @([Windows.Forms.Application]::OpenForms)) { $x.Close() } }
  })
  $tick.Start(); Show-Photo '7'; $tick.Dispose()
  $sentBody = @($script:calls | Where-Object { $_[0] -like '*/choose' })[0]
  Must (-not $script:wrong -and $sentBody -and $sentBody[1] -match '"pieces":12' -and $sentBody[1] -match '"cardCode":"1003975"' -and $sentBody[1] -match '"line":0') "επιλογή κάρτας από το παράθυρο $($script:wrong)"
  Must ($script:seen.Count -ge 2 -and $script:seen[0] -eq 'ΚΡΙΤΣΙΝΙ ΤΥΡΙ' -and $script:seen[-1] -eq '✓ ΜΑΣΤΟΡΑΣ ΚΡΙΚΟΣ ΖΕΑΣ  200g') 'η επιλογή φαίνεται αμέσως στη λίστα'
  Write-Host 'InvoicePass: όλα εντάξει'
} finally { if (-not $node.HasExited) { $node.Kill() }; Remove-Item Env:INVOICEPASS_TEST_SERVER, Env:INVOICEPASS_TEST_EXIT -ErrorAction SilentlyContinue }
