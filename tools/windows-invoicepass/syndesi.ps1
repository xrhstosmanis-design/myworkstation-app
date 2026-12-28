# InvoicePass - επικοινωνία με τον server και τοπικές ρυθμίσεις
$IpVersion = '1.4'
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
function Save-Config([string]$dir, [string]$token, [string]$name, [string]$store) {
  $sec = ConvertTo-SecureString $token -AsPlainText -Force | ConvertFrom-SecureString
  [IO.File]::WriteAllText((Join-Path $dir 'rythmiseis.json'), (@{ Key = $sec; Name = $name; Store = $store; StoreRegex = '^[KΚ][AΑ][TΤ]$' } | ConvertTo-Json), (New-Object Text.UTF8Encoding $false))
}
function Read-Config([string]$dir) {
  $f = Join-Path $dir 'rythmiseis.json'; if (-not (Test-Path $f)) { return $null }
  try {
    $c = [IO.File]::ReadAllText($f) | ConvertFrom-Json
    $p = [Runtime.InteropServices.Marshal]::SecureStringToBSTR((ConvertTo-SecureString $c.Key))
    try { $t = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($p) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p) }
    return @{ Token = $t; Name = $c.Name; Store = $c.Store; StoreRegex = $c.StoreRegex }
  } catch { return $null }
}
# Αποθηκεύει την παρτίδα όπως τη θέλει το perasma.ps1
function Save-Batch([string]$dir, $batch, [string]$regex) {
  $name = 'partida-' + (([string]$batch.batchId) -replace '[^A-Za-z0-9-]', '') + '.json'
  $o = [ordered]@{ StoreRegex = $regex; Fix = @($batch.Fix); Invoices = @($batch.Invoices) }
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
  return $bad
}
function Save-ReadAsk([string]$dir, $read, [string]$regex) {
  $id = ([string]$read.readId) -replace '[^A-Za-z0-9-]', ''; $name = "diavasma-$id.json"
  [IO.File]::WriteAllText((Join-Path $dir $name), (@{ Id = $id; What = [string]$read.what; StoreRegex = $regex } | ConvertTo-Json), (New-Object Text.UTF8Encoding $false))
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
