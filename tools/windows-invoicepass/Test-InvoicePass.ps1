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
  $cw = @(Merge-Dear @() @([pscustomobject]@{ Name = 'ΚΑΠΑΚΙ'; Old = 0.02; New = 0.02; Sale = 2; Want = 0.1; Vat = 0.24; From = 'δ' }))
  Must ($cw.Count -eq 1 -and $cw[0].Sale -eq 2 -and (Same-Profit $cw[0]) -eq 0.1) 'καπάκι: προτείνει τη λιανική του ενός'
  $cl1 = [pscustomobject]@{ Name = 'ΚΑΠΑΚΙ (20x100Τ)'; Code = 'ANCA00296'; Total = [decimal]9.9; Retail = 0.1; Kiosk = $true }; $cr = @{ 'Περιγραφή' = 'ΚΑΠΑΚΙ ΠΟΜΠΕ'; 'ΚΩΔ' = '77,ANCA00296'; 'Ποσότητα' = '600'; 'Σύνολο' = '9,90'; 'Σύνολο με ΦΠΑ' = '12,28'; 'Λιανική' = '2,00' }
  $script:dearer = [ordered]@{}; $Supplier = 'VF PLUS'; $InvoiceNo = '1'; $InvoiceDate = '30/12/2026'; Note-Cup $cr (Cup-Line $cr @($cl1))
  Must ($script:dearer['ΚΑΠΑΚΙ ΠΟΜΠΕ'].Want -eq 0.1 -and $script:dearer['ΚΑΠΑΚΙ ΠΟΜΠΕ'].Sale -eq 2) 'καπάκι σε τεμάχια: μπαίνει στη λίστα με 0,10'
  $cr['Ποσότητα'] = '6'; Must (-not (Cup-Line $cr @($cl1))) 'καπάκι σε πακέτα: δεν προτείνει λιανική τεμαχίου'
  $ul = [pscustomobject]@{ Total = [decimal]4.05; OldCosts = @([pscustomobject]@{ Name = 'ΧΑΡΤΙ'; Cost = 4.05; Used = $true }) }; $ur = @{ 'Περιγραφή' = 'ΧΑΡΤΙ'; 'Ποσότητα' = '1'; 'Σύνολο' = '4,05' }; $ub = @{ 'Περιγραφή' = 'ΧΑΡΤΙ'; 'Ποσότητα' = '9'; 'Σύνολο' = '4,05' }
  Must ((Used-Row $ur @($ul)) -and -not (Used-Row $ub @($ul))) 'αναλώσιμο: δεν σταματά για τη λιανική, εκτός αν είναι λάθος τα τεμάχια'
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
  # Αναζήτηση είδους με το όνομα: ποιος είναι ο φακός και πού είναι το τικ (θέσεις από φωτογραφία και βίντεο του ιδιοκτήτη)
  $b = { param($l, $t, $r, $bt, $x = '', $c = 'WindowsForms10.BUTTON.app') @{ L = $l; T = $t; R = $r; B = $bt; Text = $x; Cls = $c; On = $true } }; $fl = & $b 222 166 430 198 '' 'WindowsForms10.EDIT.app'
  $form = @($fl, (& $b 440 166 472 198), (& $b 484 162 525 202), (& $b 1846 142 1878 174), (& $b 1846 198 1878 230), (& $b 440 213 472 245), (& $b 122 164 219 199 'Είδος:'))
  Must ((Item-Lens $form $fl).L -eq 484 -and -not (Item-Lens @($fl, (& $b 440 166 472 198)) $fl)) 'βρίσκει τον φακό δίπλα στο είδος'
  $cl = @(@{ L = 0; T = 340; R = 90; B = 410 }, @{ L = 90; T = 340; R = 630; B = 375 }, @{ L = 90; T = 375; R = 630; B = 410 }, @{ L = 630; T = 340; R = 660; B = 410 }); $tp = Tick-Point $cl $cl[1] @{ L = 0; T = 340; R = 900; B = 410 }; $tq = Tick-Point @($cl[1]) $cl[1] @{ L = 0; T = 340; R = 900; B = 410 }
  Must ($tp.X -eq 45 -and $tp.Y -eq 358 -and $tq.X -eq 41) 'βρίσκει το τικ της γραμμής'
  # Πρόχειρο που έφτιαξε το ίδιο το Kiosk Manager: δέχεται άλλη κάρτα μόνο με τον ίδιο κωδικό και τα ίδια ποσά, ποτέ άλλη ποσότητα
  $mk = { param($n, $q, $t, $c) [pscustomobject]@{ Name = $n; Qty = $q; Total = [decimal]$t; Code = $c } }; $dr = { param($n, $q, $t, $c) @{ 'Περιγραφή' = $n; 'Ποσότητα' = $q; 'Σύνολο' = $t; 'ΚΩΔ' = $c } }
  Must (-not (Match-Draft @((& $dr 'ΓΑΛΑ' '10' '5,00 €' 'Α-1'), (& $dr 'ΑΛΛΟ ΟΝΟΜΑ' '3' '6,00 €' 'Α-2')) @((& $mk 'ΓΑΛΑ' 10 5 'Α-1'), (& $mk 'ΤΥΡΟΠΙΤΑ' 3 6 'Α-2'))) -and (Match-Draft @(, (& $dr 'ΝΕΡΟ' '15' '31,50 €' 'Ν1')) @(, (& $mk 'ΝΕΡΟ' 360 31.5 'Ν1'))) -and (Match-Draft @(, (& $dr 'ΑΛΛΟ' '3' '6,00 €' 'Β-9')) @(, (& $mk 'ΤΥΡΟΠΙΤΑ' 3 6 'Α-2')))) 'ελέγχει κάθε γραμμή του πρόχειρου που έφτιαξε το Kiosk Manager'
  # Γραμμές που τις ξέρει μόνο το Kiosk Manager: κρατά την κάρτα και τα τεμάχια που έβαλε, μόνο με την ίδια αξία
  $kk = { param($n, $t, $c) [pscustomobject]@{ Name = $n; Qty = 15; Total = [decimal]$t; Code = $c; Kiosk = $true; OldCosts = @([pscustomobject]@{ Name = 'ΝΕΡΟ 500ML'; Cost = 0.08 }) } }; $k1 = & $kk 'ΖΑΓΟΡΙ Τ.24' 31.5 '26-01-000158'; $k2 = & $kk 'ΑΛΛΟ' 5 'Ω-7'
  $okk = Match-Draft @((& $dr 'ΝΕΡΟ 500ML' '360' '31,50 €' '26-01-000158'), (& $dr 'ΓΑΛΑ' '10' '5,50 €' 'Α-1')) @($k1, (& $mk 'ΓΑΛΑ' 10 5.5 'Α-1'))
  Must (-not $okk -and $k1.Card -eq 'ΝΕΡΟ 500ML' -and $k1.Qty -eq 360 -and $k1.OldCost -eq 0.08 -and (Match-Draft @(, (& $dr 'ΚΑΤΙ' '1' '9,00 €' 'Ω-7')) @(, $k2)) -and -not $k2.Card) 'δέχεται τις κάρτες που ξέρει το ίδιο το Kiosk Manager'
  # Αρνητικό κέρδος: προτείνει τα τεμάχια και την τιμή της προηγούμενης φοράς
  $bl = [pscustomobject]@{ Total = 24.55; Before = [pscustomobject]@{ Name = 'MINI ΚΡΟΥΑΣΑΝ ΜΗΛΟ'; Qty = 117 } }; $br = { param($q, $sale) @{ 'Περιγραφή' = 'MINI ΚΡΟΥΑΣΑΝ ΜΗΛΟ'; 'Ποσότητα' = $q; 'Σύνολο' = '24,55 €'; 'Σύνολο με ΦΠΑ' = '27,74 €'; 'Λιανική' = $sale } }
  Must ((Before-Fix (& $br '5' '0,60 €') @(, $bl)) -match 'ποσότητα 117, τιμή μονάδας 0[.,]209829' -and -not (Before-Fix (& $br '117' '0,60 €') @(, $bl)) -and -not (Before-Fix (& $br '5' '0,10 €') @(, $bl))) 'αρνητικό κέρδος: θυμάται τα τεμάχια της προηγούμενης φοράς'
  Must ((Before-Qty (& $br '5' '0,60 €') @(, $bl)) -eq 117 -and -not (Before-Qty (& $br '117' '0,60 €') @(, $bl)) -and -not (Before-Qty (& $br '5' '9,00 €') @(, $bl))) 'διορθώνει τεμάχια μόνο σε αρνητικό κέρδος'
  $pc = { param($n, $l, $r) @{ Name = $n; L = $l; R = $r; T = 10; B = 34 } }; $ok3 = @((& $pc 'α/α' 0 60), (& $pc 'c1' 60 94), (& $pc 'c2' 94 128), (& $pc 'ΚΩΔ' 128 200), (& $pc 'Περιγραφή' 200 400))
  Must ((Pick-Edit $ok3).L -eq 60 -and -not (Pick-Edit @($ok3 | Select-Object -Skip 1)) -and -not (Pick-Edit @($ok3 | Where-Object { $_.Name -ne 'c1' })) -and -not (Pick-Edit @($ok3 | Where-Object { $_.Name -ne 'ΚΩΔ' }))) 'διόρθωση γραμμής: πατά μόνο το μολυβάκι, ποτέ το καλάθι'
  $vo = @((& $pc 'α/α' 13 89), (& $pc '' 88 147), (& $pc '' 145 189), (& $pc 'ΚΩΔ' 188 287)); Must ((Pick-Edit $vo).L -eq 88) 'διόρθωση γραμμής: οι στήλες της Βούλας, 30/12/2026'
  # Κάθε κατάστημα τον φάκελό του, και τα περασμένα που ανοίγει για να μάθει κωδικούς
  $k1 = Keep-Photo "$pf/a.jpg" 'ΚΥΛ. ΒΟΥΛΑΣ: 1/2.' "$root/foto"; $k2 = Keep-Photo "$pf/a.jpg" 'ΚΥΛ. ΒΟΥΛΑΣ: 1/2.' "$root/foto"
  Must ((Test-Path -LiteralPath $k1) -and $k1 -eq $k2 -and (Test-Path "$pf/a.jpg") -and (Split-Path (Split-Path (Split-Path $k1)) -Leaf) -eq 'ΚΥΛ. ΒΟΥΛΑΣ 1 2') 'η φωτογραφία αντιγράφεται στον φάκελο του καταστήματος'
  $dd = { param($m, $a, $st, $day) @{ Mark = $m; Afm = $a; State = $st; Type = '1.1'; Date = (Get-Date).Date.AddDays(-$day) } }; $pp = @((& $dd 'x' '1' 'ΛΕΙΠΕΙ' 0)); 1..10 | ForEach-Object { $pp += & $dd "a$_" '1' 'ΠΕΡΑΣΜΕΝΟ' $_; $pp += & $dd "b$_" '2' 'ΠΕΡΑΣΜΕΝΟ' $_ }; $got = Past-Docs $pp @('a1')
  Must ($got.Count -eq 11 -and $got[0].Mark -eq 'a2' -and $got[8].Mark -eq 'b1' -and (Past-Docs @((& $dd 'x' '1' 'ΛΕΙΠΕΙ' 0)) @()).Count -eq 0) 'μαθαίνει πρώτα τους προμηθευτές που λείπουν'
  # Αυτόματα κάθε 4 ώρες: τι θυμάται, πότε ξανακοιτά, και ποιες φωτογραφίες ανήκουν στο κατάστημα
  $au = Read-Auto $d2; Must ($au.On -and -not $au.Pass -and (Is-Due $au 'ΚΑΤ' (Get-Date))) 'αυτόματα: ξεκινά ενεργό'
  $au.On = $false; $au.Pass = $true; $au.Next['ΚΑΤ'] = (Get-Date).AddHours(4).Ticks; $au.Sent += 'a.jpg'; $au.Seen += 'z.jpg'; Save-Auto $d2 $au; $au = Read-Auto $d2; Save-Folder $d $pf ([DateTime]::UtcNow.AddDays(-1).Ticks)
  Must (-not $au.On -and $au.Pass -and -not (Is-Due $au 'ΚΑΤ' (Get-Date)) -and (Is-Due $au 'ΚΑΤ' (Get-Date).AddHours(5)) -and (Is-Due $au 'ΒΟΥΛΑ' (Get-Date)) -and $au.Seen[0] -eq 'z.jpg' -and @(New-Photos (Read-Folder $d) $au.Sent).Count -eq 1) 'αυτόματα: θυμάται ώρα, διακόπτη και φωτογραφίες'
  Must ((Has-TaxId "ΑΦΜ: 801 770 043" '801770043') -and (Has-TaxId 'AOM 801770048' '801770043') -and -not (Has-TaxId 'ΑΦΜ 094043325 τηλ 2108012345' '801770043') -and -not (Has-TaxId 'κάτι' '')) 'αυτόματα: βρίσκει το ΑΦΜ του καταστήματος'
  Must ((Retry-Hours 'Δεν ήρθε μπροστά το Kiosk Manager.' 1) -eq 1 -and (Retry-Hours 'x' 3) -eq 24 -and (Retry-Hours 'Αυτό το Kiosk Manager δεν έχει πλακίδιο myDATA.' 1) -eq 720) 'αυτόματα: μετά από αποτυχία ξαναδοκιμάζει σε μία ώρα'
  Must ((Idle-Seconds) -ge 0 -and (Screen-Locked) -in $true, $false) 'αυτόματα: βλέπει αν δουλεύει κάποιος'
  if (Ocr-Engine) {
    function Paper([string]$to, [string]$tax, [string]$turn) { $b = New-Object Drawing.Bitmap 1600, 1000; $g = [Drawing.Graphics]::FromImage($b); $g.Clear([Drawing.Color]::White); $k = 0; foreach ($t in 'INVOICE 1234', "VAT NUMBER $tax", 'WATER 500ML  24  12,00', 'TOTAL 13,56') { $g.DrawString($t, (New-Object Drawing.Font 'Arial', 40), [Drawing.Brushes]::Black, 80, (120 + 180 * $k)); $k++ }; $g.Dispose(); $b.RotateFlip($turn); $b.Save($to, [Drawing.Imaging.ImageFormat]::Jpeg); $b.Dispose() }
    $pd = (Get-Item $pf).FullName; Paper "$pd\p1.jpg" '801770043' 'RotateNoneFlipNone'; Paper "$pd\p2.jpg" '801770043' 'Rotate90FlipNone'; Paper "$pd\p3.jpg" '094043325' 'RotateNoneFlipNone'
    $shops = @(@{ Store = 'ΒΟΥΛΑ'; TaxId = '801770043' }, @{ Store = 'ΚΑΤ'; TaxId = '997788665' }); $w = Photo-Words "$pd\p1.jpg"
    Must ((Photo-Store "$pd\p1.jpg" $shops).Store -eq 'ΒΟΥΛΑ' -and (Photo-Store "$pd\p2.jpg" $shops).Store -eq 'ΒΟΥΛΑ' -and -not (Photo-Store "$pd\p3.jpg" $shops)) "αυτόματα: ξεχωρίζει τα τιμολόγια του καταστήματος μέσα στον υπολογιστή ($($w -replace "`n", ' | '))"
  } else { Write-Host 'ΠΡΟΣΟΧΗ: αυτά τα Windows δεν έχουν αναγνώριση κειμένου' }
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
  $end = (Get-Date -Year 2026 -Month 12 -Day 29).Date
  Must ((Start-Day $end '2026-11-28').ToString('dd/MM') -eq '28/11' -and (Start-Day $end '').ToString('dd/MM') -eq '14/11' -and (Start-Day $end '2026-01-01').ToString('dd/MM') -eq '14/11') 'myDATA: ξεκινά από την ημερομηνία του καταστήματος'
  $ln = @(@{ 'ονομασία' = 'Α'; 'καθ. αξία' = '1.044,80 €' }, @{ 'ονομασία' = 'Β'; 'καθ. αξία' = '14,24 €' }, @{ 'ονομασία' = ''; 'καθ. αξία' = '1.059,04 €' })
  Must ((Lines-Fit $ln ([decimal]1059.04)) -and -not (Lines-Fit $ln ([decimal]31.5)) -and -not (Lines-Fit @() ([decimal]0))) 'myDATA: δεν δέχεται είδη άλλου τιμολογίου'
  # myDATA: βρίσκει το κουμπί «λήψη» και όχι το Χ, και δέχεται μόνο το γνωστό μήνυμα
  function Ctl($cls, $t, $l, $tp, $r, $b) { return [pscustomobject]@{ Cls = $cls; Text = $t; L = $l; T = $tp; R = $r; B = $b; On = $true } }
  $form = @((Ctl 'x.SysDateTimePick32.y' '28/12/2026' 60 10 200 40), (Ctl 'x.SysDateTimePick32.y' '29/12/2026' 60 50 200 80), (Ctl 'x.BUTTON.y' '' 210 20 260 70), (Ctl 'x.BUTTON.y' '' 280 5 420 85), (Ctl 'x.BUTTON.y' 'τρέχουσα εγκατάσταση (branch)' 430 10 700 35), (Ctl 'x.BUTTON.y' '' 900 10 940 60))
  Must ((Fetch-Button $form).L -eq 280 -and $null -eq (Fetch-Button @($form | Where-Object { $_.L -ne 280 })) -and $null -eq (Fetch-Button @($form | Where-Object { $_.L -ne 430 }))) 'myDATA: βρίσκει τη λήψη ή δεν πατά τίποτα'
  Must ((Fetch-Count 'Βρέθηκαν 9 εγγραφές στο διάστημα από myDATA') -eq 9 -and (Fetch-Count 'Δεν βρέθηκαν εγγραφές') -eq 0 -and $null -eq (Fetch-Count 'Θέλετε να διαγραφούν 9 εγγραφές;')) 'myDATA: γνωστό μήνυμα λήψης'
  Must ((Card-Fits 'ΝΕΡΟ  500ml' @{ Name = 'ΝΕΡΟ 500ML'; Exact = $true }) -and -not (Card-Fits 'ΝΕΡΟ 500ML ΖΑΓΟΡΙ' @{ Name = 'ΝΕΡΟ 500ML'; Exact = $true }) -and (Card-Fits 'ΝΕΡΟ 500ML ΖΑΓΟΡΙ' @{ Name = 'ΝΕΡΟ 500ML' })) 'από φωτογραφία δέχεται μόνο την ίδια κάρτα'
  $tw = @(@{ 'Περιγραφή' = 'MONO CREAETINE WATER RASPBERRY 500ML'; 'Αποθήκη' = '-7,000'; 'Κωδικός τιμολόγιο' = ''; 'BARCODE' = '7350089438137' }, @{ 'Περιγραφή' = 'MONO RASPBERRY CREATINE WATER 500ML'; 'Αποθήκη' = '0,000'; 'Κωδικός τιμολόγιο' = '000MRCW'; 'BARCODE' = '7350089438137' }); $tl = @{ Name = 'MONO RASPBERRY CREATINE WATER 500ML'; Code = '000MRCW' }
  $t1 = Twin-Pick $tw $tl '7350089438137'; $t4 = Twin-Pick $tw $tl '111'; $tw[0]['Αποθήκη'] = '5,000'; $t2 = Twin-Pick $tw $tl '7350089438137'; $tl.Name = 'ΑΛΛΟ'; $t3 = Twin-Pick $tw $tl '7350089438137'; $tl.Code = 'X9'; $t5 = Twin-Pick $tw $tl '7350089438137'
  Must ($t1 -eq 0 -and $t2 -eq 1 -and $t3 -eq 1 -and $t4 -eq -1 -and $t5 -eq -1) 'δύο κάρτες με το ίδιο barcode: πρώτα αυτή που πουλάει, αλλιώς όνομα, αλλιώς κωδικός, αλλιώς δεν μαντεύει'
  # Επιλογή κάρτας: ανοίγουν τα αληθινά παράθυρα με ψεύτικο server, και πατιούνται όπως θα τα πατούσε ο χρήστης
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $blue = [Drawing.Color]::Blue
  $ast = [Management.Automation.Language.Parser]::ParseFile("$src/InvoicePass.ps1", [ref]$null, [ref]$null)
  foreach ($fn in $ast.FindAll({ $args[0] -is [Management.Automation.Language.FunctionDefinitionAst] }, $true)) { if ($fn.Name -in 'Font', 'Money', 'Photo-State', 'Card-Text', 'Choose-Card', 'Show-Photo', 'Ask-Item', 'Made-Items') { . ([scriptblock]::Create($fn.Extent.Text)) } }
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
        if ($script:chosen) { $script:seen += $lv.Items[0].SubItems[5].Text; $tick.Stop(); $main[0].Close() } else { $lv.Items[0].Selected = $true; $tick.Stop(); $tick.Start(); $null = $raise.Invoke($lv, @([EventArgs]::Empty)) }
      }
    } catch { $script:wrong = $_.Exception.Message; $tick.Stop(); foreach ($x in @([Windows.Forms.Application]::OpenForms)) { $x.Close() } }
  })
  $tick.Start(); Show-Photo '7'; $tick.Dispose()
  $sentBody = @($script:calls | Where-Object { $_[0] -like '*/choose' })[0]
  Must (-not $script:wrong -and $sentBody -and $sentBody[1] -match '"pieces":12' -and $sentBody[1] -match '"cardCode":"1003975"' -and $sentBody[1] -match '"line":0') "επιλογή κάρτας από το παράθυρο $($script:wrong)"
  Must ($script:seen.Count -ge 2 -and $script:seen[0] -eq 'ΚΡΙΤΣΙΝΙ ΤΥΡΙ' -and $script:seen[-1] -eq '✓ ΜΑΣΤΟΡΑΣ ΚΡΙΚΟΣ ΖΕΑΣ  200g') 'η επιλογή φαίνεται αμέσως στη λίστα'
  # Νέο είδος: το παράθυρο με την πρόταση, αλλαγή λιανικής και τιμή προσωπικού
  Must ((Staff-Price 1) -eq 0.95 -and (Staff-Price 1.3) -eq 1.25 -and (Staff-Price 2.5) -eq 2.4 -and (Staff-Price 3.7) -eq 3.5) 'τιμή προσωπικού 5% κάτω, στρογγυλή'
  Must ((Option-Index @('ΑΝΑΨΥΚΤΙΚΑ', 'ΦΑΓΩΣΙΜΑ') 'Φαγώσιμα') -eq 1 -and (Option-Index @('Α', 'Α') 'Α') -eq -1 -and (Vat-Index @('ΤΜΗΜΑ 1 (13%)', 'ΤΜΗΜΑ 2 (24%)', '0%') 13) -eq 0 -and (Vat-Index @('6,00', '13,00', '24,00') 13) -eq 1 -and (Vat-Index @('13%', '13 % Β') 13) -eq -1 -and (Vat-Index @('ΤΜΗΜΑ 13 (24%)') 13) -eq -1) 'διαλέγει μόνο βέβαιη επιλογή λίστας'
  $script:ticks = 0; $script:wrong = ''; $script:staff = ''; $tick = New-Object Windows.Forms.Timer; $tick.Interval = 300
  $tick.Add_Tick({
    try {
      $script:ticks++; if ($script:ticks -gt 40) { throw 'δεν έκλεισε το νέο είδος' }; $w = @(@([Windows.Forms.Application]::OpenForms) | Where-Object { $_.Text -like '*Νέο είδος*' }); if (-not $w.Count) { return }
      $box = @($w[0].Controls | Where-Object { $_ -is [Windows.Forms.TextBox] }); $list = @($w[0].Controls | Where-Object { $_ -is [Windows.Forms.ComboBox] }); $ok = @($w[0].Controls | Where-Object { $_.Text -eq 'Να ανοιχτεί' })[0]
      if ($script:ticks -eq 2) { $box[2].Focus() | Out-Null; $box[2].Text = '1,00'; $list[1].Focus() | Out-Null; $list[0].SelectedItem = 'ΨΙΛΙΚΑ'; $list[0].SelectedItem = 'ΦΑΓΩΣΙΜΑ'; $list[1].SelectedItem = 'ΣΝΑΚ'; $script:staff = $box[3].Text }
      if ($script:ticks -eq 4) { $box[3].Text = '0,95'; $ok.PerformClick() }
      if ($script:ticks -eq 5) { $script:low = @($w[0].Controls | Where-Object { $_.Text -like 'ΠΡΟΣΟΧΗ*' }).Count; $box[2].Text = '2,90'; $box[3].Text = '2,75'; $ok.PerformClick() }
    } catch { $script:wrong = $_.Exception.Message; $tick.Stop(); foreach ($x in @([Windows.Forms.Application]::OpenForms)) { $x.Close() } }
  })
  $tick.Start(); $new = Ask-Item ([pscustomobject]@{ line = 5; text = 'ΚΑΡΥΔΑ ΑΤΟΜΙΚΗ 110gr'; code = 'ΕΙΔΗ-1'; name = 'ΚΑΡΥΔΑ ΑΤΟΜΙΚΗ 110GR'; category = 'ΦΑΓΩΣΙΜΑ'; sub = 'ΓΛΥΚΑ'; vat = 13; cost = 1.2; markup = 107; sale = 2.9; staff = 2.75 }) @([pscustomobject]@{ category = 'ΦΑΓΩΣΙΜΑ'; subs = @('ΓΛΥΚΑ', 'ΣΝΑΚ') }, [pscustomobject]@{ category = 'ΨΙΛΙΚΑ'; subs = @('ΔΙΑΦΟΡΑ') }) '1 από 1'; $tick.Dispose()
  Must (-not $script:wrong -and $script:low -eq 1 -and $new.Name -eq 'ΚΑΡΥΔΑ ΑΤΟΜΙΚΗ 110GR' -and $new.Category -eq 'ΦΑΓΩΣΙΜΑ' -and $new.Sub -eq 'ΣΝΑΚ' -and $new.Sale -eq 2.9 -and $new.Staff -eq 2.75 -and $new.Vat -eq 13 -and $new.Line -eq 5 -and -not $new.Barcode) "νέο είδος: ο χρήστης βλέπει, αλλάζει και εγκρίνει $($script:wrong)"
  $new.PhotoId = 'p'; $made = Made-Items ([pscustomobject]@{ items = @([pscustomobject]@{ Name = $new.Name; Ok = $true; Barcode = '2000000012345' }, [pscustomobject]@{ Name = 'ΑΛΛΟ'; Ok = $false; Barcode = '' }) }) @{ Items = @($new) }
  Must ($made.Count -eq 1 -and $made[0].barcode -eq '2000000012345' -and $made[0].needsBarcode -and (Barcode-Text @([pscustomobject]@{ name = 'ΚΑΡΥΔΑ' })) -match '• ΚΑΡΥΔΑ') 'νέο είδος: μπαίνει στη λίστα που περιμένει barcode'
  # Ένα ψεύτικο «Νέο είδος» σε άλλο πρόγραμμα: το συμπληρώνει με ποντίκι και πληκτρολόγιο όπως στο Kiosk Manager
  $fake = Join-Path $root 'fake.ps1'; $got = Join-Path $root 'fake.json'
  [IO.File]::WriteAllText($fake, @'
param([string]$Out)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$f = New-Object Windows.Forms.Form; $f.Text = 'ΔΟΚΙΜΗ | Νέο είδος'; $f.ClientSize = New-Object Drawing.Size 1000, 560; $f.StartPosition = 'Manual'; $f.Location = New-Object Drawing.Point 10, 10; $c = @{}
function L($t, $x, $y) { $l = New-Object Windows.Forms.Label; $l.Text = $t; $l.SetBounds($x, $y, 120, 24); $f.Controls.Add($l) }
function E($k, $x, $y, $w) { L $k $x $y; $e = New-Object Windows.Forms.TextBox; $e.SetBounds($x + 124, $y, $w, 24); $c[$k] = $e; $f.Controls.Add($e) }
function B($k, $x, $y, $w, $items) { L $k $x $y; $e = New-Object Windows.Forms.ComboBox; $e.DropDownStyle = 'DropDownList'; $e.SetBounds($x + 124, $y, $w, 24); foreach ($i in $items) { $null = $e.Items.Add($i) }; $c[$k] = $e; $f.Controls.Add($e) }
$h = New-Object Windows.Forms.Label; $h.Text = 'Καταχώρηση νέου είδους'; $h.SetBounds(4, 4, 400, 24); $f.Controls.Add($h)
E 'Barcode:' 10 40 160; E 'Περιγραφή:' 10 80 330; E 'Τιμή αγοράς:' 10 240 90; E 'ΚΩΔ. τιμολογίου:' 500 200 200; E 'Τιμή λιανικής:' 500 280 90; E 'τιμή προσωπικού:' 500 320 90
B 'Κατηγορία:' 10 120 330 @('ΑΝΑΨΥΚΤΙΚΑ', 'ΦΑΓΩΣΙΜΑ', 'ΨΙΛΙΚΑ'); B 'Υποκατηγορία:' 500 120 200 @(); B 'Προμηθευτής:' 500 160 300 (@(1..60 | ForEach-Object { "ΠΡΟΜΗΘΕΥΤΗΣ $_" }) + 'BASHO  RENARD DEMO'); B 'Τμήμα ΦΠΑ:' 500 240 200 @('ΤΜΗΜΑ 1 (24%)', 'ΤΜΗΜΑ 2 (13%)')
$c['Κατηγορία:'].Add_SelectedIndexChanged({ $s = $c['Υποκατηγορία:']; $s.Items.Clear(); if ($c['Κατηγορία:'].Text -eq 'ΦΑΓΩΣΙΜΑ') { foreach ($i in 'ΓΛΥΚΑ', 'ΣΝΑΚ', 'ΣΟΚΟΛΑΤΕΣ') { $null = $s.Items.Add($i) } } })
$p = New-Object Windows.Forms.Button; $p.SetBounds(300, 38, 26, 26); $s1 = New-Object Windows.Forms.Button; $s1.SetBounds(334, 38, 70, 28); $s2 = New-Object Windows.Forms.Button; $s2.SetBounds(412, 38, 38, 28); $s1.Add_Click({ $c['Barcode:'].Text = '2000000012345' }); $f.Controls.AddRange(@($p, $s1, $s2))
$back = New-Object Windows.Forms.Button; $back.Text = 'Επιστροφή'; $back.SetBounds(10, 510, 120, 40); $back.Add_Click({ $f.Close() }); $ok = New-Object Windows.Forms.Button; $ok.Text = 'Καταχώρηση'; $ok.SetBounds(860, 510, 120, 40)
$ok.Add_Click({ $o = @{}; foreach ($k in $c.Keys) { $o[$k] = $c[$k].Text }; [IO.File]::WriteAllText($Out, ($o | ConvertTo-Json)); $f.Close() }); $f.Controls.AddRange(@($back, $ok)); $null = $f.ShowDialog()
'@, (New-Object Text.UTF8Encoding $true))
  function Fake-Add($it) {
    $pr = Start-Process powershell.exe -PassThru -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$fake`"", '-Out', "`"$got`""; $why = ''; $r = $null
    # Το αληθινό ψάχνει μόνο παράθυρα του Kiosk Manager
    function Fake-Window { for ($i = 0; $i -lt 80; $i++) { $w = @([IpWin2]::Tops() | Where-Object { [IpWin2]::Text($_) -like 'ΔΟΚΙΜΗ*| *Νέο είδος' }); if ($w.Count) { Start-Sleep -Milliseconds 800; return $w[0] }; Start-Sleep -Milliseconds 500 }; throw 'Δεν άνοιξε το ψεύτικο παράθυρο.' }
    function New-ItemWindow($main, [int]$procId) { $w = Fake-Window; $null = [IpWin2]::Front($w); return $w }
    try { $w0 = Fake-Window; $r = Add-Item $null ([int][IpWin2]::Pid($w0)) $it } catch { $why = $_.Exception.Message }
    $null = $pr.WaitForExit(8000); $open = -not $pr.HasExited; if ($open) { $pr.Kill() }; return @{ R = $r; Why = $why; Open = $open }
  }
  $ask = [pscustomobject]@{ Name = 'ΚΑΡΥΔΑ ΑΤΟΜΙΚΗ 110GR'; Category = 'ΦΑΓΩΣΙΜΑ'; Sub = 'ΣΝΑΚ'; Vat = 13; Cost = 1.2; Sale = 2.9; Staff = 2.75; Barcode = ''; Code = 'ΕΙΔΗ-00001171'; Supplier = 'BASHO RENARD DEMO' }
  $OutFile = Join-Path $root 'fake.txt'; $a = Fake-Add $ask; $o = $null; if (Test-Path $got) { $o = [IO.File]::ReadAllText($got) | ConvertFrom-Json; Remove-Item $got }
  Must ($o -and $a.R.Barcode -eq '2000000012345' -and $o.'Περιγραφή:' -eq 'ΚΑΡΥΔΑ ΑΤΟΜΙΚΗ 110GR' -and $o.'Υποκατηγορία:' -eq 'ΣΝΑΚ' -and $o.'Προμηθευτής:' -eq 'BASHO  RENARD DEMO' -and $o.'Τμήμα ΦΠΑ:' -eq 'ΤΜΗΜΑ 2 (13%)' -and $o.'ΚΩΔ. τιμολογίου:' -eq 'ΕΙΔΗ-00001171' -and $o.'Τιμή αγοράς:' -eq '1,2' -and $o.'Τιμή λιανικής:' -eq '2,9' -and $o.'τιμή προσωπικού:' -eq '2,75') "νέο είδος: γράφει όλη τη φόρμα και την αποθηκεύει $($a.Why)"
  $ask.Sub = 'ΔΕΝ ΥΠΑΡΧΕΙ'; $a = Fake-Add $ask
  Must ($a.Why -like 'ΑΚΥΡΟ:*Υποκατηγορία*' -and -not $a.Open -and -not (Test-Path $got)) "νέο είδος: σε ό,τι δεν βρίσκει, βγαίνει χωρίς να αποθηκεύσει $($a.Why)"
  Write-Host 'InvoicePass: όλα εντάξει'
} finally { if (-not $node.HasExited) { $node.Kill() }; Remove-Item Env:INVOICEPASS_TEST_SERVER, Env:INVOICEPASS_TEST_EXIT -ErrorAction SilentlyContinue }
