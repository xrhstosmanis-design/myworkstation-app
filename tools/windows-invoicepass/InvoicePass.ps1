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
$pick = New-Object Windows.Forms.ComboBox; $pick.DropDownStyle = 'DropDownList'; $pick.SetBounds(424, 12, 320, 30); $pick.Font = Font 12; $head.Controls.Add($pick)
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
$change = Button 'Αλλαγή τιμών' 16 176 $true; $group = Button 'Μήνυμα' 198 96 $false; $keep = Button 'Δεν αλλάζουν' 300 120 $false
foreach ($b in $change, $group, $keep) { $b.Font = Font 11 $(if ($b -eq $change) { 'Bold' } else { 'Regular' }); $b.Visible = $false }
$f.Controls.AddRange(@($head, $msg, $tabs, $yes, $later, $check, $report, $change, $group, $keep))
$tray = New-Object Windows.Forms.NotifyIcon; $tray.Icon = [Drawing.SystemIcons]::Information; $tray.Text = "InvoicePass $IpVersion"; $tray.Visible = $true
$menu = New-Object Windows.Forms.ContextMenuStrip; $mOpen = $menu.Items.Add('Άνοιγμα'); $mExit = $menu.Items.Add('Έξοδος'); $tray.ContextMenuStrip = $menu

$S = @{ Stores = @(); Shown = $null; Filling = $false; Code = 0; UpdateNote = ''; Cfg = $null; Batch = $null; Read = $null; Reading = $false; Pricing = $null; Dear = @(); Proc = $null; Quit = $false; Last = '' }
function Say([string]$t) { $msg.Text = $t; $f.Refresh() }
function Euro($v) { return ([decimal]$v).ToString('N2', [Globalization.CultureInfo]::GetCultureInfo('el-GR')) + ' €' }
function Buttons { $run = [bool]$S.Proc; $yes.Enabled = ([bool]$S.Batch -or [bool]$S.Read) -and -not $run; $yes.Text = $(if ($S.Read -and -not $S.Batch) { 'Ναι, διάβασε' } else { 'Ναι, να περαστούν' }); $later.Enabled = $yes.Enabled; $check.Enabled = -not $run; $pick.Enabled = -not $run; $report.Enabled = [bool]$S.Last -and -not $run; Pick-Tab }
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
  $p = $tabs.SelectedTab -eq $t2; foreach ($b in $yes, $later) { $b.Visible = -not $p }; $change.Visible = $p; $keep.Visible = $p; $group.Visible = $p
  $n = (Ticked).Count; $free = -not $S.Proc -and $n -gt 0; $change.Enabled = $free; $keep.Enabled = $free; $group.Enabled = -not $S.Proc -and [bool]$S.Cfg; $change.Text = $(if ($n) { "Αλλαγή τιμών ($n)" } else { 'Αλλαγή τιμών' })
}
function Show-Front { $f.Show(); $f.WindowState = 'Normal'; $f.TopMost = $true; $f.Activate(); $f.TopMost = $false }

