# InvoicePass - επικοινωνία με τον server και τοπικές ρυθμίσεις
$IpVersion = '1.30'
$IpServer = 'https://myworkstation-app.onrender.com/api/invoicepass'
if ($env:INVOICEPASS_TEST_SERVER) { $IpServer = $env:INVOICEPASS_TEST_SERVER }
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

function Call-Server([string]$path, $body, [string]$token, [string]$jsonFile = '') {
  $q = [Net.HttpWebRequest]([Net.WebRequest]::Create($IpServer + $path))
  $q.Method = 'POST'; $q.ContentType = 'application/json; charset=utf-8'; $q.Accept = 'application/json'; $q.Timeout = 60000; $q.AllowAutoRedirect = $false; $q.UserAgent = "InvoicePass/$IpVersion"
  if ($token) { $q.Headers['Authorization'] = "Bearer $token" }
  if ($jsonFile) { $bytes = [IO.File]::ReadAllBytes($jsonFile); $q.Timeout = 180000 } else { $bytes = [Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Depth 5 -Compress)) }
  $status = 0; $text = ''
  try {
    $q.ContentLength = $bytes.Length; $s = $q.GetRequestStream(); $s.Write($bytes, 0, $bytes.Length); $s.Close()
    $a = $q.GetResponse()
  } catch {
    $x = $_.Exception; while ($x -and $x -isnot [Net.WebException]) { $x = $x.InnerException }
    if (-not $x -or -not $x.Response) { return @{ Ok = $false; Status = 0; Error = 'Δεν υπάρχει σύνδεση με τον server. Έλεγξε το internet.' } }
    $a = $x.Response
  }
  try { $status = [int]$a.StatusCode; $rd = New-Object IO.StreamReader ($a.GetResponseStream(), [Text.Encoding]::UTF8); $text = $rd.ReadToEnd(); $rd.Close() } finally { $a.Close() }
  $data = $null; try { $data = $text | ConvertFrom-Json } catch { }
  if ($status -lt 200 -or $status -ge 300 -or $null -eq $data) {
    $e = 'Ο server δεν απάντησε σωστά. Θα ξαναπροσπαθήσω.'; if ($data -and $data.error) { $e = [string]$data.error }
    return @{ Ok = $false; Status = $status; Error = $e }
  }
  return @{ Ok = $true; Status = $status; Data = $data; Text = $text }
}

