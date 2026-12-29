# InvoicePass - το παράθυρο του καταστήματος. Το ανοίγει το ekkinisi.ps1.
# Κωδικοί εξόδου: 42 = μπήκε νέα έκδοση, ξανάνοιξέ με. 43 = η νέα έκδοση δεν δουλεύει, γύρισε στην προηγούμενη.
param([switch]$Quiet)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, Microsoft.VisualBasic
[Windows.Forms.Application]::EnableVisualStyles()
. (Join-Path $PSScriptRoot 'syndesi.ps1')
$Dir = $PSScriptRoot
$first = $false; $mutex = New-Object Threading.Mutex ($true, 'Local\InvoicePass', [ref]$first)
if (-not $first) { $null = [Windows.Forms.MessageBox]::Show('Το InvoicePass τρέχει ήδη. Θα το βρεις κάτω δεξιά, δίπλα στην ώρα.', 'InvoicePass'); exit }

$blue = [Drawing.Color]::FromArgb(33, 114, 196)
function Font([float]$size, [string]$style = 'Regular') { New-Object Drawing.Font ('Segoe UI', $size, [Drawing.FontStyle]$style) }
$f = New-Object Windows.Forms.Form
$f.Text = 'InvoicePass'; $f.ClientSize = New-Object Drawing.Size 760, 500; $f.StartPosition = 'CenterScreen'; $f.FormBorderStyle = 'FixedSingle'; $f.MaximizeBox = $false; $f.BackColor = 'White'; $f.AutoScaleMode = 'Dpi'
$head = New-Object Windows.Forms.Label; $head.Dock = 'Top'; $head.Height = 54; $head.BackColor = $blue; $head.ForeColor = 'White'; $head.Font = Font 16 'Bold'; $head.TextAlign = 'MiddleLeft'; $head.Padding = New-Object Windows.Forms.Padding 14, 0, 0, 0; $head.Text = 'InvoicePass'
$msg = New-Object Windows.Forms.Label; $msg.SetBounds(16, 66, 728, 52); $msg.Font = Font 12
$list = New-Object Windows.Forms.ListView; $list.SetBounds(16, 122, 728, 290); $list.View = 'Details'; $list.FullRowSelect = $true; $list.Font = Font 10; $list.HeaderStyle = 'Nonclickable'
foreach ($c in @(@('Προμηθευτής', 350, 'Left'), @('Αριθμός', 110, 'Left'), @('Ημερομηνία', 110, 'Left'), @('Είδη', 55, 'Right'), @('Σύνολο', 95, 'Right'))) { $null = $list.Columns.Add($c[0], $c[1], $c[2]) }
function Button([string]$t, [int]$x, [int]$w, [bool]$main) {
  $b = New-Object Windows.Forms.Button; $b.Text = $t; $b.SetBounds($x, 428, $w, 48); $b.Font = Font 12 $(if ($main) { 'Bold' } else { 'Regular' }); $b.FlatStyle = 'Flat'
  if ($main) { $b.BackColor = $blue; $b.ForeColor = 'White' }; return $b
}
$yes = Button 'Ναι, να περαστούν' 16 260 $true; $later = Button 'Αργότερα' 286 130 $false; $check = Button 'Έλεγχος τώρα' 426 150 $false; $report = Button 'Αναφορά' 586 158 $false
# Καρτέλες: τα τιμολόγια που ήρθαν, και τα είδη που ακρίβυναν και περιμένουν απόφαση
$tabs = New-Object Windows.Forms.TabControl; $tabs.SetBounds(16, 118, 728, 298); $tabs.Font = Font 11
$t1 = New-Object Windows.Forms.TabPage 'Τιμολόγια'; $t2 = New-Object Windows.Forms.TabPage 'Ακρίβυναν'; $tabs.TabPages.AddRange(@($t1, $t2))
$list.Dock = 'Fill'; $t1.Controls.Add($list)
$grid = New-Object Windows.Forms.DataGridView; $grid.Dock = 'Fill'; $grid.AllowUserToAddRows = $false; $grid.AllowUserToDeleteRows = $false; $grid.AllowUserToResizeRows = $false; $grid.RowHeadersVisible = $false
$grid.BackgroundColor = 'White'; $grid.Font = Font 10; $grid.SelectionMode = 'CellSelect'; $grid.EditMode = 'EditOnEnter'; $grid.ColumnHeadersHeightSizeMode = 'AutoSize'; $grid.RowTemplate.Height = 28
$col = New-Object Windows.Forms.DataGridViewCheckBoxColumn; $col.HeaderText = ''; $col.Width = 34; $null = $grid.Columns.Add($col)
foreach ($c in @(@('Είδος', 268), @('Αγορά πριν', 76), @('Αγορά τώρα', 76), @('Λιανική', 72), @('Κέρδος', 72), @('Νέα λιανική', 96))) {
  $col = New-Object Windows.Forms.DataGridViewTextBoxColumn; $col.HeaderText = $c[0]; $col.Width = $c[1]; $col.SortMode = 'NotSortable'; $col.ReadOnly = $c[0] -ne 'Νέα λιανική'
  if ($c[0] -ne 'Είδος') { $col.DefaultCellStyle.Alignment = 'MiddleRight' }; $null = $grid.Columns.Add($col)
}
$grid.Columns[6].DefaultCellStyle.BackColor = [Drawing.Color]::FromArgb(255, 249, 219); $grid.Columns[6].DefaultCellStyle.Font = Font 11 'Bold'; $t2.Controls.Add($grid)
$change = Button 'Αλλαγή τιμών' 16 260 $true; $keep = Button 'Δεν αλλάζουν' 286 130 $false; $change.Visible = $false; $keep.Visible = $false
$f.Controls.AddRange(@($head, $msg, $tabs, $yes, $later, $check, $report, $change, $keep))
$tray = New-Object Windows.Forms.NotifyIcon; $tray.Icon = [Drawing.SystemIcons]::Information; $tray.Text = "InvoicePass $IpVersion"; $tray.Visible = $true
$menu = New-Object Windows.Forms.ContextMenuStrip; $mOpen = $menu.Items.Add('Άνοιγμα'); $mExit = $menu.Items.Add('Έξοδος'); $tray.ContextMenuStrip = $menu