# Το κατάστημα που δείχνει το παράθυρο. Ό,τι ανήκει σε κατάστημα κρατιέται πάνω του και δεν ανακατεύεται με άλλο.
function Use-Store($c) {
  if ($S.Cfg) { foreach ($k in 'Batch', 'Read', 'Dear', 'Last') { $S.Cfg[$k] = $S[$k] } }
  $S.Cfg = $c; foreach ($k in 'Batch', 'Read', 'Dear', 'Last') { $S[$k] = $c[$k] }
}
function Has-Work($c) { if ($c -eq $S.Cfg) { return [bool]$S.Batch -or [bool]$S.Read }; return [bool]$c.Batch -or [bool]$c.Read }
$AddText = 'Προσθήκη καταστήματος...'
function Fill-Stores {
  $S.Filling = $true
  try {
    $pick.Items.Clear(); foreach ($c in $S.Stores) { $null = $pick.Items.Add([string]$c.Store + $(if (Has-Work $c) { ' (περιμένει)' } else { '' })) }; $null = $pick.Items.Add($AddText)
    $pick.SelectedIndex = [Array]::IndexOf([object[]]$S.Stores, $S.Cfg)
  } finally { $S.Filling = $false }
}
function Show-Store($c) {
  Use-Store $c; if ($S.Shown -ne $c) { $S.Shown = $c; $grid.Rows.Clear(); Fill-Dear }; $list.Items.Clear(); $t = $c.Note
  if ($S.Batch) {
    foreach ($v in $S.Batch.Invoices) { $i = New-Object Windows.Forms.ListViewItem ([string]$v.Label); foreach ($x in $v.Number, $v.Date, "$(@($v.Lines).Count)", (Euro $v.Gross)) { $null = $i.SubItems.Add([string]$x) }; $null = $list.Items.Add($i) }
    $n = @($S.Batch.Invoices).Count
    $t = "$($c.Store): ήρθαν $n τιμολόγια, σύνολο $(Euro $S.Batch.gross). Να περαστούν στο Kiosk Manager, χωρίς πληρωμή;"; if ($n -eq 1) { $t = "$($c.Store): ήρθε 1 τιμολόγιο, $(Euro $S.Batch.gross). Να περαστεί στο Kiosk Manager, χωρίς πληρωμή;" }
    if ($S.Batch.status -eq 'RUNNING') { $t = "$($c.Store): η παρτίδα διακόπηκε στη μέση. Να συνεχίσω; Όσα πέρασαν δεν ξαναμπαίνουν." }
  } elseif ($S.Read) { $t = "$($c.Store): να διαβάσω $(Read-Text ([string]$S.Read.what)) από το Kiosk Manager; Δεν αλλάζω τίποτα, περίπου 5 με 10 λεπτά." }
  Fill-Stores; Say $t; Buttons; return
}
function Read-Text([string]$what) { $m = @{ history = 'τις αγορές'; items = 'τα είδη'; mydata = 'τα τιμολόγια myDATA' }; return (@($what -split ',' | ForEach-Object { if ($m.ContainsKey($_)) { $m[$_] } else { $_ } }) -join ' και ') }