# Το κλειδί κρυπτογραφείται από τα Windows και διαβάζεται μόνο από τον ίδιο χρήστη στον ίδιο υπολογιστή
function Save-Config([string]$dir, [string]$token, [string]$name, [string]$store, [string]$regex) {
  $sec = ConvertTo-SecureString $token -AsPlainText -Force | ConvertFrom-SecureString
  [IO.File]::WriteAllText((Join-Path $dir 'rythmiseis.json'), (@{ Key = $sec; Name = $name; Store = $store; StoreRegex = $regex } | ConvertTo-Json), (New-Object Text.UTF8Encoding $false))
}
function Read-Config([string]$dir) {
  $f = Join-Path $dir 'rythmiseis.json'; if (-not (Test-Path $f)) { return $null }
  try {
    $c = [IO.File]::ReadAllText($f) | ConvertFrom-Json
    $p = [Runtime.InteropServices.Marshal]::SecureStringToBSTR((ConvertTo-SecureString $c.Key))
    try { $t = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($p) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p) }
    return @{ Token = $t; Name = $c.Name; Store = $c.Store; StoreRegex = $c.StoreRegex; Dir = $dir; Batch = $null; Read = $null; Dear = @(); Last = ''; Note = ''; TaxId = ''; Central = $false }
  } catch { return $null }
}
# Κάθε κατάστημα έχει δικό του κλειδί και δικό του φάκελο. Το πρώτο μένει στον κεντρικό, τα υπόλοιπα στο katastimata.
function Read-Stores([string]$dir) {
  $dirs = @($dir); $more = Join-Path $dir 'katastimata'
  if (Test-Path $more) { $dirs += @(Get-ChildItem $more -Directory | Sort-Object { [int]($_.Name -replace '\D', '0') } | ForEach-Object { $_.FullName }) }
  return , @($dirs | ForEach-Object { Read-Config $_ } | Where-Object { $_ })
}
function New-StoreDir([string]$dir) {
  if (-not (Test-Path (Join-Path $dir 'rythmiseis.json'))) { return $dir }
  $more = Join-Path $dir 'katastimata'; $i = 2; while (Test-Path (Join-Path $more "$i")) { $i++ }
  $d = Join-Path $more "$i"; $null = New-Item -ItemType Directory -Force $d; return $d
}
# Τα ονόματα των ανοιχτών Kiosk Manager, όπως γράφονται στην αρχή του τίτλου τους
function Kiosk-Name([string]$title) { if ($title -match '^\s*([^|]+?)\s*\|.*BackOffice.*\|\s*Kiosk Manager\s*$') { return $Matches[1] }; return '' }
function Open-Kiosks { return , @(Get-Process -Name 'kioskmanager.rep*' -ErrorAction SilentlyContinue | ForEach-Object { Kiosk-Name $_.MainWindowTitle } | Where-Object { $_ } | Sort-Object -Unique) }
function Exact([string]$name) { return '^' + [regex]::Escape($name) + '$' }
# Αποθηκεύει την παρτίδα όπως τη θέλει το perasma.ps1
function Save-Batch([string]$dir, $batch, [string]$regex, [string]$store) {
  $name = 'partida-' + (([string]$batch.batchId) -replace '[^A-Za-z0-9-]', '') + '.json'
  $o = [ordered]@{ Store = $store; StoreRegex = $regex; Fix = @($batch.Fix); Invoices = @($batch.Invoices) }
  [IO.File]::WriteAllText((Join-Path $dir $name), ($o | ConvertTo-Json -Depth 8), (New-Object Text.UTF8Encoding $false))
  return $name
}
# Αποτελέσματα που δεν στάλθηκαν (π.χ. κόπηκε το internet): μένουν σε αρχείο και ξαναστέλνονται
function Save-Result([string]$dir, [string]$id, [int]$done, [string]$log) {
  if ($log.Length -gt 390000) { $log = $log.Substring($log.Length - 390000) }
  [IO.File]::WriteAllText((Join-Path $dir "apostoli-$($id -replace '[^A-Za-z0-9-]', '').json"), (@{ id = $id; done = $done; log = $log } | ConvertTo-Json), (New-Object Text.UTF8Encoding $false))
}
function Send-Results([string]$dir, [string]$token) {
  $bad = ''
  foreach ($f in @(Get-ChildItem $dir -Filter 'apostoli-*.json')) {
    $x = [IO.File]::ReadAllText($f.FullName) | ConvertFrom-Json
    $r = Call-Server "/device/batches/$($x.id)/result" @{ done = [int]$x.done; log = [string]$x.log } $token
    if ($r.Ok -or $r.Status -eq 409) { Remove-Item $f.FullName } else { $bad = $r.Error }
  }
  # Στοιχεία από το Kiosk Manager που δεν στάλθηκαν ακόμα
  foreach ($f in @(Get-ChildItem $dir -Filter 'stoixeia-*.json')) {
    $r = Call-Server "/device/reads/$($f.BaseName -replace '^stoixeia-', '')/result" $null $token $f.FullName
    if ($r.Ok -or $r.Status -in 400, 409, 413) { Remove-Item $f.FullName }
    if (-not $r.Ok) { $bad = $r.Error }
  }
  # Νέα είδη που άνοιξαν και δεν το έμαθε ακόμα ο server
  foreach ($f in @(Get-ChildItem $dir -Filter 'neaeidi-*.json')) {
    $r = Call-Server '/device/created' $null $token $f.FullName
    if ($r.Ok -or $r.Status -eq 400) { Remove-Item $f.FullName }
    if (-not $r.Ok) { $bad = $r.Error }
  }
  foreach ($f in @(Get-ChildItem $dir -Filter 'allages-*.json')) {
    $r = Call-Server '/device/prices' $null $token $f.FullName
    if ($r.Ok -or $r.Status -eq 400) { Remove-Item $f.FullName }
    if (-not $r.Ok) { $bad = $r.Error }
  }
  return $bad
}
# --- Είδη που ακρίβυναν: μένουν στο akrivynan.json μέχρι να αποφασίσει ο χρήστης ---
function Read-Dear([string]$dir) {
  $f = Join-Path $dir 'akrivynan.json'; if (-not (Test-Path $f)) { return , @() }
  try { return , @(([IO.File]::ReadAllText($f) | ConvertFrom-Json).items | Where-Object { $_ }) } catch { return , @() }
}
function Save-Dear([string]$dir, $items) {
  $f = Join-Path $dir 'akrivynan.json'; [IO.File]::WriteAllText("$f.neo", (@{ items = @($items) } | ConvertTo-Json -Depth 4), (New-Object Text.UTF8Encoding $false)); Move-Item "$f.neo" $f -Force
}
# Αν το είδος περιμένει ήδη, κρατά την παλιότερη τιμή αγοράς και ανανεώνει τα υπόλοιπα
function Merge-Dear($have, $new) {
  $out = [ordered]@{}; foreach ($x in @($have)) { $out[[string]$x.Name] = $x }
  foreach ($x in @($new)) {
    if (-not $x -or -not $x.Name -or -not ([decimal]$x.Sale -gt 0)) { continue }
    if ($x.Want) { $out[[string]$x.Name] = [pscustomobject]@{ Name = [string]$x.Name; Old = [double]$x.Old; New = [double]$x.New; Sale = [double]$x.Sale; Want = [double]$x.Want; Vat = [double]$x.Vat; From = [string]$x.From }; continue }
    $old = [double]$x.Old; if ($out.Contains([string]$x.Name)) { $old = [double]$out[[string]$x.Name].Old }
    if ([double]$x.New -le $old) { $out.Remove([string]$x.Name); continue }
    $out[[string]$x.Name] = [pscustomobject]@{ Name = [string]$x.Name; Old = $old; New = [double]$x.New; Sale = [double]$x.Sale; Vat = [double]$x.Vat; From = [string]$x.From }
  }
  return , @($out.Values)
}
# Ό,τι είχε ακριβύνει πριν από αυτή την έκδοση, από τις αναφορές που υπάρχουν στον φάκελο
function Dear-FromLog([string]$text) {
  $n = { param($t) [double]::Parse($t.Replace(',', '.'), [Globalization.CultureInfo]::InvariantCulture) }; $out = @(); $from = ''
  foreach ($l in ($text -split "`r?`n")) {
    if ($l -match '^== (.+?), [\d,]+ €$') { $from = $Matches[1] }
    if ($l -match '^\s+ΑΚΡΙΒΥΝΕ: (.+): αγορά ([\d,]+) -> ([\d,]+) € .*\| λιανική ([\d,]+) €, κέρδος -?\d+% -> (-?\d+)%') {
      $new = & $n $Matches[3]; $sale = & $n $Matches[4]; $vat = 0.13; if ([Math]::Abs($sale / ($new * (1 + [int]$Matches[5] / 100)) - 1.24) -lt 0.03) { $vat = 0.24 }
      $out += [pscustomobject]@{ Name = $Matches[1]; Old = (& $n $Matches[2]); New = $new; Sale = $sale; Vat = $vat; From = $from }
    }
  }
  return , @($out)
}
# Λιανική που κρατά το ίδιο ποσοστό κέρδους, προς τα πάνω στα 10 λεπτά
function Same-Profit($x) { if ($x.Want) { return [decimal]$x.Want }; return [Math]::Ceiling([Math]::Round([decimal]$x.Sale * [decimal]$x.New / [decimal]$x.Old * 10, 4)) / 10 }
function Profit($x, [double]$sale) { return [int][Math]::Round(($sale / (1 + [double]$x.Vat) / [double]$x.New - 1) * 100) }
# Τιμή όπως τη γράφει ο χρήστης: 5,3 ή 5.30. Κενό αν δεν είναι τιμή.
function Read-Money([string]$t) {
  $t = ($t -replace '[€\s]', '').Replace(',', '.'); if ($t -notmatch '^\d{1,4}(\.\d{1,2})?$') { return $null }
  $v = [decimal]::Parse($t, [Globalization.CultureInfo]::InvariantCulture); if ($v -le 0) { return $null }; return $v
}
# Λιανικές που άλλαξαν μια μέρα, από τις αναφορές του φακέλου. Αν ένα είδος άλλαξε δύο φορές: η πρώτη παλιά και η τελευταία νέα τιμή.
function Changed-On([string]$dir, [DateTime]$day) {
  $out = [ordered]@{}
  foreach ($f in @(Get-ChildItem $dir -Filter 'apotelesma-times-*.txt' | Where-Object { $_.LastWriteTime.Date -eq $day.Date } | Sort-Object LastWriteTime)) {
    foreach ($l in ([IO.File]::ReadAllText($f.FullName) -split "`r?`n")) {
      if ($l -notmatch '^ΑΛΛΑΞΕ: (.+): ([\d,]+) -> ([\d,]+) €$') { continue }
      $name = $Matches[1]; $a = Read-Money $Matches[2]; $b = Read-Money $Matches[3]
      if ($out.Contains($name)) { $out[$name].New = $b } else { $out[$name] = @{ Name = $name; Old = $a; New = $b } }
    }
  }
  return , @($out.Values | Where-Object { $_.Old -ne $_.New })
}
# Το μήνυμα που αντιγράφει ο χρήστης για την ομαδική του καταστήματος
function Group-Text($rows) {
  $e = { param($v) ([decimal]$v).ToString('N2', [Globalization.CultureInfo]::GetCultureInfo('el-GR')) }
  $top = "Άλλαξαν οι τιμές σε $(@($rows).Count) είδη:"; if (@($rows).Count -eq 1) { $top = 'Άλλαξε η τιμή σε 1 είδος:' }
  $list = @($rows | ForEach-Object { "• $($_.Name): $(& $e $_.Old) → $(& $e $_.New) €" }) -join "`r`n"
  $hi = 'Καλημέρα'; if ((Get-Date).Hour -ge 13) { $hi = 'Καλησπέρα' }
  return "$hi σε όλους!`r`n$top`r`n`r`n$list`r`n`r`nΣτο Kiosk Manager έχουν ήδη αλλάξει. Παρακαλώ αλλάξτε και τα καρτελάκια στα ράφια και γράψτε εδώ «έγινε» μόλις τελειώσετε, για να μη βλέπει ο πελάτης άλλη τιμή. Ευχαριστώ!"
}
# Το μήνυμα για τα είδη που άνοιξαν χωρίς το κανονικό τους barcode
function Barcode-Text($rows) {
  $list = @($rows | ForEach-Object { "• $($_.name)" }) -join "`r`n"; $hi = 'Καλημέρα'; if ((Get-Date).Hour -ge 13) { $hi = 'Καλησπέρα' }
  $top = "Ανοίξαμε $(@($rows).Count) νέα είδη και τους λείπει το barcode της συσκευασίας:"; if (@($rows).Count -eq 1) { $top = 'Ανοίξαμε 1 νέο είδος και του λείπει το barcode της συσκευασίας:' }
  return "$hi σε όλους!`r`n$top`r`n`r`n$list`r`n`r`nΠαρακαλώ προσθέστε το barcode στην κάρτα του είδους στο Kiosk Manager και γράψτε εδώ «έγινε» μόλις τελειώσετε. Ευχαριστώ!"
}
# Τιμή προσωπικού: 5% κάτω από τη λιανική, στρογγυλή στα 5 λεπτά
function Staff-Price([decimal]$sale) { return [Math]::Round([Math]::Round($sale * [decimal]0.95, 4) / [decimal]0.05, 0, [MidpointRounding]::AwayFromZero) * [decimal]0.05 }
# --- Φωτογραφίες τιμολογίων ---
# Μικραίνει τη φωτογραφία και τη γυρίζει όρθια, όπως την είχε το κινητό. Επιστρέφει JPEG σε base64.
function Photo-Text([string]$path) {
  Add-Type -AssemblyName System.Drawing
  $ms = New-Object IO.MemoryStream (, [IO.File]::ReadAllBytes($path)); $img = $null; $bmp = $null
  try {
    $img = [Drawing.Image]::FromStream($ms)
    if ($img.PropertyIdList -contains 274) { switch ([int]$img.GetPropertyItem(274).Value[0]) { 3 { $img.RotateFlip('Rotate180FlipNone') } 6 { $img.RotateFlip('Rotate90FlipNone') } 8 { $img.RotateFlip('Rotate270FlipNone') } } }
    $k = [Math]::Min(1.0, 2400 / [Math]::Max($img.Width, $img.Height)); $bmp = New-Object Drawing.Bitmap ([int]($img.Width * $k)), ([int]($img.Height * $k))
    $g = [Drawing.Graphics]::FromImage($bmp); $g.Clear([Drawing.Color]::White); $g.InterpolationMode = 'HighQualityBicubic'; $g.DrawImage($img, 0, 0, $bmp.Width, $bmp.Height); $g.Dispose()
    $enc = @([Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' })[0]; $p = New-Object Drawing.Imaging.EncoderParameters 1; $p.Param[0] = New-Object Drawing.Imaging.EncoderParameter ([Drawing.Imaging.Encoder]::Quality, [long]85)
    $o = New-Object IO.MemoryStream; $bmp.Save($o, $enc, $p); return [Convert]::ToBase64String($o.ToArray())
  } finally { if ($bmp) { $bmp.Dispose() }; if ($img) { $img.Dispose() }; $ms.Dispose() }
}
# Ο φάκελος όπου το Viber αποθηκεύει τις φωτογραφίες. Ό,τι έδειξε ήδη δεν το ξαναδείχνει.
function Read-Folder([string]$dir) {
  $f = Join-Path $dir 'fakelos-foto.json'; if (-not (Test-Path $f)) { return $null }
  try { $x = [IO.File]::ReadAllText($f) | ConvertFrom-Json; return @{ Path = [string]$x.Path; Since = [long]$x.Since } } catch { return $null }
}
function Save-Folder([string]$dir, [string]$path, [long]$since) { [IO.File]::WriteAllText((Join-Path $dir 'fakelos-foto.json'), (@{ Path = $path; Since = $since } | ConvertTo-Json), (New-Object Text.UTF8Encoding $false)) }
function New-Photos($folder, $sent = @()) {
  if (-not $folder -or -not (Test-Path -LiteralPath $folder.Path)) { return , @() }
  return , @(Get-ChildItem -LiteralPath $folder.Path -File | Where-Object { $_.Extension -match '^\.(jpe?g|png)$' -and $_.Length -gt 30000 -and $_.CreationTimeUtc.Ticks -gt $folder.Since -and $sent -notcontains $_.Name } | Sort-Object CreationTimeUtc -Descending | Select-Object -First 60)
}
# Αντίγραφο της φωτογραφίας στον φάκελο του καταστήματός της, ανά μήνα. Το Viber τα κατεβάζει όλα μαζί σε έναν. Το αρχικό δεν πειράζεται.
function Photo-Root { return (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'InvoicePass Φωτογραφίες') }
function Keep-Photo([string]$path, [string]$store, [string]$root = (Photo-Root)) {
  $name = (($store -replace '[\\/:*?"<>|]', ' ') -replace '\s+', ' ').Trim(' ', '.'); if (-not $name) { return $null }
  $x = Get-Item -LiteralPath $path; $to = Join-Path (Join-Path $root $name) $x.CreationTime.ToString('yyyy-MM'); $null = New-Item -ItemType Directory -Force $to
  $file = Join-Path $to $x.Name; if (-not (Test-Path -LiteralPath $file)) { Copy-Item -LiteralPath $path -Destination $file }; return $file
}
# --- Αυτόματα κάθε 4 ώρες ---
# On: ο διακόπτης. Next: πότε ξαναδιαβάζει το myDATA κάθε κατάστημα. Sent και Seen: φωτογραφίες του Viber που στάλθηκαν ή που δεν είναι τιμολόγια των καταστημάτων.
function Unit-Price([decimal]$v) { return $v.ToString($(if ($v -lt 1) { '0.0000' } else { '0.00##' }), [Globalization.CultureInfo]::GetCultureInfo('el-GR')) }
function Read-Auto([string]$dir) {
  $o = @{ On = $true; Pass = $false; Next = @{}; Sent = @(); Seen = @() }; $f = Join-Path $dir 'aftomata.json'; if (-not (Test-Path $f)) { return $o }
  try { $x = [IO.File]::ReadAllText($f) | ConvertFrom-Json; $o.On = [bool]$x.On; $o.Pass = [bool]$x.Pass; $o.Sent = @($x.Sent | Where-Object { $_ }); $o.Seen = @($x.Seen | Where-Object { $_ }); foreach ($k in $x.Next.PSObject.Properties) { $o.Next[$k.Name] = [long]$k.Value } } catch { }
  return $o
}
function Save-Auto([string]$dir, $a) {
  $f = Join-Path $dir 'aftomata.json'; $o = @{ On = [bool]$a.On; Pass = [bool]$a.Pass; Next = $a.Next; Sent = @($a.Sent | Select-Object -Last 500); Seen = @($a.Seen | Select-Object -Last 1000) }
  [IO.File]::WriteAllText("$f.neo", ($o | ConvertTo-Json -Depth 3), (New-Object Text.UTF8Encoding $false)); Move-Item "$f.neo" $f -Force
}
# Σε πόσες ώρες ξαναδοκιμάζει ένα διάβασμα που απέτυχε
function Retry-Hours([string]$why, [int]$fails) { if ($why -match 'δεν έχει πλακίδιο myDATA') { return 720 }; if ($fails -ge 3) { return 24 }; return 1 }
function Is-Due($a, [string]$key, [DateTime]$now) { return (-not $a.Next.ContainsKey($key) -or $a.Next[$key] -le $now.Ticks) }
# Πόσα δευτερόλεπτα δεν άγγιξε κανείς ποντίκι ή πληκτρολόγιο
function Idle-Seconds {
  if (-not ('IpIdle' -as [type])) { Add-Type 'using System; using System.Runtime.InteropServices; public static class IpIdle { struct I { public uint S; public uint T; } [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref I i); public static int Seconds() { var i = new I(); i.S = 8; if (!GetLastInputInfo(ref i)) return 0; return (int)(unchecked((uint)Environment.TickCount - i.T) / 1000); } }' }
  return [IpIdle]::Seconds()
}
function Screen-Locked { $me = [Diagnostics.Process]::GetCurrentProcess().SessionId; return [bool]@(Get-Process -Name 'LogonUI' -ErrorAction SilentlyContinue | Where-Object { $_.SessionId -eq $me }).Count }
# Γράφει η φωτογραφία αυτό το ΑΦΜ; Δέχεται κενά ανάμεσα στα ψηφία, και ένα λάθος ψηφίο μόνο σε καθαρό εννιαψήφιο.
function Has-TaxId([string]$text, [string]$tax) {
  if ($tax -notmatch '^\d{9}$') { return $false }
  foreach ($l in ($text -split "`r?`n")) {
    if (($l -replace '[\s.\-]', '').Contains($tax)) { return $true }
    foreach ($m in [regex]::Matches($l, '(?<!\d)\d{9}(?!\d)')) { $bad = 0; for ($i = 0; $i -lt 9; $i++) { if ($m.Value[$i] -ne $tax[$i]) { $bad++ } }; if ($bad -le 1) { return $true } }
  }
  return $false
}
# Διαβάζει τα γράμματα της φωτογραφίας με τα ίδια τα Windows, μέσα στον υπολογιστή. Δεν στέλνει τίποτα πουθενά.
$IpOcr = @{ Tried = $false; Engine = $null; Wait = $null }
function Ocr-Engine {
  if ($IpOcr.Tried) { return $IpOcr.Engine }; $IpOcr.Tried = $true
  try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $IpOcr.Wait = @([WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
    foreach ($n in 'Storage.StorageFile', 'Storage.FileAccessMode', 'Storage.Streams.IRandomAccessStream', 'Graphics.Imaging.BitmapDecoder', 'Graphics.Imaging.BitmapTransform', 'Graphics.Imaging.SoftwareBitmap', 'Graphics.Imaging.BitmapRotation', 'Graphics.Imaging.BitmapInterpolationMode', 'Graphics.Imaging.BitmapPixelFormat', 'Graphics.Imaging.BitmapAlphaMode', 'Graphics.Imaging.ExifOrientationMode', 'Graphics.Imaging.ColorManagementMode', 'Media.Ocr.OcrResult', 'Media.Ocr.OcrEngine') { $null = [Type]::GetType("Windows.$n, Windows, ContentType=WindowsRuntime", $true) }
    $IpOcr.Engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
    if (-not $IpOcr.Engine) { $l = @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages)[0]; if ($l) { $IpOcr.Engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($l) } }
  } catch { $IpOcr.Engine = $null }
  return $IpOcr.Engine
}
function Await-It($op, [type]$t) { $k = $IpOcr.Wait.MakeGenericMethod($t).Invoke($null, @($op)); if (-not $k.Wait(30000)) { throw 'Άργησε το διάβασμα.' }; return $k.Result }
function Photo-Words([string]$path, [string]$turn = 'None') {
  $file = Await-It ([Windows.Storage.StorageFile]::GetFileFromPathAsync($path)) ([Windows.Storage.StorageFile]); $st = Await-It ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  try {
    $d = Await-It ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($st)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $k = [Math]::Min(1.0, [Math]::Min(2600, [int][Windows.Media.Ocr.OcrEngine]::MaxImageDimension) / [Math]::Max($d.PixelWidth, $d.PixelHeight)); $x = [Windows.Graphics.Imaging.BitmapTransform]::new()
    $x.ScaledWidth = [uint32][Math]::Floor($d.PixelWidth * $k); $x.ScaledHeight = [uint32][Math]::Floor($d.PixelHeight * $k); $x.InterpolationMode = [Windows.Graphics.Imaging.BitmapInterpolationMode]::Fant; $x.Rotation = [Windows.Graphics.Imaging.BitmapRotation]::$turn
    $b = Await-It ($d.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied, $x, [Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation, [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
    try { return (@((Await-It ((Ocr-Engine).RecognizeAsync($b)) ([Windows.Media.Ocr.OcrResult])).Lines | ForEach-Object { $_.Text }) -join "`n") } finally { $b.Dispose() }
  } finally { $st.Dispose() }
}
# Σε ποιο κατάστημα ανήκει η φωτογραφία: το μοναδικό που το ΑΦΜ του είναι τυπωμένο. Δοκιμάζει και πλάγια, γιατί πολλές βγαίνουν γυρισμένες.
function Photo-Store([string]$path, $stores) {
  foreach ($turn in 'None', 'Clockwise90Degrees', 'Clockwise270Degrees', 'Clockwise180Degrees') {
    $t = Photo-Words $path $turn; $hit = @($stores | Where-Object { Has-TaxId $t ([string]$_.TaxId) })
    if ($hit.Count -eq 1) { return $hit[0] }; if ($hit.Count) { return $null }
  }
  return $null
}
# From και Have: από ποια μέρα ξεκινά το κατάστημα, και ποια τιμολόγια του myDATA έχουν ήδη διαβαστεί και δεν χρειάζεται να ανοίξουν πάλι
function Save-ReadAsk([string]$dir, $read, [string]$regex, [string]$from = '', $have = @()) {
  $id = ([string]$read.readId) -replace '[^A-Za-z0-9-]', ''; $name = "diavasma-$id.json"
  [IO.File]::WriteAllText((Join-Path $dir $name), (@{ Id = $id; What = [string]$read.what; StoreRegex = $regex; From = $from; Have = @($have) } | ConvertTo-Json), (New-Object Text.UTF8Encoding $false))
  return $name
}

# --- Αυτόματη ενημέρωση ---
# Ο server δίνει τα αρχεία μόνο σε συνδεδεμένο υπολογιστή. Ελέγχονται πριν μπουν, η προηγούμενη έκδοση μένει στον φάκελο prin
# και το ekkinisi.ps1 την επαναφέρει αν η νέα δεν ανοίξει σωστά.
$IpParts = @('InvoicePass.ps1', 'perasma.ps1', 'syndesi.ps1')
function Newer([string]$a, [string]$b) { return $a -match '^\d{1,4}\.\d{1,4}$' -and $b -match '^\d{1,4}\.\d{1,4}$' -and [version]$a -gt [version]$b }
function Hash-Of([byte[]]$b) { $h = [Security.Cryptography.SHA256]::Create(); try { return ([BitConverter]::ToString($h.ComputeHash($b)) -replace '-', '').ToLowerInvariant() } finally { $h.Dispose() } }
# Επιστρέφει κενό αν μπήκε η νέα έκδοση, αλλιώς τον λόγο που δεν μπήκε
function Install-Update([string]$dir, [string]$token, [string]$latest) {
  if (-not (Newer $latest $IpVersion)) { return 'δεν υπάρχει νεότερη' }
  $badFile = Join-Path $dir 'kaki-ekdosi.txt'
  if ((Test-Path $badFile) -and ([IO.File]::ReadAllText($badFile)).Trim() -eq $latest) { return "η έκδοση $latest δεν άνοιξε σωστά την προηγούμενη φορά" }
  # Χωρίς το ekkinisi.ps1 δεν υπάρχει επαναφορά, οπότε δεν ενημερώνεται
  if (-not (Test-Path (Join-Path $dir 'ekkinisi.ps1'))) { return 'λείπει το αρχείο εκκίνησης' }
  $r = Call-Server '/device/update' @{ version = $IpVersion } $token
  if (-not $r.Ok) { return $r.Error }
  if ([string]$r.Data.version -ne $latest) { return 'ο server έδωσε άλλη έκδοση' }
  $files = @($r.Data.files)
  if ((@($files | ForEach-Object { [string]$_.name } | Sort-Object) -join '|') -ne ($IpParts -join '|')) { return 'δεν ήρθαν τα σωστά αρχεία' }
  $new = Join-Path $dir 'nea'; $old = Join-Path $dir 'prin'
  foreach ($d in $new, $old) { if (Test-Path $d) { Remove-Item $d -Recurse -Force }; $null = New-Item -ItemType Directory $d }
  foreach ($f in $files) {
    $b = [Convert]::FromBase64String([string]$f.content)
    if ((Hash-Of $b) -ne [string]$f.sha256) { return "το $($f.name) δεν κατέβηκε σωστά" }
    $p = Join-Path $new $f.name; [IO.File]::WriteAllBytes($p, $b)
    $t = $null; $e = $null; $null = [Management.Automation.Language.Parser]::ParseFile($p, [ref]$t, [ref]$e)
    if (@($e).Count) { return "το $($f.name) έχει λάθος" }
  }
  foreach ($n in $IpParts) { Copy-Item (Join-Path $dir $n) $old -Force }
  # Tries=3 όσο αντιγράφονται τα αρχεία: αν κοπεί στη μέση, η επόμενη εκκίνηση γυρίζει στην προηγούμενη
  $flag = Join-Path $dir 'enimerosi.json'
  [IO.File]::WriteAllText($flag, (@{ Version = $latest; Tries = 3 } | ConvertTo-Json))
  foreach ($n in $IpParts) { Copy-Item (Join-Path $new $n) $dir -Force }
  [IO.File]::WriteAllText($flag, (@{ Version = $latest; Tries = 0 } | ConvertTo-Json))
  Remove-Item $new -Recurse -Force
  return ''
}
function Confirm-Update([string]$dir) { $flag = Join-Path $dir 'enimerosi.json'; if (Test-Path $flag) { Remove-Item $flag -Force } }