$S = @{ Code = 0; UpdateNote = ''; Cfg = $null; Batch = $null; Read = $null; Reading = $false; Pricing = $null; Dear = @(); Proc = $null; Quit = $false; Last = '' }
function Say([string]$t) { $msg.Text = $t; $f.Refresh() }
function Euro($v) { return ([decimal]$v).ToString('N2', [Globalization.CultureInfo]::GetCultureInfo('el-GR')) + ' €' }
function Buttons { $run = [bool]$S.Proc; $yes.Enabled = ([bool]$S.Batch -or [bool]$S.Read) -and -not $run; $yes.Text = $(if ($S.Read -and -not $S.Batch) { 'Ναι, διάβασε' } else { 'Ναι, να περαστούν' }); $later.Enabled = $yes.Enabled; $check.Enabled = -not $run; $report.Enabled = [bool]$S.Last -and -not $run; Pick-Tab }
function Money($v) { return ([decimal]$v).ToString('N2', [Globalization.CultureInfo]::GetCultureInfo('el-GR')) }
# Ξαναγεμίζει τη λίστα κρατώντας τα τικ και τις τιμές που έχει ήδη γράψει ο χρήστης
function Fill-Dear {
  $typed = @{}; foreach ($row in $grid.Rows) { $typed[[string]$row.Tag.Name] = @([bool]$row.Cells[0].Value, [string]$row.Cells[6].Value) }
  $grid.Rows.Clear()
  foreach ($x in $S.Dear) {
    $on = $false; $v = Money (Same-Profit $x); if ($typed.ContainsKey([string]$x.Name)) { $on = $typed[[string]$x.Name][0]; $v = $typed[[string]$x.Name][1] }
    $k = $grid.Rows.Add($on, [string]$x.Name, (Money $x.Old), (Money $x.New), (Money $x.Sale), "$(Profit $x ([double]$x.Sale))%", $v); $grid.Rows[$k].Tag = $x; $grid.Rows[$k].Cells[1].ToolTipText = "$($x.From)"
  }
  $t2.Text = $(if ($S.Dear.Count) { "Ακρίβυναν ($($S.Dear.Count))" } else { 'Ακρίβυναν' }); Pick-Tab
}
function Ticked { return , @($grid.Rows | Where-Object { [bool]$_.Cells[0].Value }) }
function Pick-Tab {
  $p = $tabs.SelectedTab -eq $t2; foreach ($b in $yes, $later) { $b.Visible = -not $p }; $change.Visible = $p; $keep.Visible = $p
  $n = (Ticked).Count; $free = -not $S.Proc -and $n -gt 0; $change.Enabled = $free; $keep.Enabled = $free; $change.Text = $(if ($n) { "Αλλαγή τιμών ($n)" } else { 'Αλλαγή τιμών' })
}
function Show-Front { $f.Show(); $f.WindowState = 'Normal'; $f.TopMost = $true; $f.Activate(); $f.TopMost = $false }