# Ποιο από τα ανοιχτά Kiosk Manager είναι αυτό το κατάστημα. Όσα έχουν ήδη συνδεθεί δεν τα δείχνει.
function Pick-Kiosk {
  while ($true) {
    $free = @((Open-Kiosks) | Where-Object { $n = $_; -not @($S.Stores | Where-Object { $n -match $_.StoreRegex }).Count })
    if ($free.Count) { break }
    if ([Windows.Forms.MessageBox]::Show('Άνοιξε το Kiosk Manager του καταστήματος που θέλεις να συνδέσεις και πάτα «Επανάληψη».', 'InvoicePass - Σύνδεση καταστήματος', 'RetryCancel', 'Information') -ne 'Retry') { return '' }
  }
  $q = New-Object Windows.Forms.Form; $q.Text = 'InvoicePass - Σύνδεση καταστήματος'; $q.ClientSize = New-Object Drawing.Size 460, 250; $q.StartPosition = 'CenterScreen'; $q.FormBorderStyle = 'FixedDialog'; $q.MaximizeBox = $false; $q.MinimizeBox = $false; $q.TopMost = $true; $q.AutoScaleMode = 'Dpi'
  $l = New-Object Windows.Forms.Label; $l.Text = 'Ποιο ανοιχτό Kiosk Manager θα συνδέσεις;'; $l.Font = Font 11; $l.SetBounds(14, 12, 432, 28)
  $b = New-Object Windows.Forms.ListBox; $b.Font = Font 12; $b.SetBounds(14, 44, 432, 140); foreach ($n in $free) { $null = $b.Items.Add($n) }; $b.SelectedIndex = 0
  $ok = New-Object Windows.Forms.Button; $ok.Text = 'Συνέχεια'; $ok.Font = Font 11; $ok.SetBounds(296, 198, 150, 38); $ok.DialogResult = 'OK'; $q.AcceptButton = $ok
  $q.Controls.AddRange(@($l, $b, $ok)); $a = $q.ShowDialog(); $name = [string]$b.SelectedItem; $q.Dispose()
  if ($a -ne 'OK') { return '' }; return $name
}
# Με $old: νέος κωδικός για κατάστημα που αποσυνδέθηκε, στον ίδιο φάκελο. Χωρίς: νέο κατάστημα. Επιστρέφει το κατάστημα ή κενό.
function Pair($old) {
  $kiosk = ''; if ($old) { $regex = $old.StoreRegex; $d = $old.Dir } else { $kiosk = Pick-Kiosk; if (-not $kiosk) { return $null }; $regex = Exact $kiosk }
  $who = $kiosk; if ($old) { $who = $old.Store }
  while ($true) {
    $code = [Microsoft.VisualBasic.Interaction]::InputBox("Γράψε τον κωδικό σύνδεσης για «$who», π.χ. ABCD-EFGH-2345.`r`nΙσχύει 30 λεπτά και χρησιμοποιείται μία φορά.", 'InvoicePass - Σύνδεση καταστήματος')
    if (-not $code) { return $null }
    $r = Call-Server '/device/pair' @{ code = $code } ''
    if (-not $r.Ok) { $null = [Windows.Forms.MessageBox]::Show($r.Error, 'InvoicePass', 'OK', 'Warning'); continue }
    if ($old -and [string]$r.Data.store -ne [string]$old.Store) { $null = [Windows.Forms.MessageBox]::Show("Ο κωδικός είναι για «$($r.Data.store)» και όχι για «$($old.Store)». Ζήτησε άλλον.", 'InvoicePass', 'OK', 'Warning'); continue }
    if ($kiosk) {
      if (@($S.Stores | Where-Object { $_.Store -eq [string]$r.Data.store }).Count) { $null = [Windows.Forms.MessageBox]::Show("Το «$($r.Data.store)» είναι ήδη συνδεμένο.", 'InvoicePass', 'OK', 'Warning'); return $null }
      if ([Windows.Forms.MessageBox]::Show("Ο κωδικός είναι για το κατάστημα «$($r.Data.store)».`r`nΤο Kiosk Manager που διάλεξες είναι το «$kiosk».`r`n`r`nΕίναι το ίδιο κατάστημα;", 'InvoicePass - Σύνδεση καταστήματος', 'YesNo', 'Question', 'Button2') -ne 'Yes') { $null = [Windows.Forms.MessageBox]::Show('Δεν συνδέθηκε. Για νέα προσπάθεια ζήτησε νέο κωδικό.', 'InvoicePass'); return $null }
      $d = New-StoreDir $Dir
    }
    Save-Config $d $r.Data.deviceToken $r.Data.name $r.Data.store $regex; $c = Read-Config $d
    if ($old) { $old.Token = $c.Token; return $old }
    $c.Dear = Read-Dear $c.Dir; $S.Stores = @($S.Stores) + $c; return $c
  }
}
function Check-Now([bool]$byUser) {
  if ($S.Proc -or -not $S.Stores.Count) { return }
  if ($byUser) { Say 'Ελέγχω για νέα τιμολόγια...' }
  $was = $S.Cfg; $fresh = $null; $at = Get-Date -Format 'HH:mm'
  foreach ($c in @($S.Stores)) {
    Use-Store $c; $had = ''; if ($S.Batch) { $had = [string]$S.Batch.batchId } elseif ($S.Read) { $had = [string]$S.Read.readId }
    $bad = Send-Results $c.Dir $c.Token
    $r = Call-Server '/device/next' @{ version = $IpVersion } $c.Token
    if ($r.Status -eq 401) {
      $S.Batch = $null; $S.Read = $null; $c.Note = "$($c.Store): $($r.Error) Ζήτησε νέο κωδικό σύνδεσης και πάτα «Έλεγχος τώρα»."
      if (-not $byUser -or -not (Pair $c)) { continue }
      $r = Call-Server '/device/next' @{ version = $IpVersion } $c.Token
    }
    if (-not $r.Ok) { $c.Note = "$($c.Store): $($r.Error) (έλεγχος $at)"; continue }
    Confirm-Update $Dir
    if ($r.Data.latest -and (Newer ([string]$r.Data.latest) $IpVersion)) {
      Say "Βάζω τη νέα έκδοση $($r.Data.latest) του InvoicePass..."
      try { $why = Install-Update $Dir $c.Token ([string]$r.Data.latest) } catch { $why = $_.Exception.Message }
      if (-not $why) { $S.Code = 42; $S.Quit = $true; $f.Close(); return }
      $S.UpdateNote = "Η έκδοση $($r.Data.latest) δεν μπήκε: $why."
    } else { $S.UpdateNote = '' }
    $S.Batch = $r.Data.batch; $S.Read = $r.Data.read
    $c.Note = "$($c.Store): δεν υπάρχουν νέα τιμολόγια. Τελευταίος έλεγχος $at, ξαναελέγχω κάθε ώρα."
    if ($bad) { $c.Note = "$($c.Store): δεν στάλθηκε ακόμα η τελευταία αναφορά: $bad" } elseif ($S.UpdateNote) { $c.Note = $S.UpdateNote }
    $now = ''; if ($S.Batch) { $now = [string]$S.Batch.batchId } elseif ($S.Read) { $now = [string]$S.Read.readId }
    if ($now -and $now -ne $had -and -not $fresh) { $fresh = $c }
  }
  # Δείχνει το κατάστημα που κοιτούσε ο χρήστης, εκτός αν μόνο κάποιο άλλο έχει δουλειά
  $to = $was; if (-not $to) { $to = $S.Stores[0] }
  if ($fresh -and -not (Has-Work $to)) { $to = $fresh } elseif ($byUser -and -not (Has-Work $to)) { $w = @($S.Stores | Where-Object { Has-Work $_ }); if ($w.Count) { $to = $w[0] } }
  Show-Store $to
  if ($fresh -or ($byUser -and (Has-Work $to))) { $tabs.SelectedTab = $t1; Show-Front; $tray.ShowBalloonTip(8000, 'InvoicePass', $msg.Text, 'Info') }
}
function Start-Batch {
  $r = Call-Server "/device/batches/$($S.Batch.batchId)/start" @{} $S.Cfg.Token
  if (-not $r.Ok) { Say $r.Error; return }
  $name = Save-Batch $S.Cfg.Dir $S.Batch $S.Cfg.StoreRegex $S.Cfg.Store
  Say "Περνάω τα τιμολόγια. Μην αγγίξεις ποντίκι και πληκτρολόγιο, περίπου $([Math]::Max(3, 3 * @($S.Batch.Invoices).Count)) λεπτά."
  $S.Out = Join-Path $S.Cfg.Dir ('apotelesma-' + [IO.Path]::GetFileNameWithoutExtension($name))
  foreach ($e in '.txt', '.json') { if (Test-Path ($S.Out + $e)) { Remove-Item ($S.Out + $e) } }
  $f.WindowState = 'Minimized'
  $S.Proc = Start-Process powershell.exe -PassThru -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$(Join-Path $Dir 'perasma.ps1')`"", '-File', $name, '-Auto', '-Dir', "`"$($S.Cfg.Dir)`""
  Buttons; $watch.Start()
}
function Start-Read {
  $r = Call-Server "/device/reads/$($S.Read.readId)/start" @{} $S.Cfg.Token
  if (-not $r.Ok) { Say $r.Error; return }
  $name = Save-ReadAsk $S.Cfg.Dir $S.Read $S.Cfg.StoreRegex
  Say 'Διαβάζω από το Kiosk Manager. Μην αγγίξεις ποντίκι και πληκτρολόγιο.'
  $S.Out = Join-Path $S.Cfg.Dir ('apotelesma-' + [IO.Path]::GetFileNameWithoutExtension($name)); $S.Reading = $true
  $f.WindowState = 'Minimized'
  $S.Proc = Start-Process powershell.exe -PassThru -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$(Join-Path $Dir 'perasma.ps1')`"", '-File', $name, '-Auto', '-Dir', "`"$($S.Cfg.Dir)`"", '-ReadOnly'
  Buttons; $watch.Start()
}
function End-Read {
  $watch.Stop(); $S.Proc = $null; $S.Reading = $false; $S.Read = $null; Fill-Stores
  if (Test-Path ($S.Out + '.txt')) { $S.Last = $S.Out + '.txt' }
  Say 'Στέλνω τα στοιχεία...'; $bad = Send-Results $S.Cfg.Dir $S.Cfg.Token
  if ($bad) { Say "Τα στοιχεία δεν στάλθηκαν ακόμα: $bad" } else { Say 'Το διάβασμα τελείωσε και τα στοιχεία στάλθηκαν.' }
  Buttons; Show-Front
}
# Παράθυρο με έτοιμο μήνυμα για την ομαδική του καταστήματος. Δεν στέλνει τίποτα, μόνο αντιγράφει.
function Show-Message {
  $rows = Changed-On $S.Cfg.Dir (Get-Date)
  if (-not $rows.Count) { $null = [Windows.Forms.MessageBox]::Show('Σήμερα δεν άλλαξε καμία τιμή σε αυτό το κατάστημα.', 'InvoicePass'); return }
  $q = New-Object Windows.Forms.Form; $q.Text = "InvoicePass - Μήνυμα για την ομάδα, $($S.Cfg.Store)"; $q.ClientSize = New-Object Drawing.Size 580, 460; $q.StartPosition = 'CenterScreen'; $q.FormBorderStyle = 'FixedDialog'; $q.MaximizeBox = $false; $q.MinimizeBox = $false; $q.TopMost = $true; $q.AutoScaleMode = 'Dpi'
  $l = New-Object Windows.Forms.Label; $l.Text = 'Πάτα «Αντιγραφή» και επικόλλησέ το στην ομαδική σας. Μπορείς να το αλλάξεις πριν.'; $l.Font = Font 10; $l.SetBounds(14, 12, 552, 26)
  $x = New-Object Windows.Forms.TextBox; $x.Multiline = $true; $x.ScrollBars = 'Vertical'; $x.Font = Font 11; $x.SetBounds(14, 42, 552, 350); $x.Text = Group-Text $rows; $x.Select(0, 0)
  $copy = New-Object Windows.Forms.Button; $copy.Text = 'Αντιγραφή'; $copy.Font = Font 12 'Bold'; $copy.FlatStyle = 'Flat'; $copy.BackColor = $blue; $copy.ForeColor = 'White'; $copy.SetBounds(14, 404, 270, 44)
  $end = New-Object Windows.Forms.Button; $end.Text = 'Κλείσιμο'; $end.Font = Font 12; $end.FlatStyle = 'Flat'; $end.SetBounds(296, 404, 270, 44); $end.DialogResult = 'Cancel'; $q.CancelButton = $end
  $copy.Add_Click({ try { [Windows.Forms.Clipboard]::SetText($x.Text); $copy.Text = 'Αντιγράφηκε' } catch { $copy.Text = 'Δεν αντιγράφηκε, ξαναπάτα' } })
  $q.Controls.AddRange(@($l, $x, $copy, $end)); $q.ActiveControl = $copy
  if ($env:INVOICEPASS_TEST_SHOT) { $q.Show(); $q.Refresh(); $bmp = New-Object Drawing.Bitmap $q.Width, $q.Height; $q.DrawToBitmap($bmp, (New-Object Drawing.Rectangle 0, 0, $q.Width, $q.Height)); $bmp.Save([IO.Path]::ChangeExtension($env:INVOICEPASS_TEST_SHOT, '.message.png')); $bmp.Dispose() } else { $null = $q.ShowDialog() }
  $q.Dispose()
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
  [IO.File]::WriteAllText((Join-Path $S.Cfg.Dir "times-$id.json"), (@{ StoreRegex = $S.Cfg.StoreRegex; Items = $items } | ConvertTo-Json -Depth 4), (New-Object Text.UTF8Encoding $false))
  $S.Out = Join-Path $S.Cfg.Dir "apotelesma-times-$id"; Say 'Αλλάζω τις τιμές. Μην αγγίξεις ποντίκι και πληκτρολόγιο.'; $f.WindowState = 'Minimized'
  $S.Proc = Start-Process powershell.exe -PassThru -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$(Join-Path $Dir 'perasma.ps1')`"", '-File', "times-$id.json", '-Auto', '-Dir', "`"$($S.Cfg.Dir)`"", '-Prices'
  Buttons; $watch.Start()
}
# Βγάζει από τη λίστα όσα άλλαξαν και στέλνει στον server ποιες τιμές άλλαξαν
function Finish-Prices($res) {
  $ok = @{}; foreach ($x in @($res.items | Where-Object { $_ -and $_.Ok })) { $ok[[string]$x.Name] = 1 }
  $did = @($S.Pricing.Items | Where-Object { $ok.ContainsKey([string]$_.Name) })
  if ($did.Count) { $S.Dear = @($S.Dear | Where-Object { -not $ok.ContainsKey([string]$_.Name) }); Save-Dear $S.Cfg.Dir $S.Dear }
  # Στέλνει και την αναφορά, για να φαίνεται γιατί δεν άλλαξε κάποια τιμή
  $log = [string]$res.log; if ($log.Length -gt 100000) { $log = $log.Substring(0, 100000) }
  $body = @{ rows = @($did | ForEach-Object { @{ name = $_.Name; from = $_.Sale; to = $_.NewSale } }); asked = $S.Pricing.Items.Count; log = $log } | ConvertTo-Json -Depth 4
  [IO.File]::WriteAllText((Join-Path $S.Cfg.Dir "allages-$($S.Pricing.Id).json"), $body, (New-Object Text.UTF8Encoding $false))
  return $did.Count
}
function End-Prices {
  $watch.Stop(); $S.Proc = $null; $all = $S.Pricing.Items.Count; $n = 0; $res = $null
  if (Test-Path ($S.Out + '.txt')) { $S.Last = $S.Out + '.txt' }
  if (Test-Path ($S.Out + '.json')) { $res = [IO.File]::ReadAllText($S.Out + '.json') | ConvertFrom-Json; $n = Finish-Prices $res }
  $t = "Άλλαξαν $n από $all τιμές."; $no = @(); if ($res) { $no = @($res.items | Where-Object { $_ -and -not $_.Ok }) }
  if ($no.Count) { $t += " $($no[0].Name): $($no[0].Why)" } elseif ($res -and $res.stop) { $t += " $($res.stop)" } elseif (-not $res) { $t += ' Το πρόγραμμα έκλεισε χωρίς αναφορά.' }
  $S.Pricing = $null; $null = Send-Results $S.Cfg.Dir $S.Cfg.Token; Fill-Dear; Say $t; Buttons; Show-Front
  if ($n) { Show-Message }
  if ($env:INVOICEPASS_TEST_EXIT) { $S.Quit = $true; $f.Close() }
}
function End-Batch {
  $watch.Stop(); $S.Proc = $null; $total = @($S.Batch.Invoices).Count; $done = 0; $sum = $null; $log = 'Το πρόγραμμα έκλεισε χωρίς αναφορά.'
  if (Test-Path ($S.Out + '.txt')) { $log = [IO.File]::ReadAllText($S.Out + '.txt'); $S.Last = $S.Out + '.txt' }
  if (Test-Path ($S.Out + '.json')) { $sum = [IO.File]::ReadAllText($S.Out + '.json') | ConvertFrom-Json; $done = [int]$sum.done }
  Save-Result $S.Cfg.Dir $S.Batch.batchId $done $log
  $bad = Send-Results $S.Cfg.Dir $S.Cfg.Token
  $t = "Πέρασαν $done από $total τιμολόγια."
  if ($sum -and @($sum.aside).Count) { $t += " Στην άκρη: $(@($sum.aside).Count)." } elseif ($done -lt $total) { $t += ' Σταμάτησε πριν τελειώσει.' }
  $fresh = @(); if ($sum) { $fresh = @($sum.prices | Where-Object { $_ }) }
  if ($fresh.Count) { $S.Dear = Merge-Dear $S.Dear $fresh; Save-Dear $S.Cfg.Dir $S.Dear; Fill-Dear; if ($S.Dear.Count) { $tabs.SelectedTab = $t2; $t += " Ακρίβυναν $($fresh.Count) είδη: τίκαρε όσα θέλεις, γράψε τη λιανική και πάτα «Αλλαγή τιμών»." } }
  if ($bad) { $t += ' Η αναφορά θα σταλεί μόλις υπάρξει σύνδεση.' }
  $S.Batch = $null; $list.Items.Clear(); $more = @($S.Stores | Where-Object { Has-Work $_ } | ForEach-Object { $_.Store }); if ($more.Count) { $t += " Περιμένει και: $($more -join ', ')." }
  Fill-Stores; Say $t; Buttons; Show-Front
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
$change.Add_Click({ Start-Prices }); $group.Add_Click({ Show-Message })
$keep.Add_Click({ $null = $grid.EndEdit(); $out = @(Ticked | ForEach-Object { $_ } | ForEach-Object { [string]$_.Tag.Name }); $S.Dear = @($S.Dear | Where-Object { $out -notcontains [string]$_.Name }); Save-Dear $S.Cfg.Dir $S.Dear; Fill-Dear })
$pick.Add_SelectedIndexChanged({
  if ($S.Filling -or $pick.SelectedIndex -lt 0) { return }
  if ($pick.SelectedIndex -lt $S.Stores.Count) { Show-Store $S.Stores[$pick.SelectedIndex]; return }
  $c = Pair $null; if ($c) { Show-Store $c; Check-Now $true } else { Fill-Stores }
})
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
  $S.Stores = Read-Stores $Dir; foreach ($c in $S.Stores) { $c.Dear = Read-Dear $c.Dir }
  if (-not $S.Stores.Count -and -not (Pair $null)) { $S.Quit = $true; $f.Close(); return }
  try { Show-Store $S.Stores[0]; Check-Now $true } catch {
    # Αμέσως μετά από ενημέρωση σημαίνει ότι η νέα έκδοση δεν δουλεύει
    if (Test-Path (Join-Path $Dir 'enimerosi.json')) { $S.Code = 43; $S.Quit = $true; $f.Close(); return }
    Say "Κάτι πήγε στραβά: $($_.Exception.Message)"
  }
  $hour.Start()
  if ($Quiet -and -not @($S.Stores | Where-Object { Has-Work $_ }).Count -and -not $S.Quit) { $f.Hide() }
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