function Pair {
  while (-not $S.Cfg) {
    $code = [Microsoft.VisualBasic.Interaction]::InputBox("Γράψε τον κωδικό σύνδεσης, π.χ. ABCD-EFGH-2345.`r`nΙσχύει 30 λεπτά και χρησιμοποιείται μία φορά.", 'InvoicePass - Σύνδεση υπολογιστή')
    if (-not $code) { return $false }
    $r = Call-Server '/device/pair' @{ code = $code } ''
    if ($r.Ok) { Save-Config $Dir $r.Data.deviceToken $r.Data.name $r.Data.store; $S.Cfg = Read-Config $Dir }
    else { $null = [Windows.Forms.MessageBox]::Show($r.Error, 'InvoicePass', 'OK', 'Warning') }
  }
  return $true
}
function Check-Now([bool]$byUser) {
  if ($S.Proc -or -not $S.Cfg) { return }
  if ($byUser) { Say 'Ελέγχω για νέα τιμολόγια...' }
  $bad = Send-Results $Dir $S.Cfg.Token
  $r = Call-Server '/device/next' @{ version = $IpVersion } $S.Cfg.Token
  $at = Get-Date -Format 'HH:mm'
  if (-not $r.Ok) {
    if ($r.Status -eq 401) { Say "$($r.Error) Ζήτησε νέο κωδικό σύνδεσης."; $S.Batch = $null; $S.Read = $null; $S.Cfg = $null; $list.Items.Clear(); Buttons; if (Pair) { Check-Now $true }; return }
    Say "$($r.Error) (έλεγχος $at)"; Buttons; return
  }
  Confirm-Update $Dir
  $head.Text = "InvoicePass  |  $($r.Data.store)"
  if ($r.Data.latest -and (Newer ([string]$r.Data.latest) $IpVersion)) {
    Say "Βάζω τη νέα έκδοση $($r.Data.latest) του InvoicePass..."
    try { $why = Install-Update $Dir $S.Cfg.Token ([string]$r.Data.latest) } catch { $why = $_.Exception.Message }
    if (-not $why) { $S.Code = 42; $S.Quit = $true; $f.Close(); return }
    $S.UpdateNote = "Η έκδοση $($r.Data.latest) δεν μπήκε: $why."
  } else { $S.UpdateNote = '' }
  $old = ''; if ($S.Batch) { $old = $S.Batch.batchId }
  $oldRead = ''; if ($S.Read) { $oldRead = $S.Read.readId }
  $S.Batch = $r.Data.batch; $S.Read = $r.Data.read; $list.Items.Clear()
  if (-not $S.Batch -and $S.Read) {
    $t = 'Να διαβάσω τα είδη και τις αγορές του Kiosk Manager; Δεν αλλάζω τίποτα, περίπου 5 με 10 λεπτά.'
    Say $t; Buttons
    if ($byUser -or $oldRead -ne $S.Read.readId) { $tabs.SelectedTab = $t1; Show-Front; $tray.ShowBalloonTip(8000, 'InvoicePass', $t, 'Info') }
    return
  }
  if (-not $S.Batch) { Say "Δεν υπάρχουν νέα τιμολόγια. Τελευταίος έλεγχος $at, ξαναελέγχω κάθε ώρα."; if ($bad) { Say "Δεν στάλθηκε ακόμα η τελευταία αναφορά: $bad" } elseif ($S.UpdateNote) { Say $S.UpdateNote }; Buttons; return }
  foreach ($v in $S.Batch.Invoices) { $i = New-Object Windows.Forms.ListViewItem ([string]$v.Label); foreach ($t in $v.Number, $v.Date, "$(@($v.Lines).Count)", (Euro $v.Gross)) { $null = $i.SubItems.Add([string]$t) }; $null = $list.Items.Add($i) }
  $n = @($S.Batch.Invoices).Count
  $t = "Ήρθαν $n τιμολόγια, σύνολο $(Euro $S.Batch.gross). Να περαστούν στο Kiosk Manager, χωρίς πληρωμή;"; if ($n -eq 1) { $t = "Ήρθε 1 τιμολόγιο, $(Euro $S.Batch.gross). Να περαστεί στο Kiosk Manager, χωρίς πληρωμή;" }
  if ($S.Batch.status -eq 'RUNNING') { $t = "Η παρτίδα διακόπηκε στη μέση. Να συνεχίσω; Όσα πέρασαν δεν ξαναμπαίνουν." }
  Say $t; Buttons
  if ($byUser -or $old -ne $S.Batch.batchId) { $tabs.SelectedTab = $t1; Show-Front; $tray.ShowBalloonTip(8000, 'InvoicePass', $t, 'Info') }
}
function Start-Batch {
  $r = Call-Server "/device/batches/$($S.Batch.batchId)/start" @{} $S.Cfg.Token
  if (-not $r.Ok) { Say $r.Error; return }
  $name = Save-Batch $Dir $S.Batch $S.Cfg.StoreRegex
  Say "Περνάω τα τιμολόγια. Μην αγγίξεις ποντίκι και πληκτρολόγιο, περίπου $([Math]::Max(3, 3 * @($S.Batch.Invoices).Count)) λεπτά."
  $S.Out = Join-Path $Dir ('apotelesma-' + [IO.Path]::GetFileNameWithoutExtension($name))
  foreach ($e in '.txt', '.json') { if (Test-Path ($S.Out + $e)) { Remove-Item ($S.Out + $e) } }
  $f.WindowState = 'Minimized'
  $S.Proc = Start-Process powershell.exe -PassThru -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$(Join-Path $Dir 'perasma.ps1')`"", '-File', $name, '-Auto'
  Buttons; $watch.Start()
}
function Start-Read {
  $r = Call-Server "/device/reads/$($S.Read.readId)/start" @{} $S.Cfg.Token
  if (-not $r.Ok) { Say $r.Error; return }
  $name = Save-ReadAsk $Dir $S.Read $S.Cfg.StoreRegex
  Say 'Διαβάζω από το Kiosk Manager. Μην αγγίξεις ποντίκι και πληκτρολόγιο.'
  $S.Out = Join-Path $Dir ('apotelesma-' + [IO.Path]::GetFileNameWithoutExtension($name)); $S.Reading = $true
  $f.WindowState = 'Minimized'
  $S.Proc = Start-Process powershell.exe -PassThru -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$(Join-Path $Dir 'perasma.ps1')`"", '-File', $name, '-Auto', '-ReadOnly'
  Buttons; $watch.Start()
}
function End-Read {
  $watch.Stop(); $S.Proc = $null; $S.Reading = $false; $S.Read = $null
  if (Test-Path ($S.Out + '.txt')) { $S.Last = $S.Out + '.txt' }
  Say 'Στέλνω τα στοιχεία...'; $bad = Send-Results $Dir $S.Cfg.Token
  if ($bad) { Say "Τα στοιχεία δεν στάλθηκαν ακόμα: $bad" } else { Say 'Το διάβασμα τελείωσε και τα στοιχεία στάλθηκαν.' }
  Buttons; Show-Front
}
function Start-Prices {
  $null = $grid.EndEdit(); $items = @(); $bad = @()
  foreach ($row in (Ticked)) {
    $v = Read-Money ([string]$row.Cells[6].Value); if ($null -eq $v) { $bad += "$($row.Tag.Name): «$($row.Cells[6].Value)» δεν είναι τιμή"; continue }
    if ($v -eq [decimal]$row.Tag.Sale) { $bad += "$($row.Tag.Name): η νέα λιανική είναι ίδια με την παλιά"; continue }
    $items += @{ Name = [string]$row.Tag.Name; Sale = [double]$row.Tag.Sale; NewSale = [double]$v; Cost = [double]$row.Tag.New; Vat = [double]$row.Tag.Vat }
  }
  if ($bad.Count) { $null = [Windows.Forms.MessageBox]::Show(($bad -join "`r`n"), 'Διόρθωσε πρώτα αυτά', 'OK', 'Warning'); return }
  if (-not $items.Count) { return }
  $txt = (@($items | Select-Object -First 25 | ForEach-Object {
    $l = "$($_.Name): $(Money $_.Sale) -> $(Money $_.NewSale) €"
    if ($_.NewSale / (1 + $_.Vat) -lt $_.Cost) { $l += '   ΠΡΟΣΟΧΗ: κάτω από το κόστος' } elseif ($_.NewSale -gt 2 * $_.Sale -or $_.NewSale -lt $_.Sale / 2) { $l += '   ΠΡΟΣΟΧΗ: μεγάλη διαφορά' }; $l }) -join "`r`n")
  if ($items.Count -gt 25) { $txt += "`r`nκαι άλλα $($items.Count - 25)" }
  if (-not $env:INVOICEPASS_TEST_EXIT -and [Windows.Forms.MessageBox]::Show("Να αλλάξουν αυτές οι λιανικές στο Kiosk Manager;`r`n`r`n$txt", 'InvoicePass - Αλλαγή τιμών', 'YesNo', 'Question', 'Button2') -ne 'Yes') { return }
  $id = [Guid]::NewGuid().ToString('N'); $S.Pricing = @{ Id = $id; Items = $items }
  [IO.File]::WriteAllText((Join-Path $Dir "times-$id.json"), (@{ StoreRegex = $S.Cfg.StoreRegex; Items = $items } | ConvertTo-Json -Depth 4), (New-Object Text.UTF8Encoding $false))
  $S.Out = Join-Path $Dir "apotelesma-times-$id"; Say 'Αλλάζω τις τιμές. Μην αγγίξεις ποντίκι και πληκτρολόγιο.'; $f.WindowState = 'Minimized'
  $S.Proc = Start-Process powershell.exe -PassThru -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$(Join-Path $Dir 'perasma.ps1')`"", '-File', "times-$id.json", '-Auto', '-Prices'
  Buttons; $watch.Start()
}
# Βγάζει από τη λίστα όσα άλλαξαν και στέλνει στον server ποιες τιμές άλλαξαν
function Finish-Prices($res) {
  $ok = @{}; foreach ($x in @($res.items | Where-Object { $_ -and $_.Ok })) { $ok[[string]$x.Name] = 1 }
  $did = @($S.Pricing.Items | Where-Object { $ok.ContainsKey([string]$_.Name) })
  if ($did.Count) { $S.Dear = @($S.Dear | Where-Object { -not $ok.ContainsKey([string]$_.Name) }); Save-Dear $Dir $S.Dear }
  # Στέλνει και την αναφορά, για να φαίνεται γιατί δεν άλλαξε κάποια τιμή
  $log = [string]$res.log; if ($log.Length -gt 100000) { $log = $log.Substring(0, 100000) }
  $body = @{ rows = @($did | ForEach-Object { @{ name = $_.Name; from = $_.Sale; to = $_.NewSale } }); asked = $S.Pricing.Items.Count; log = $log } | ConvertTo-Json -Depth 4
  [IO.File]::WriteAllText((Join-Path $Dir "allages-$($S.Pricing.Id).json"), $body, (New-Object Text.UTF8Encoding $false))
  return $did.Count
}
function End-Prices {
  $watch.Stop(); $S.Proc = $null; $all = $S.Pricing.Items.Count; $n = 0; $res = $null
  if (Test-Path ($S.Out + '.txt')) { $S.Last = $S.Out + '.txt' }
  if (Test-Path ($S.Out + '.json')) { $res = [IO.File]::ReadAllText($S.Out + '.json') | ConvertFrom-Json; $n = Finish-Prices $res }
  $t = "Άλλαξαν $n από $all τιμές."; $no = @(); if ($res) { $no = @($res.items | Where-Object { $_ -and -not $_.Ok }) }
  if ($no.Count) { $t += " $($no[0].Name): $($no[0].Why)" } elseif ($res -and $res.stop) { $t += " $($res.stop)" } elseif (-not $res) { $t += ' Το πρόγραμμα έκλεισε χωρίς αναφορά.' }
  $S.Pricing = $null; $null = Send-Results $Dir $S.Cfg.Token; Fill-Dear; Say $t; Buttons; Show-Front
  if ($env:INVOICEPASS_TEST_EXIT) { $S.Quit = $true; $f.Close() }
}
function End-Batch {
  $watch.Stop(); $S.Proc = $null; $total = @($S.Batch.Invoices).Count; $done = 0; $sum = $null; $log = 'Το πρόγραμμα έκλεισε χωρίς αναφορά.'
  if (Test-Path ($S.Out + '.txt')) { $log = [IO.File]::ReadAllText($S.Out + '.txt'); $S.Last = $S.Out + '.txt' }
  if (Test-Path ($S.Out + '.json')) { $sum = [IO.File]::ReadAllText($S.Out + '.json') | ConvertFrom-Json; $done = [int]$sum.done }
  Save-Result $Dir $S.Batch.batchId $done $log
  $bad = Send-Results $Dir $S.Cfg.Token
  $t = "Πέρασαν $done από $total τιμολόγια."
  if ($sum -and @($sum.aside).Count) { $t += " Στην άκρη: $(@($sum.aside).Count)." } elseif ($done -lt $total) { $t += ' Σταμάτησε πριν τελειώσει.' }
  $fresh = @(); if ($sum) { $fresh = @($sum.prices | Where-Object { $_ }) }
  if ($fresh.Count) { $S.Dear = Merge-Dear $S.Dear $fresh; Save-Dear $Dir $S.Dear; Fill-Dear; if ($S.Dear.Count) { $tabs.SelectedTab = $t2; $t += " Ακρίβυναν $($fresh.Count) είδη: τίκαρε όσα θέλεις, γράψε τη λιανική και πάτα «Αλλαγή τιμών»." } }
  if ($bad) { $t += ' Η αναφορά θα σταλεί μόλις υπάρξει σύνδεση.' }
  $S.Batch = $null; $list.Items.Clear(); Say $t; Buttons; Show-Front
}
$watch = New-Object Windows.Forms.Timer; $watch.Interval = 1500
$watch.Add_Tick({ if ($S.Proc -and $S.Proc.HasExited) { if ($S.Pricing) { End-Prices } elseif ($S.Reading) { End-Read } else { End-Batch } } })
$hour = New-Object Windows.Forms.Timer; $hour.Interval = 3600000; $hour.Add_Tick({ Check-Now $false })
$yes.Add_Click({ if ($S.Batch) { Start-Batch } elseif ($S.Read) { Start-Read } })
$tabs.Add_SelectedIndexChanged({ Pick-Tab })
$grid.Add_CurrentCellDirtyStateChanged({ if ($grid.IsCurrentCellDirty -and $grid.CurrentCell.ColumnIndex -eq 0) { $null = $grid.CommitEdit('CurrentCellChange') } })
$grid.Add_CellValueChanged({ if ($_.ColumnIndex -eq 0) { Pick-Tab } })
# Όποιος γράφει τιμή, θέλει να αλλάξει: το τικάρει μόνο του
$grid.Add_CellEndEdit({ if ($_.ColumnIndex -eq 6 -and $_.RowIndex -ge 0) { $row = $grid.Rows[$_.RowIndex]; $v = Read-Money ([string]$row.Cells[6].Value); if ($null -ne $v -and $v -ne (Same-Profit $row.Tag)) { $row.Cells[0].Value = $true }; if ($null -ne $v) { $row.Cells[6].Value = Money $v; $row.Cells[5].Value = "$(Profit $row.Tag ([double]$v))%" } } })
$change.Add_Click({ Start-Prices })
$keep.Add_Click({ $null = $grid.EndEdit(); $out = @(Ticked | ForEach-Object { $_ } | ForEach-Object { [string]$_.Tag.Name }); $S.Dear = @($S.Dear | Where-Object { $out -notcontains [string]$_.Name }); Save-Dear $Dir $S.Dear; Fill-Dear })
$later.Add_Click({ $f.Hide() }); $check.Add_Click({ Check-Now $true })
$report.Add_Click({ if ($S.Last -and (Test-Path $S.Last)) { Start-Process notepad.exe "`"$($S.Last)`"" } })
$tray.Add_DoubleClick({ Show-Front }); $mOpen.Add_Click({ Show-Front })
$mExit.Add_Click({ if ($S.Proc) { $null = [Windows.Forms.MessageBox]::Show('Περνάω τιμολόγια αυτή τη στιγμή. Περίμενε να τελειώσω.', 'InvoicePass'); return }; $S.Quit = $true; $f.Close() })
$f.Add_FormClosing({ if (-not $S.Quit -and $_.CloseReason -eq 'UserClosing') { $_.Cancel = $true; $f.Hide(); $tray.ShowBalloonTip(4000, 'InvoicePass', 'Συνεχίζω να ελέγχω κάθε ώρα. Θα με βρεις εδώ, δίπλα στην ώρα.', 'Info') } })
$f.Add_Shown({
  if (-not (Test-Path (Join-Path $Dir 'akrivynan.json'))) {
    $old = @(); foreach ($x in @(Get-ChildItem $Dir -Filter 'apotelesma-partida-*.txt' | Sort-Object LastWriteTime)) { $old = Merge-Dear $old (Dear-FromLog ([IO.File]::ReadAllText($x.FullName))) }
    Save-Dear $Dir $old
  }
  $S.Dear = Read-Dear $Dir; Fill-Dear
  $S.Cfg = Read-Config $Dir; Buttons
  if (-not $S.Cfg -and -not (Pair)) { $S.Quit = $true; $f.Close(); return }
  try { Check-Now $true } catch {
    # Αμέσως μετά από ενημέρωση σημαίνει ότι η νέα έκδοση δεν δουλεύει
    if (Test-Path (Join-Path $Dir 'enimerosi.json')) { $S.Code = 43; $S.Quit = $true; $f.Close(); return }
    Say "Κάτι πήγε στραβά: $($_.Exception.Message)"
  }
  $hour.Start()
  if ($Quiet -and -not $S.Batch -and -not $S.Quit) { $f.Hide() }
  if ($env:INVOICEPASS_TEST_EXIT -and -not $S.Quit) {
    # Μόνο για το Test-InvoicePass.ps1: φωτογραφία του παραθύρου και αλλαγή τιμής χωρίς ερώτηση
    if ($env:INVOICEPASS_TEST_PRICE) { $tabs.SelectedTab = $t2; $grid.Rows[0].Cells[6].Value = $env:INVOICEPASS_TEST_PRICE; $grid.Rows[0].Cells[0].Value = $true; Pick-Tab }
    if ($env:INVOICEPASS_TEST_SHOT) { $f.Refresh(); $bmp = New-Object Drawing.Bitmap $f.Width, $f.Height; $f.DrawToBitmap($bmp, (New-Object Drawing.Rectangle 0, 0, $f.Width, $f.Height)); $bmp.Save($env:INVOICEPASS_TEST_SHOT); $bmp.Dispose() }
    if ($env:INVOICEPASS_TEST_PRICE) { Start-Prices } else { $S.Quit = $true; $f.Close() }
  }
})
[Windows.Forms.Application]::Run($f)
$tray.Visible = $false; $mutex.ReleaseMutex()
exit $S.Code
