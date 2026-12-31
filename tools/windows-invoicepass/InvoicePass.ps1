# InvoicePass - το παράθυρο του καταστήματος. Το ανοίγει το ekkinisi.ps1.
# Κωδικοί εξόδου: 42 = μπήκε νέα έκδοση, ξανάνοιξέ με. 43 = η νέα έκδοση δεν δουλεύει, γύρισε στην προηγούμενη.
param([switch]$Quiet)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, Microsoft.VisualBasic
[Windows.Forms.Application]::EnableVisualStyles()
. (Join-Path $PSScriptRoot 'syndesi.ps1')
$Dir = $PSScriptRoot
$first = $false; $mutex = New-Object Threading.Mutex ($true, 'Local\InvoicePass', [ref]$first)
$call = New-Object Threading.EventWaitHandle ($false, 'AutoReset', 'Local\InvoicePassShow')
# Τρέχει ήδη: δείχνει το παράθυρο που υπάρχει, αντί για μήνυμα
if (-not $first) { $null = $call.Set(); exit }
$showMe = Join-Path $PSScriptRoot 'deixe.txt'; $wasOpen = Test-Path $showMe; if ($wasOpen) { Remove-Item $showMe -Force }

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
$tabs = New-Object Windows.Forms.TabControl; $tabs.SetBounds(16, 118, 728, 298); $tabs.Font = Font 11; $auto = New-Object Windows.Forms.CheckBox; $auto.Text = 'Αυτόματα κάθε 4 ώρες: myDATA και φωτογραφίες Viber'; $auto.Font = Font 9; $auto.AutoSize = $true; $auto.Location = New-Object Drawing.Point 18, 478
$t1 = New-Object Windows.Forms.TabPage 'Τιμολόγια'; $t2 = New-Object Windows.Forms.TabPage 'Ακρίβυναν'; $t3 = New-Object Windows.Forms.TabPage 'Από myDATA και φωτογραφίες'; $tabs.TabPages.AddRange(@($t1, $t2, $t3))
$pics = New-Object Windows.Forms.ListView; $pics.Dock = 'Fill'; $pics.View = 'Details'; $pics.FullRowSelect = $true; $pics.MultiSelect = $false; $pics.Font = Font 10; $pics.HeaderStyle = 'Nonclickable'; $t3.Controls.Add($pics)
foreach ($c in @(@('Προμηθευτής', 230, 'Left'), @('Αριθμός', 80, 'Left'), @('Ημερομηνία', 90, 'Left'), @('Σύνολο', 80, 'Right'), @('Κατάσταση', 215, 'Left'))) { $null = $pics.Columns.Add($c[0], $c[1], $c[2]) }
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
$mine = Button 'Από myDATA' 16 118 $true; $photo = Button 'Φωτογραφία' 138 114 $false; $viber = Button 'Viber' 256 62 $false; $qr = Button 'Κινητό QR' 322 98 $false
$ready = Button 'Πέρασμα έτοιμων' 566 178 $true; $ready.Font = Font 11 'Bold'; $ready.SetBounds(566, 84, 178, 34); $ready.Visible = $false; $f.Controls.Add($ready)
foreach ($b in $mine, $photo, $viber, $qr) { $b.Font = Font 10 $(if ($b -eq $mine) { 'Bold' } else { 'Regular' }); $b.Visible = $false }; $f.Controls.AddRange(@($mine, $photo, $viber, $qr))
$self = New-Object Windows.Forms.CheckBox; $self.Text = 'Πέρασμα χωρίς «Ναι»'; $self.Font = Font 9; $self.AutoSize = $true; $self.Location = New-Object Drawing.Point 560, 478
$f.Controls.AddRange(@($auto, $self, $head, $msg, $tabs, $yes, $later, $check, $report, $change, $group, $keep))
$tray = New-Object Windows.Forms.NotifyIcon; $tray.Icon = [Drawing.SystemIcons]::Information; $tray.Text = "InvoicePass $IpVersion"; $tray.Visible = $true
$menu = New-Object Windows.Forms.ContextMenuStrip; $mOpen = $menu.Items.Add('Άνοιγμα'); $mAuto = $menu.Items.Add('Αυτόματα κάθε 4 ώρες'); $mExit = $menu.Items.Add('Έξοδος'); $tray.ContextMenuStrip = $menu

$S = @{ Stores = @(); Shown = $null; Filling = $false; Code = 0; UpdateNote = ''; Cfg = $null; Batch = $null; Read = $null; Reading = $false; Pricing = $null; Dear = @(); Proc = $null; Quit = $false; Last = ''; Auto = $null; Queue = $null; Hits = 0; Fails = @{}; Chain = $false; Skipped = @(); Wait = 0; Before = '' }
function Say([string]$t) { $msg.Text = $t; $f.Refresh() }
function Euro($v) { return ([decimal]$v).ToString('N2', [Globalization.CultureInfo]::GetCultureInfo('el-GR')) + ' €' }
function Buttons { $run = [bool]$S.Proc; $yes.Enabled = ([bool]$S.Batch -or [bool]$S.Read) -and -not $run; $yes.Text = $(if ($S.Read -and -not $S.Batch) { 'Ναι, διάβασε' } else { 'Ναι, να περαστούν' }); $later.Enabled = $yes.Enabled; $check.Enabled = -not $run; $pick.Enabled = -not $run; $report.Enabled = -not $run -and ([bool]$S.Last -or $tabs.SelectedTab -eq $t3); Pick-Tab }
function Money($v) { return ([decimal]$v).ToString('N2', [Globalization.CultureInfo]::GetCultureInfo('el-GR')) }
# Ξαναγεμίζει τη λίστα κρατώντας τα τικ και τις τιμές που έχει ήδη γράψει ο χρήστης
function Fill-Dear {
  $typed = @{}; foreach ($row in $grid.Rows) { $typed[[string]$row.Tag.Name] = @([bool]$row.Cells[0].Value, [string]$row.Cells[6].Value) }
  $grid.Rows.Clear()
  foreach ($x in $S.Dear) {
    $on = [bool]$x.Want; $v = Money (Same-Profit $x); if ($typed.ContainsKey([string]$x.Name)) { $on = $typed[[string]$x.Name][0]; $v = $typed[[string]$x.Name][1] }
    $k = $grid.Rows.Add($on, [string]$x.Name, (Money $x.Old), (Money $x.New), (Money $x.Sale), "$(Profit $x ([double]$x.Sale))%", $v); $grid.Rows[$k].Tag = $x; $grid.Rows[$k].Cells[1].ToolTipText = "$($x.From)"
  }
  $t2.Text = $(if ($S.Dear.Count) { "Ακρίβυναν ($($S.Dear.Count))" } else { 'Ακρίβυναν' }); Pick-Tab
}
function Ticked { return , @($grid.Rows | Where-Object { [bool]$_.Cells[0].Value }) }
function Pick-Tab {
  $p = $tabs.SelectedTab -eq $t2; $w = $tabs.SelectedTab -eq $t3; foreach ($b in $yes, $later) { $b.Visible = -not $p -and -not $w }; foreach ($b in $mine, $photo, $viber, $qr, $ready) { $b.Visible = $w; $b.Enabled = -not $S.Proc -and [bool]$S.Cfg }; $change.Visible = $p; $keep.Visible = $p; $group.Visible = $p; $msg.Width = $(if ($w) { 540 } else { 728 })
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
  if ($next) { $next.Stop() }
  Use-Store $c; if ($S.Shown -ne $c) { $S.Shown = $c; $grid.Rows.Clear(); Fill-Dear; $pics.Items.Clear(); if ($tabs.SelectedTab -eq $t3) { Load-Photos } }; $list.Items.Clear(); $t = $c.Note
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
      # Αν το παράθυρο ήταν ανοιχτό, ανοίγει πάλι μετά την ενημέρωση
      if (-not $why -and $f.Visible -and $f.WindowState -ne 'Minimized') { try { [IO.File]::WriteAllText($showMe, '1') } catch { } }
      if (-not $why) { $S.Code = 42; $S.Quit = $true; $f.Close(); return }
      $S.UpdateNote = "Η έκδοση $($r.Data.latest) δεν μπήκε: $why."
    } else { $S.UpdateNote = '' }
    $S.Batch = $r.Data.batch; $S.Read = $r.Data.read; $c.TaxId = [string]$r.Data.taxId; $c.Central = [bool]$r.Data.central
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
  $name = Save-ReadAsk $S.Cfg.Dir $S.Read $S.Cfg.StoreRegex ([string]$r.Data.from) @($r.Data.have | Where-Object { $_ })
  Say 'Διαβάζω από το Kiosk Manager. Μην αγγίξεις ποντίκι και πληκτρολόγιο.'
  $S.Out = Join-Path $S.Cfg.Dir ('apotelesma-' + [IO.Path]::GetFileNameWithoutExtension($name)); $S.Reading = $true
  $f.WindowState = 'Minimized'
  $S.Proc = Start-Process powershell.exe -PassThru -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$(Join-Path $Dir 'perasma.ps1')`"", '-File', $name, '-Auto', '-Dir', "`"$($S.Cfg.Dir)`"", '-ReadOnly'
  Buttons; $watch.Start()
}
# Ζητά και ξεκινά αμέσως το διάβασμα του myDATA. Ό,τι λείπει από το Kiosk Manager εμφανίζεται μετά στη λίστα.
function Start-Mine {
  if ($S.Proc -or -not $S.Cfg) { return }
  # Κατάστημα του MyWorkStation: τα τιμολόγια του myDATA είναι ήδη στον server, δεν χρειάζεται το ποντίκι
  if ($S.Cfg.Central) { Say 'Φέρνω τα τιμολόγια του myDATA από το MyWorkStation...'; Load-Photos; Say "$($S.Cfg.Store): η λίστα ενημερώθηκε. Διπλό κλικ σε ένα τιμολόγιο για να δεις τα είδη του."; return }
  if ([Windows.Forms.MessageBox]::Show("Θα διαβάσω το myDATA στο Kiosk Manager του «$($S.Cfg.Store)» και θα δείξω εδώ όσα τιμολόγια λείπουν. $(if ($S.Auto.Pass) { 'Μετά περνάω, χωρίς πληρωμή, όσα ξέρει ολόκληρα το Kiosk Manager.' } else { 'Δεν περνάω τίποτα.' })`r`n`r`nΘέλει περίπου 5 λεπτά χωρίς ποντίκι και πληκτρολόγιο. Να ξεκινήσω;", 'InvoicePass', 'YesNo', 'Question') -ne 'Yes') { return }
  $null = Begin-Mine
}
function Begin-Mine {
  $r = Call-Server '/device/reads' @{} $S.Cfg.Token; if (-not $r.Ok) { Say "$($S.Cfg.Store): $($r.Error)"; return $false }
  $S.Read = $r.Data.read; Start-Read; return [bool]$S.Proc
}
# --- Αυτόματα κάθε 4 ώρες ---
# Το myDATA θέλει το ποντίκι: ξεκινά μόνο όταν δεν δουλεύει κανείς εδώ και 5 λεπτά, με το Kiosk Manager ανοιχτό και την οθόνη ξεκλείδωτη, και αφού προειδοποιήσει ένα λεπτό.
# Διαβάζει μόνο. Τίποτα δεν περνάει στο Kiosk Manager χωρίς το «Ναι» του χρήστη.
function Auto-Tick {
  if (-not $S.Auto.On -or $S.Proc -or $S.Quit -or $S.Queue -or -not $S.Stores.Count -or @([Windows.Forms.Application]::OpenForms | Where-Object { $_ -ne $f }).Count) { return }
  $now = Get-Date
  if (Is-Due $S.Auto 'viber' $now) { $S.Auto.Next['viber'] = $now.AddHours(4).Ticks; Save-Auto $Dir $S.Auto; Auto-Viber; return }
  $due = @($S.Stores | Where-Object { Is-Due $S.Auto ([string]$_.Store) $now }); if (-not $due.Count -or (Idle-Seconds) -lt 300 -or (Screen-Locked)) { return }
  $open = Open-Kiosks; $due = @($due | Where-Object { $c = $_; @($open | Where-Object { $_ -match $c.StoreRegex }).Count -eq 1 }); if (-not $due.Count) { return }
  $c = $due[0]; $key = [string]$c.Store; $S.Auto.Next[$key] = $now.AddHours(1).Ticks; Save-Auto $Dir $S.Auto
  $r = Call-Server '/device/reads' @{ peek = $true } $c.Token; if (-not $r.Ok) { return }
  if ($r.Data.fresh) { $S.Auto.Next[$key] = $now.AddHours(2).Ticks; Save-Auto $Dir $S.Auto; return }
  if (-not (Ask-Auto $c)) { return }
  Show-Store $c; if (Begin-Mine) { $S.Auto.Next[$key] = (Get-Date).AddHours(4).Ticks; Save-Auto $Dir $S.Auto }
}
# Χωρίς απάντηση σε ένα λεπτό προχωρά. Αν κάποιος κουνήσει το ποντίκι, το αφήνει για μία ώρα αργότερα.
function Ask-Auto($c, [int]$pass = 0) {
  $q = New-Object Windows.Forms.Form; $q.Text = 'InvoicePass - Αυτόματος έλεγχος'; $q.ClientSize = New-Object Drawing.Size 480, 170; $q.StartPosition = 'CenterScreen'; $q.FormBorderStyle = 'FixedDialog'; $q.MaximizeBox = $false; $q.MinimizeBox = $false; $q.TopMost = $true; $q.AutoScaleMode = 'Dpi'
  $l = New-Object Windows.Forms.Label; $l.Font = Font 11; $l.SetBounds(16, 14, 448, 88)
  $go = New-Object Windows.Forms.Button; $go.Text = 'Τώρα'; $go.Font = Font 11; $go.FlatStyle = 'Flat'; $go.SetBounds(16, 114, 216, 42); $go.DialogResult = 'OK'
  $no = New-Object Windows.Forms.Button; $no.Text = 'Όχι τώρα'; $no.Font = Font 11; $no.FlatStyle = 'Flat'; $no.SetBounds(248, 114, 216, 42); $no.DialogResult = 'Cancel'; $q.CancelButton = $no
  $st = @{ Left = $(if ($pass) { 30 } else { 60 }) }; $free = $(if ($pass) { 20 } else { 50 }); $then = $(if ($S.Auto.Pass) { 'Μετά περνάω όσα ξέρει ολόκληρα το Kiosk Manager.' } else { 'Δεν περνάω τίποτα.' }); $say = { $l.Text = "Σε $($st.Left) δευτερόλεπτα ψάχνω στο myDATA ποια τιμολόγια λείπουν από το «$($c.Store)».`r`nΘέλω το ποντίκι για περίπου 5 λεπτά. $then"; if ($pass) { $l.Text = "Σε $($st.Left) δευτερόλεπτα περνάω $pass τιμολόγια στο «$($c.Store)», χωρίς πληρωμή.`r`nΘέλω το ποντίκι για περίπου $([Math]::Max(3, 2 * $pass)) λεπτά." } }; & $say
  $k = New-Object Windows.Forms.Timer; $k.Interval = 1000
  $k.Add_Tick({ $st.Left--; & $say; if ($st.Left -le 0) { $q.DialogResult = $(if ((Idle-Seconds) -ge $free) { 'OK' } else { 'Cancel' }) } })
  $q.Controls.AddRange(@($l, $go, $no)); $k.Start(); $a = $q.ShowDialog(); $k.Stop(); $k.Dispose(); $q.Dispose(); return $a -eq 'OK'
}
# Φωτογραφίες που κατέβασε το Viber: διαβάζονται εδώ, μία κάθε φορά, και φεύγουν μόνο όσες γράφουν το ΑΦΜ ενός συνδεμένου καταστήματος
function Viber-Folder {
  $c = Read-Folder $Dir; if ($c -and (Test-Path -LiteralPath $c.Path)) { return $c }
  $guess = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'ViberDownloads'; if (-not (Test-Path $guess)) { return $null }
  Save-Folder $Dir $guess ([DateTime]::UtcNow.AddDays(-3).Ticks); return (Read-Folder $Dir)
}
function Auto-Viber {
  $c = Viber-Folder; if (-not $c) { return }; if (-not (Ocr-Engine)) { Viber-Photos $false; return }
  $new = @((New-Photos $c $S.Auto.Sent) | Where-Object { $S.Auto.Seen -notcontains $_.Name }); if (-not $new.Count) { return }
  $S.Queue = New-Object Collections.Queue; foreach ($x in $new) { $S.Queue.Enqueue($x) }; $S.Hits = 0; $eyes.Start()
}
function Auto-Photo {
  if ($S.Proc) { return }
  if (-not $S.Queue -or -not $S.Queue.Count) {
    $eyes.Stop(); $S.Queue = $null; if ($S.Hits) { $tray.ShowBalloonTip(8000, 'InvoicePass', "Βρήκα $($S.Hits) τιμολόγια στις φωτογραφίες του Viber και διαβάζονται.", 'Info'); if ($tabs.SelectedTab -eq $t3) { Load-Photos } }; return
  }
  $eyes.Stop(); $x = $S.Queue.Dequeue()
  try {
    $c = Photo-Store $x.FullName $S.Stores
    if (-not $c) { $S.Auto.Seen += $x.Name } else {
      try { $null = Keep-Photo $x.FullName ([string]$c.Store) } catch { }
      $r = Call-Server '/device/photos/add' @{ images = @(Photo-Text $x.FullName); source = 'VIBER' } $c.Token
      if ($r.Ok) { $S.Auto.Sent += $x.Name; if (-not $r.Data.again) { $S.Hits++ } } elseif ($r.Status -eq 400) { $S.Auto.Seen += $x.Name }
    }
  } catch { if ($x.CreationTimeUtc -lt [DateTime]::UtcNow.AddHours(-1)) { $S.Auto.Seen += $x.Name } }
  Save-Auto $Dir $S.Auto; $eyes.Start()
}
function End-Read {
  $mydata = [bool]$S.Read -and [string]$S.Read.what -match 'mydata'
  $watch.Stop(); $S.Proc = $null; $S.Reading = $false; $S.Read = $null; Fill-Stores
  if (Test-Path ($S.Out + '.txt')) { $S.Last = $S.Out + '.txt' }
  # Kiosk Manager χωρίς myDATA: δεν ξαναζητά το ποντίκι κάθε 4 ώρες για κάτι που δεν υπάρχει, παρά σε ένα μήνα. Σε άλλη αποτυχία ξαναδοκιμάζει σε μία ώρα, και μετά από τρεις στη σειρά αύριο.
  $why = ''; if ($mydata -and (Test-Path ($S.Out + '.txt'))) { $why = [IO.File]::ReadAllText($S.Out + '.txt') }
  if ($why -and $why -notmatch 'myDATA: \d+ περασμένα') { $S.Fails[[string]$S.Cfg.Store] = 1 + [int]$S.Fails[[string]$S.Cfg.Store]; $S.Auto.Next[[string]$S.Cfg.Store] = (Get-Date).AddHours((Retry-Hours $why $S.Fails[[string]$S.Cfg.Store])).Ticks; Save-Auto $Dir $S.Auto } elseif ($mydata) { $S.Fails[[string]$S.Cfg.Store] = 0 }
  $none = $why -match 'δεν έχει πλακίδιο myDATA'
  Say 'Στέλνω τα στοιχεία...'; $bad = Send-Results $S.Cfg.Dir $S.Cfg.Token
  if ($bad) { Say "Τα στοιχεία δεν στάλθηκαν ακόμα: $bad" } else { Say 'Το διάβασμα τελείωσε και τα στοιχεία στάλθηκαν.'; if ($mydata) { $tabs.SelectedTab = $t3; Load-Photos; Say "$($S.Cfg.Store): το διάβασμα τελείωσε. Διπλό κλικ σε ένα τιμολόγιο της λίστας για να δεις τα είδη του." }; if ($none) { Say "$($S.Cfg.Store): αυτό το Kiosk Manager δεν έχει myDATA. Τα τιμολόγιά του έρχονται από φωτογραφίες." } elseif ($why -and $why -notmatch 'myDATA: \d+ περασμένα') { Say "$($S.Cfg.Store): το myDATA δεν διαβάστηκε. Πάτα «Αναφορά» για να δεις γιατί." } }
  Buttons; Show-Front
  if ($mydata -and -not $bad -and $why -match 'myDATA: \d+ περασμένα') { Auto-Pass }
}
# --- Φωτογραφίες: ανεβαίνουν στον server, διαβάζονται εκεί και εδώ φαίνεται τι βγήκε. Δεν περνάει τίποτα στο Kiosk Manager. ---
function Photo-State($p) {
  if ($p.status -in 'NEW', 'READING') { return 'Διαβάζεται...' }
  switch ([string]$p.pass) { 'READY' { return 'Περιμένει το «Ναι» σου στα Τιμολόγια' } 'RUNNING' { return 'Περνάει τώρα' } 'DONE' { return 'Πέρασε στο Kiosk Manager' } 'PARTIAL' { return 'Δεν πέρασε. Δες την αναφορά' } }
  if ($p.status -eq 'FAILED') { return [string]$p.error }
  if (@($p.why).Count) { return 'Θέλει έλεγχο: ' + (@($p.why) -join ', ') }
  if ([string]$p.source -eq 'MYDATA') { return "Από myDATA, $($p.lines) είδη" }
  return "Διαβάστηκε, $($p.lines) είδη"
}
function Load-Photos {
  $slow.Stop(); if (-not $S.Cfg) { return }
  $slow.Interval = 60000; $r = Call-Server '/device/photos' @{} $S.Cfg.Token; if (-not $r.Ok) { Say "$($S.Cfg.Store): $($r.Error)"; $slow.Start(); return }
  # Ό,τι στέλνουν από το κινητό εμφανίζεται μόνο του: όσο είναι ανοιχτή η καρτέλα, κοιτά κάθε 15 δευτερόλεπτα, και κάθε 6 όσο διαβάζεται κάτι
  $all = @($r.Data.photos); $slow.Interval = $(if (@($all | Where-Object { $_.status -in 'NEW', 'READING' }).Count) { 6000 } else { 15000 }); $slow.Start()
  $sig = "$($S.Cfg.Store)|" + (ConvertTo-Json @($all) -Depth 5 -Compress); if ($sig -eq $S.PicSig -and $pics.Items.Count -eq $all.Count) { return }; $S.PicSig = $sig
  $keep = ''; if ($pics.SelectedItems.Count) { $keep = [string]$pics.SelectedItems[0].Tag }
  $pics.BeginUpdate(); $pics.Items.Clear()
  foreach ($p in $all) {
    $n = [string]$p.supplier; if (-not $n) { $n = "Φωτογραφία $($p.at)" }; $i = New-Object Windows.Forms.ListViewItem $n; $i.Tag = [string]$p.photoId
    $day = [string]$p.date; if ($day -match '^(\d{4})-(\d\d)-(\d\d)$') { $day = "$($Matches[3])/$($Matches[2])/$($Matches[1])" }; $sum = ''; if ($null -ne $p.gross) { $sum = Euro $p.gross }
    foreach ($x in [string]$p.number, $day, $sum, (Photo-State $p)) { $null = $i.SubItems.Add([string]$x) }
    if ($p.status -eq 'FAILED' -or @($p.why).Count) { $i.ForeColor = [Drawing.Color]::FromArgb(160, 80, 0) }
    $null = $pics.Items.Add($i); if ($i.Tag -eq $keep) { $i.Selected = $true }
  }
  $pics.EndUpdate()
}
function Send-Photos($paths, [bool]$one) {
  $paths = @($paths); if (-not $paths.Count) { return }; $sets = New-Object Collections.ArrayList
  if ($one) { $null = $sets.Add($paths) } else { foreach ($x in $paths) { $null = $sets.Add(@($x)) } }
  $ok = 0; $bad = @(); $n = 0
  foreach ($set in $sets) {
    $n++; Say "Στέλνω $n από $($sets.Count)..."
    try { $r = Call-Server '/device/photos/add' @{ images = @($set | ForEach-Object { Photo-Text $_ }) } $S.Cfg.Token; if ($r.Ok) { $ok++ } else { $bad += $r.Error } } catch { $bad += "$([IO.Path]::GetFileName($set[0])): δεν ανοίγει ως φωτογραφία" }
  }
  $t = "$($S.Cfg.Store): στάλθηκαν $ok από $($sets.Count) τιμολόγια. Διαβάζονται, περίπου μισό λεπτό το καθένα."; if ($bad.Count) { $t += " $($bad[0])" }
  Load-Photos; Say $t
}
function One-Or-Many([int]$n) {
  if ($n -lt 2) { return $false }
  return [Windows.Forms.MessageBox]::Show("Διάλεξες $n φωτογραφίες.`r`n`r`nΕίναι όλες σελίδες του ΙΔΙΟΥ τιμολογίου;`r`n`r`nΝαι: ένα τιμολόγιο με $n σελίδες.`r`nΌχι: $n διαφορετικά τιμολόγια.", 'InvoicePass', 'YesNo', 'Question', 'Button2') -eq 'Yes'
}
function Choose-Photos {
  $d = New-Object Windows.Forms.OpenFileDialog; $d.Title = 'Φωτογραφίες τιμολογίων'; $d.Filter = 'Φωτογραφίες|*.jpg;*.jpeg;*.png'; $d.Multiselect = $true
  if ($d.ShowDialog() -ne 'OK') { return }; $one = One-Or-Many $d.FileNames.Count
  if ($one -and $d.FileNames.Count -gt 6) { $null = [Windows.Forms.MessageBox]::Show('Έως 6 σελίδες σε κάθε τιμολόγιο.', 'InvoicePass'); return }
  Send-Photos $d.FileNames $one
}
# Νέες φωτογραφίες από τον φάκελο του Viber. Στέλνονται μόνο όσες τικάρει ο χρήστης, γιατί στον ίδιο φάκελο μπαίνουν και προσωπικές.
function Viber-Photos([bool]$byUser) {
  $c = Read-Folder $Dir
  if (-not $c -or -not (Test-Path -LiteralPath $c.Path)) {
    if (-not $byUser) { return }
    $null = [Windows.Forms.MessageBox]::Show("Διάλεξε τον φάκελο όπου το Viber αποθηκεύει τις φωτογραφίες, συνήθως «ViberDownloads» μέσα στα Έγγραφα.`r`n`r`nΣτο Viber: Ρυθμίσεις, Πολυμέσα, και ενεργή η αυτόματη λήψη φωτογραφιών.", 'InvoicePass')
    $d = New-Object Windows.Forms.FolderBrowserDialog; $guess = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'ViberDownloads'; if (Test-Path $guess) { $d.SelectedPath = $guess }
    if ($d.ShowDialog() -ne 'OK') { return }; $c = @{ Path = $d.SelectedPath; Since = [DateTime]::UtcNow.AddDays(-3).Ticks }; Save-Folder $Dir $c.Path $c.Since
  }
  $new = New-Photos $c $S.Auto.Sent; if (-not $new.Count) { if ($byUser) { Say 'Δεν υπάρχουν νέες φωτογραφίες στον φάκελο του Viber.' }; return }
  if (-not $byUser) { $tray.ShowBalloonTip(8000, 'InvoicePass', "Ήρθαν $($new.Count) νέες φωτογραφίες στο Viber. Άνοιξε την καρτέλα «Από myDATA και φωτογραφίες», «Viber», για να διαλέξεις ποιες είναι τιμολόγια.", 'Info'); return }
  $q = New-Object Windows.Forms.Form; $q.Text = "InvoicePass - Φωτογραφίες από το Viber, $($S.Cfg.Store)"; $q.ClientSize = New-Object Drawing.Size 760, 560; $q.StartPosition = 'CenterScreen'; $q.FormBorderStyle = 'FixedDialog'; $q.MaximizeBox = $false; $q.MinimizeBox = $false; $q.AutoScaleMode = 'Dpi'
  $l = New-Object Windows.Forms.Label; $l.Text = "Τίκαρε ποιες είναι τιμολόγια για «$($S.Cfg.Store)». Οι υπόλοιπες δεν στέλνονται πουθενά."; $l.Font = Font 11; $l.SetBounds(14, 12, 732, 28)
  $il = New-Object Windows.Forms.ImageList; $il.ImageSize = New-Object Drawing.Size 128, 160; $il.ColorDepth = 'Depth24Bit'; $lv = New-Object Windows.Forms.ListView; $lv.View = 'LargeIcon'; $lv.CheckBoxes = $true; $lv.LargeImageList = $il; $lv.SetBounds(14, 44, 732, 446)
  foreach ($x in $new) {
    try { $ms = New-Object IO.MemoryStream (, [IO.File]::ReadAllBytes($x.FullName)); $im = [Drawing.Image]::FromStream($ms); $b = New-Object Drawing.Bitmap 128, 160; $g = [Drawing.Graphics]::FromImage($b); $g.Clear([Drawing.Color]::White); $k = [Math]::Min(128 / $im.Width, 160 / $im.Height); $g.DrawImage($im, [int]((128 - $im.Width * $k) / 2), [int]((160 - $im.Height * $k) / 2), [int]($im.Width * $k), [int]($im.Height * $k)); $g.Dispose(); $im.Dispose(); $ms.Dispose() } catch { continue }
    $il.Images.Add($b); $i = New-Object Windows.Forms.ListViewItem ($x.CreationTime.ToString('d/M HH:mm')), ($il.Images.Count - 1); $i.Tag = $x.FullName; $null = $lv.Items.Add($i)
  }
  $go = New-Object Windows.Forms.Button; $go.Text = 'Αποστολή'; $go.Font = Font 12 'Bold'; $go.FlatStyle = 'Flat'; $go.BackColor = $blue; $go.ForeColor = 'White'; $go.SetBounds(14, 502, 240, 44); $go.DialogResult = 'OK'
  $no = New-Object Windows.Forms.Button; $no.Text = 'Καμία δεν είναι τιμολόγιο'; $no.Font = Font 11; $no.FlatStyle = 'Flat'; $no.SetBounds(266, 502, 240, 44); $no.DialogResult = 'Ignore'
  $end = New-Object Windows.Forms.Button; $end.Text = 'Αργότερα'; $end.Font = Font 11; $end.FlatStyle = 'Flat'; $end.SetBounds(518, 502, 228, 44); $end.DialogResult = 'Cancel'; $q.CancelButton = $end
  $q.Controls.AddRange(@($l, $lv, $go, $no, $end)); $a = $q.ShowDialog(); $pick = @($lv.CheckedItems | ForEach-Object { [string]$_.Tag }); $q.Dispose(); $il.Dispose()
  if ($a -eq 'Cancel' -or ($a -eq 'OK' -and -not $pick.Count)) { return }
  if ($a -eq 'OK') { foreach ($x in $pick) { try { $null = Keep-Photo $x ([string]$S.Cfg.Store) } catch { } }; $one = $false; if ($pick.Count -le 6) { $one = One-Or-Many $pick.Count }; Send-Photos $pick $one }
  Save-Folder $Dir $c.Path $new[0].CreationTimeUtc.Ticks
}
function Show-Qr {
  $r = Call-Server '/device/photos/qr' @{} $S.Cfg.Token; if (-not $r.Ok) { Say $r.Error; return }
  $q = New-Object Windows.Forms.Form; $q.Text = "InvoicePass - Κινητό, $($S.Cfg.Store)"; $q.ClientSize = New-Object Drawing.Size 460, 600; $q.StartPosition = 'CenterScreen'; $q.FormBorderStyle = 'FixedDialog'; $q.MaximizeBox = $false; $q.MinimizeBox = $false; $q.AutoScaleMode = 'Dpi'
  $l = New-Object Windows.Forms.Label; $l.Text = "Σκάναρε με την κάμερα του κινητού και βγάλε φωτογραφία το τιμολόγιο. Ισχύει μόνο για «$($S.Cfg.Store)»."; $l.Font = Font 11; $l.SetBounds(16, 12, 428, 64)
  $x = New-Object Windows.Forms.PictureBox; $x.SizeMode = 'Zoom'; $x.SetBounds(30, 80, 400, 400); $b64 = [string]$r.Data.png; $S.Png = [Convert]::FromBase64String($b64); $x.Image = [Drawing.Image]::FromStream((New-Object IO.MemoryStream (, $S.Png)))
  $keepIt = New-Object Windows.Forms.Button; $keepIt.Text = 'Αποθήκευση εικόνας'; $keepIt.Font = Font 11; $keepIt.FlatStyle = 'Flat'; $keepIt.SetBounds(16, 494, 208, 44)
  $renew = New-Object Windows.Forms.Button; $renew.Text = 'Νέο QR'; $renew.Font = Font 11; $renew.FlatStyle = 'Flat'; $renew.SetBounds(236, 494, 208, 44)
  $m = New-Object Windows.Forms.Label; $m.Text = 'Με «Νέο QR» το παλιό σταματά να ισχύει.'; $m.Font = Font 9; $m.SetBounds(16, 550, 428, 30)
  $keepIt.Add_Click({ $d = New-Object Windows.Forms.SaveFileDialog; $d.Filter = 'Εικόνα|*.png'; $d.FileName = 'InvoicePass-QR.png'; if ($d.ShowDialog() -eq 'OK') { [IO.File]::WriteAllBytes($d.FileName, $S.Png) } })
  $renew.Add_Click({ if ([Windows.Forms.MessageBox]::Show('Το παλιό QR θα σταματήσει να ισχύει σε όλα τα κινητά. Να βγει καινούριο;', 'InvoicePass', 'YesNo', 'Question', 'Button2') -eq 'Yes') { $n = Call-Server '/device/photos/qr' @{ renew = $true } $S.Cfg.Token; if ($n.Ok) { $S.Png = [Convert]::FromBase64String([string]$n.Data.png); $x.Image = [Drawing.Image]::FromStream((New-Object IO.MemoryStream (, $S.Png))) } else { $m.Text = $n.Error } } })
  $q.Controls.AddRange(@($l, $x, $keepIt, $renew, $m)); $null = $q.ShowDialog(); $q.Dispose()
}
# Ποια κάρτα είναι μια γραμμή του τιμολογίου. Η επιλογή αποθηκεύεται στον server και ισχύει για κάθε επόμενο τιμολόγιο του ίδιου προμηθευτή. $true αν άλλαξε κάτι.
function Choose-Card([string]$id, [int]$n, $x) {
  $q = New-Object Windows.Forms.Form; $q.Text = 'InvoicePass - Ποια κάρτα είναι;'; $q.ClientSize = New-Object Drawing.Size 820, 520; $q.StartPosition = 'CenterScreen'; $q.FormBorderStyle = 'FixedDialog'; $q.MaximizeBox = $false; $q.MinimizeBox = $false; $q.AutoScaleMode = 'Dpi'
  $qty = ''; if ($null -ne $x.quantity) { $qty = "$($x.quantity) $($x.unit)".Trim() }; $net = ''; if ($null -ne $x.net) { $net = "$(Money $x.net) €" }
  $l = New-Object Windows.Forms.Label; $l.Text = "$($x.name)`r`nΣτο τιμολόγιο: $qty, αξία $net"; $l.Font = Font 12 'Bold'; $l.SetBounds(14, 10, 792, 52)
  $find = New-Object Windows.Forms.TextBox; $find.Font = Font 12; $find.SetBounds(14, 68, 640, 30)
  $go = New-Object Windows.Forms.Button; $go.Text = 'Αναζήτηση'; $go.Font = Font 11; $go.FlatStyle = 'Flat'; $go.SetBounds(664, 66, 142, 34)
  $lv = New-Object Windows.Forms.ListView; $lv.View = 'Details'; $lv.FullRowSelect = $true; $lv.MultiSelect = $false; $lv.HideSelection = $false; $lv.Font = Font 11; $lv.HeaderStyle = 'Nonclickable'; $lv.SetBounds(14, 108, 792, 290)
  foreach ($c in @(@('Κάρτα στο Kiosk Manager', 480, 'Left'), @('Κωδικός', 110, 'Left'), @('Αγορά', 85, 'Right'), @('Λιανική', 85, 'Right'))) { $null = $lv.Columns.Add($c[0], $c[1], $c[2]) }
  $say = New-Object Windows.Forms.Label; $say.Font = Font 10; $say.ForeColor = [Drawing.Color]::FromArgb(160, 80, 0); $say.SetBounds(400, 408, 406, 42)
  $t = New-Object Windows.Forms.Label; $t.Text = 'Τεμάχια που έχει η κάθε μία:'; $t.Font = Font 11; $t.SetBounds(14, 414, 234, 26)
  $many = New-Object Windows.Forms.NumericUpDown; $many.Minimum = 1; $many.Maximum = 10000; $many.Font = Font 12; $many.SetBounds(250, 410, 90, 30); $many.Value = [Math]::Min(10000, [Math]::Max(1, [int]$x.pieces))
  $ok = New-Object Windows.Forms.Button; $ok.Text = 'Αυτή είναι'; $ok.Font = Font 12 'Bold'; $ok.FlatStyle = 'Flat'; $ok.BackColor = $blue; $ok.ForeColor = 'White'; $ok.SetBounds(14, 460, 220, 46); $ok.Enabled = $false
  $none = New-Object Windows.Forms.Button; $none.Text = 'Δεν υπάρχει, θέλει νέο είδος'; $none.Font = Font 11; $none.FlatStyle = 'Flat'; $none.SetBounds(246, 460, 280, 46)
  $end = New-Object Windows.Forms.Button; $end.Text = 'Άκυρο'; $end.Font = Font 11; $end.FlatStyle = 'Flat'; $end.SetBounds(656, 460, 150, 46); $end.DialogResult = 'Cancel'; $q.CancelButton = $end; $q.AcceptButton = $go
  $st = @{ Done = $false }
  $show = { param($cards) $lv.Items.Clear(); foreach ($c in @($cards)) { if (-not $c) { continue }; $i = New-Object Windows.Forms.ListViewItem ([string]$c.name); $i.Tag = $c; $buy = ''; if ($c.cost) { $buy = Money $c.cost }; $sale = ''; if ($c.sale) { $sale = Money $c.sale }; foreach ($v in [string]$c.code, $buy, $sale) { $null = $i.SubItems.Add($v) }; $null = $lv.Items.Add($i) }; $ok.Enabled = $false }
  $search = { if ($find.Text.Trim()) { $r = Call-Server '/device/cards' @{ q = $find.Text.Trim() } $S.Cfg.Token; if (-not $r.Ok) { $say.Text = $r.Error } else { & $show $r.Data.cards; $say.Text = $(if (@($r.Data.cards).Count) { '' } else { 'Δεν βρήκα κάρτα με αυτές τις λέξεις. Δοκίμασε λιγότερες.' }) } } }
  $save = { param($card, $code) $r = Call-Server "/device/photos/$id/choose" @{ line = $n; card = $card; cardCode = $code; pieces = [int]$many.Value } $S.Cfg.Token; if ($r.Ok) { $st.Done = $true; $q.Close() } else { $say.Text = $r.Error } }
  $take = { if ($lv.SelectedItems.Count) { $c = $lv.SelectedItems[0].Tag; $code = $null; if ($c.code) { $code = [string]$c.code }; & $save ([string]$c.name) $code } }
  $go.Add_Click({ & $search }); $lv.Add_SelectedIndexChanged({ $ok.Enabled = $lv.SelectedItems.Count -gt 0 }); $lv.Add_DoubleClick({ & $take }); $ok.Add_Click({ & $take })
  $none.Add_Click({ if ([Windows.Forms.MessageBox]::Show("Να σημειωθεί ότι το «$($x.name)» δεν υπάρχει και θέλει νέο είδος;", 'InvoicePass', 'YesNo', 'Question', 'Button2') -eq 'Yes') { & $save $null $null } })
  $near = @($x.near); if ($x.card) { $near = @($x.card) }; & $show $near
  $q.Controls.AddRange(@($l, $find, $go, $lv, $t, $many, $say, $ok, $none, $end)); $null = $q.ShowDialog(); $q.Dispose(); return $st.Done
}
function Card-Text($x) {
  switch ([string]$x.state) {
    'FOUND' { return "$(if ($x.by) { '✓ ' })$($x.card.name)" }
    'KIOSK' { return '✓ Την ξέρει το Kiosk Manager από τον κωδικό' }
    'CREATE' { return 'Θέλει νέο είδος' }
    'PENDING' { if ($x.likely) { return "Μάλλον: $($x.likely.name)" }; return 'Για επιβεβαίωση: ' + (@($x.near | Select-Object -First 2 | ForEach-Object { $_.name }) -join ' ή ') }
    'NEW' { return 'Δεν βρέθηκε. Διπλό κλικ για αναζήτηση' }
    default { return 'Δεν βρέθηκε στις αγορές. Θέλει διάβασμα ειδών' }
  }
}
# Τα στοιχεία ενός νέου είδους, συμπληρωμένα με την πρόταση. Γυρίζει ό,τι ενέκρινε ο χρήστης ή $null.
function Ask-Item($x, $cats, [string]$count) {
  $q = New-Object Windows.Forms.Form; $q.Text = "InvoicePass - Νέο είδος $count"; $q.ClientSize = New-Object Drawing.Size 640, 470; $q.StartPosition = 'CenterScreen'; $q.FormBorderStyle = 'FixedDialog'; $q.MaximizeBox = $false; $q.MinimizeBox = $false; $q.AutoScaleMode = 'Dpi'
  $at = @{ Y = 58 }; $put = { param([string]$t, $c) $l = New-Object Windows.Forms.Label; $l.Text = $t; $l.Font = Font 11; $l.SetBounds(14, ($at.Y + 4), 190, 26); $c.Font = Font 12; $c.SetBounds(210, $at.Y, $c.Tag, 30); $at.Y += 42; $q.Controls.AddRange(@($l, $c)) }
  $top = New-Object Windows.Forms.Label; $top.Font = Font 11 'Bold'; $top.SetBounds(14, 10, 612, 42); $top.Text = "Στο τιμολόγιο: $($x.text)`r`nΑγορά: $(if ($x.cost) { "$(([decimal]$x.cost).ToString('0.00##', [Globalization.CultureInfo]::GetCultureInfo('el-GR'))) € το τεμάχιο" } else { 'δεν διαβάζεται' })$(if ($x.markup) { ", συνηθισμένο κέρδος $($x.markup)%" })"; $q.Controls.Add($top)
  $name = New-Object Windows.Forms.TextBox; $name.Tag = 416; $name.MaxLength = 100; $name.Text = [string]$x.name; & $put 'Περιγραφή:' $name
  $cat = New-Object Windows.Forms.ComboBox; $cat.Tag = 416; $cat.DropDownStyle = 'DropDownList'; $cat.MaxDropDownItems = 20; foreach ($c in $cats) { $null = $cat.Items.Add([string]$c.category) }; & $put 'Κατηγορία:' $cat
  $sub = New-Object Windows.Forms.ComboBox; $sub.Tag = 416; $sub.DropDownStyle = 'DropDownList'; $sub.MaxDropDownItems = 20; & $put 'Υποκατηγορία:' $sub
  $vat = New-Object Windows.Forms.TextBox; $vat.Tag = 90; $vat.Text = ''; if ($null -ne $x.vat) { $vat.Text = ([decimal]$x.vat).ToString('0.##') }; & $put 'ΦΠΑ %:' $vat
  $sale = New-Object Windows.Forms.TextBox; $sale.Tag = 120; if ($x.sale) { $sale.Text = Money $x.sale }; & $put 'Λιανική (με ΦΠΑ):' $sale
  $staff = New-Object Windows.Forms.TextBox; $staff.Tag = 120; if ($x.staff) { $staff.Text = Money $x.staff }; & $put 'Τιμή προσωπικού:' $staff
  $bar = New-Object Windows.Forms.TextBox; $bar.Tag = 220; $bar.MaxLength = 40; & $put 'Barcode, αν το έχεις:' $bar
  $say = New-Object Windows.Forms.Label; $say.Font = Font 10; $say.ForeColor = [Drawing.Color]::FromArgb(160, 80, 0); $say.SetBounds(14, 356, 612, 42); $say.Text = 'Χωρίς barcode, βάζει δικό του το Kiosk Manager και το είδος μπαίνει στη λίστα που περιμένει το κανονικό.'; $q.Controls.Add($say)
  $subs = { $sub.Items.Clear(); $c = @($cats | Where-Object { [string]$_.category -eq [string]$cat.SelectedItem }); if ($c.Count) { foreach ($s in @($c[0].subs)) { $null = $sub.Items.Add([string]$s) } } }
  $cat.Add_SelectedIndexChanged({ & $subs })
  if ($x.category) { $cat.SelectedItem = [string]$x.category; & $subs; if ($x.sub) { $sub.SelectedItem = [string]$x.sub } }
  $sale.Add_Leave({ $v = Read-Money $sale.Text; if ($null -ne $v) { $staff.Text = Money (Staff-Price $v) } })
  $ok = New-Object Windows.Forms.Button; $ok.Text = 'Να ανοιχτεί'; $ok.Font = Font 12 'Bold'; $ok.FlatStyle = 'Flat'; $ok.BackColor = $blue; $ok.ForeColor = 'White'; $ok.SetBounds(14, 410, 250, 46)
  $end = New-Object Windows.Forms.Button; $end.Text = 'Όχι τώρα'; $end.Font = Font 11; $end.FlatStyle = 'Flat'; $end.SetBounds(426, 410, 200, 46); $end.DialogResult = 'Cancel'; $q.CancelButton = $end
  $st = @{ Out = $null; Sure = '' }
  $ok.Add_Click({
    $p = Read-Money $sale.Text; $e = Read-Money $staff.Text; $v = $null; if ($vat.Text.Trim() -match '^\d{1,2}([.,]\d{1,2})?$') { $v = [decimal]::Parse($vat.Text.Trim().Replace(',', '.'), [Globalization.CultureInfo]::InvariantCulture) }; $b = $bar.Text.Trim(); $n = ($name.Text -replace '\s+', ' ').Trim()
    if ($n.Length -lt 3) { $say.Text = 'Γράψε την περιγραφή.'; return }; if (-not $cat.SelectedItem -or -not $sub.SelectedItem) { $say.Text = 'Διάλεξε κατηγορία και υποκατηγορία.'; return }
    if ($null -eq $v) { $say.Text = 'Γράψε το ΦΠΑ, π.χ. 13.'; return }; if ($null -eq $p) { $say.Text = 'Γράψε τη λιανική, π.χ. 2,50.'; return }; if ($staff.Text.Trim() -and $null -eq $e) { $say.Text = 'Η τιμή προσωπικού δεν είναι τιμή.'; return }
    if ($b -and $b -notmatch '^\d{8,14}$') { $say.Text = 'Το barcode θέλει 8 έως 14 ψηφία.'; return }
    if (-not $x.cost) { $say.Text = 'Δεν διαβάστηκε η τιμή αγοράς. Βγάλε πιο καθαρή φωτογραφία.'; return }
    if ($p / (1 + $v / 100) -lt [decimal]$x.cost -and $st.Sure -ne "$p") { $st.Sure = "$p"; $say.Text = 'ΠΡΟΣΟΧΗ: η λιανική είναι κάτω από το κόστος. Αν είναι σωστή, πάτα ξανά «Να ανοιχτεί».'; return }
    $st.Out = @{ Name = $n; Category = [string]$cat.SelectedItem; Sub = [string]$sub.SelectedItem; Vat = [double]$v; Cost = [double]$x.cost; Sale = [double]$p; Staff = $(if ($e) { [double]$e } else { $null }); Barcode = $b; Code = [string]$x.code; Line = [int]$x.line }; $q.Close()
  })
  $q.Controls.AddRange(@($ok, $end)); $q.AcceptButton = $ok; $null = $q.ShowDialog(); $q.Dispose(); return $st.Out
}
# Δείχνει ένα ένα τα νέα είδη του τιμολογίου. Όσα εγκρίνει ο χρήστης, τα ανοίγει το πρόγραμμα στο Kiosk Manager.
function New-Items([string]$id) {
  $r = Call-Server "/device/photos/$id/new-items" @{} $S.Cfg.Token; if (-not $r.Ok) { $null = [Windows.Forms.MessageBox]::Show($r.Error, 'InvoicePass', 'OK', 'Warning'); return $false }
  $all = @($r.Data.items | Where-Object { $_ }); $go = @(); $n = 0
  foreach ($x in $all) { $n++; $o = Ask-Item $x @($r.Data.categories) "$n από $($all.Count)"; if ($o) { if (@($go | Where-Object { $_.Name -eq $o.Name }).Count) { $null = [Windows.Forms.MessageBox]::Show("Το «$($o.Name)» το έβαλες ήδη. Κράτησα το πρώτο.", 'InvoicePass'); continue }; $o.Supplier = [string]$r.Data.kmSupplier; $o.PhotoId = $id; $go += $o } }
  if (-not $go.Count) { return $false }
  $txt = @($go | ForEach-Object { "• $($_.Name): $($_.Category) / $($_.Sub), λιανική $(Money $_.Sale) €" }) -join "`r`n"
  if ([Windows.Forms.MessageBox]::Show("Να ανοιχτούν στο Kiosk Manager;`r`n`r`n$txt", 'InvoicePass - Νέα είδη', 'YesNo', 'Question', 'Button2') -ne 'Yes') { return $false }
  Start-Create $go; return $true
}
function Start-Create($items) {
  $id = [Guid]::NewGuid().ToString('N'); $S.Making = @{ Id = $id; Items = @($items) }
  [IO.File]::WriteAllText((Join-Path $S.Cfg.Dir "neo-$id.json"), (@{ StoreRegex = $S.Cfg.StoreRegex; Items = @($items) } | ConvertTo-Json -Depth 4), (New-Object Text.UTF8Encoding $false))
  $S.Out = Join-Path $S.Cfg.Dir "apotelesma-neo-$id"; Say 'Ανοίγω τα νέα είδη. Μην αγγίξεις ποντίκι και πληκτρολόγιο.'; $f.WindowState = 'Minimized'
  $S.Proc = Start-Process powershell.exe -PassThru -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$(Join-Path $Dir 'perasma.ps1')`"", '-File', "neo-$id.json", '-Auto', '-Dir', "`"$($S.Cfg.Dir)`"", '-Create'
  Buttons; $watch.Start()
}
# Ό,τι άνοιξε γράφεται πρώτα σε αρχείο και μετά στέλνεται, για να μη χαθεί αν πέσει το ίντερνετ
function Made-Items($res, $making) {
  $out = @(); foreach ($x in @($res.items | Where-Object { $_ -and $_.Ok -and $_.Barcode })) {
    $it = @($making.Items | Where-Object { [string]$_.Name -eq [string]$x.Name }); if ($it.Count -ne 1) { continue }; $it = $it[0]
    $out += @{ photoId = [string]$it.PhotoId; line = [int]$it.Line; name = [string]$it.Name; barcode = [string]$x.Barcode; needsBarcode = -not [bool]$it.Barcode; category = $it.Category; sub = $it.Sub; vat = $it.Vat; cost = $it.Cost; sale = $it.Sale; staff = $it.Staff }
  }
  return , $out
}
function End-Create {
  $watch.Stop(); $S.Proc = $null; $all = @($S.Making.Items).Count; $res = $null; $made = @(); $back = [string]@($S.Making.Items)[0].PhotoId
  if (Test-Path ($S.Out + '.txt')) { $S.Last = $S.Out + '.txt' }
  if (Test-Path ($S.Out + '.json')) { $res = [IO.File]::ReadAllText($S.Out + '.json') | ConvertFrom-Json; $made = Made-Items $res $S.Making }
  # Στέλνει και την αναφορά, για να φαίνεται γιατί δεν άνοιξε κάποιο
  $log = 'Το πρόγραμμα έκλεισε χωρίς αναφορά.'; if ($S.Last -and (Test-Path ($S.Out + '.txt'))) { $log = [IO.File]::ReadAllText($S.Out + '.txt') }; if ($log.Length -gt 100000) { $log = $log.Substring(0, 100000) }
  [IO.File]::WriteAllText((Join-Path $S.Cfg.Dir "neaeidi-$($S.Making.Id).json"), (@{ items = @($made); asked = $all; log = $log } | ConvertTo-Json -Depth 4), (New-Object Text.UTF8Encoding $false))
  $t = "Άνοιξαν $($made.Count) από $all νέα είδη."; $no = @(); if ($res) { $no = @($res.items | Where-Object { $_ -and -not $_.Ok }) }
  if ($no.Count) { $t += " $($no[0].Name): $($no[0].Why)" } elseif ($res -and $res.stop) { $t += " $($res.stop)" } elseif (-not $res) { $t += ' Το πρόγραμμα έκλεισε χωρίς αναφορά.' }
  $S.Making = $null; $bad = Send-Results $S.Cfg.Dir $S.Cfg.Token; if ($bad) { $t += ' Θα σταλούν μόλις υπάρξει σύνδεση.' }; Say $t; Buttons; Show-Front
  if (@($made | Where-Object { $_.needsBarcode }).Count) { Show-Text (Barcode-Text @($made | Where-Object { $_.needsBarcode })) 'Λείπουν barcode' }
  if ($made.Count -and -not $bad) { Show-Photo $back }
}
function Show-Photo([string]$id) {
  $r = Call-Server "/device/photos/$id" @{} $S.Cfg.Token; if (-not $r.Ok) { Say $r.Error; return }; $p = $r.Data
  $q = New-Object Windows.Forms.Form; $q.Text = "InvoicePass - $($p.supplier) $($p.number)"; $q.ClientSize = New-Object Drawing.Size 1020, 560; $q.StartPosition = 'CenterScreen'; $q.FormBorderStyle = 'FixedDialog'; $q.MaximizeBox = $false; $q.MinimizeBox = $false; $q.AutoScaleMode = 'Dpi'
  $l = New-Object Windows.Forms.Label; $l.Font = Font 11; $l.SetBounds(14, 10, 700, 48)
  $sureB = New-Object Windows.Forms.Button; $sureB.Font = Font 11 'Bold'; $sureB.FlatStyle = 'Flat'; $sureB.BackColor = $blue; $sureB.ForeColor = 'White'; $sureB.SetBounds(726, 10, 280, 42); $sureB.Visible = $false
  $lv = New-Object Windows.Forms.ListView; $lv.View = 'Details'; $lv.FullRowSelect = $true; $lv.MultiSelect = $false; $lv.Font = Font 10; $lv.HeaderStyle = 'Nonclickable'; $lv.SetBounds(14, 62, 992, 428)
  foreach ($c in @(@('Στο τιμολόγιο', 310, 'Left'), @('Ποσ.', 60, 'Right'), @('Τεμάχια', 70, 'Right'), @('Τιμή μονάδας', 100, 'Right'), @('Αξία', 80, 'Right'), @('Κάρτα στο Kiosk Manager', 350, 'Left'))) { $null = $lv.Columns.Add($c[0], $c[1], $c[2]) }
  $fill = {
    $lv.Items.Clear(); $n = 0; $left = 0; $lines = @(); if ($st.P.photo) { $lines = @($st.P.photo.lines) }
    foreach ($x in $lines) {
      $i = New-Object Windows.Forms.ListViewItem ([string]$x.name); $i.Tag = $n; $n++; $net = ''; if ($null -ne $x.net) { $net = Money $x.net }; $all = ''; if ($null -ne $x.quantity) { $many = [decimal]$x.quantity * [decimal]$(if ($x.pieces) { $x.pieces } else { 1 }); if ($x.before -and -not $x.by) { $many = [decimal]$x.before.pieces }; $all = $many.ToString('0.###') }
      $one = ''; if ($null -ne $x.net -and $all -and $many -gt 0) { $one = Unit-Price ([decimal]$x.net / $many) }
      foreach ($t in [string]$x.quantity, $all, $one, $net, (Card-Text $x)) { $null = $i.SubItems.Add($t) }; if ([string]$x.state -notin 'FOUND', 'KIOSK') { $left++; $i.ForeColor = [Drawing.Color]::FromArgb(160, 80, 0) }; $null = $lv.Items.Add($i)
    }
    $l.Text = (Photo-State $st.P) + $(if ($left) { "`r`nΔιπλό κλικ σε ένα είδος για να διαλέξεις κάρτα. Μένουν $left." } elseif ($n) { "`r`nΌλα τα είδη έχουν κάρτα." })
    $may = @($lines | Where-Object { $_.likely }).Count; $sureB.Visible = $may -gt 0; $sureB.Text = "Σωστά τα «Μάλλον» ($may)"
    $new.Visible = @($lines | Where-Object { [string]$_.state -eq 'CREATE' }).Count -gt 0
    $pass.Enabled = $n -gt 0 -and -not $left -and -not @($st.P.why).Count -and [string]$st.P.pass -notin 'READY', 'RUNNING', 'DONE'
  }
  $pass = New-Object Windows.Forms.Button; $pass.Text = 'Να περαστεί στο Kiosk Manager'; $pass.Font = Font 12 'Bold'; $pass.FlatStyle = 'Flat'; $pass.BackColor = $blue; $pass.ForeColor = 'White'; $pass.SetBounds(470, 502, 320, 44)
  $new = New-Object Windows.Forms.Button; $new.Text = 'Άνοιγμα νέων ειδών'; $new.Font = Font 11 'Bold'; $new.FlatStyle = 'Flat'; $new.SetBounds(254, 502, 206, 44)
  $st = @{ P = $p; Sent = $false; New = $false }; & $fill
  # Όσα έχουν ίδια τιμή αγοράς και μοιάζουν: τα δείχνει όλα μαζί και τα επιβεβαιώνει ο χρήστης μία φορά. Μετά τα θυμάται.
  $sureB.Add_Click({
    $n = -1; $go = @(); foreach ($x in @($st.P.photo.lines)) { $n++; if ($x.likely) { $go += @{ Line = $n; Name = [string]$x.name; Card = [string]$x.likely.name; Code = $(if ($x.likely.code) { [string]$x.likely.code } else { $null }); Pieces = [Math]::Max(1, [int]$x.pieces) } } }
    if ([Windows.Forms.MessageBox]::Show((@($go | ForEach-Object { "$($_.Name)`r`n      → $($_.Card)" }) -join "`r`n") + "`r`n`r`nΕίναι όλα σωστά; Αν έστω ένα είναι λάθος, πάτα «Όχι» και διόρθωσέ το πρώτα με διπλό κλικ.", 'InvoicePass', 'YesNo', 'Question', 'Button2') -ne 'Yes') { return }
    foreach ($g in $go) { $r = Call-Server "/device/photos/$id/choose" @{ line = $g.Line; card = $g.Card; cardCode = $g.Code; pieces = $g.Pieces } $S.Cfg.Token; if (-not $r.Ok) { $null = [Windows.Forms.MessageBox]::Show("$($g.Name): $($r.Error)", 'InvoicePass', 'OK', 'Warning'); break } }
    $r = Call-Server "/device/photos/$id" @{} $S.Cfg.Token; if ($r.Ok) { $st.P = $r.Data; & $fill }
  })
  $new.Add_Click({ if ($S.Proc) { $null = [Windows.Forms.MessageBox]::Show('Περίμενε να τελειώσει αυτό που τρέχει.', 'InvoicePass'); return }; $st.New = $true; $q.Close() })
  $lv.Add_DoubleClick({
    if ($lv.SelectedItems.Count) {
      $n = [int]$lv.SelectedItems[0].Tag; $line = @($st.P.photo.lines)[$n]; $did = Choose-Card $id $n $line
      if ($did) { $r = Call-Server "/device/photos/$id" @{} $S.Cfg.Token; if ($r.Ok) { $st.P = $r.Data; & $fill; if ($n -lt $lv.Items.Count) { $lv.EnsureVisible($n) } } }
    }
  })
  $pass.Add_Click({
    $r = Call-Server "/device/photos/$id/pass" @{ sure = $false } $S.Cfg.Token
    if ($r.Ok -and $r.Data.ask) { if ([Windows.Forms.MessageBox]::Show((@($r.Data.ask) -join "`r`n") + "`r`n`r`nΕίναι σωστά;", 'InvoicePass', 'YesNo', 'Question', 'Button2') -ne 'Yes') { return }; $r = Call-Server "/device/photos/$id/pass" @{ sure = $true } $S.Cfg.Token }
    if ($r.Ok) { $st.Sent = $true; $q.Close() } else { $null = [Windows.Forms.MessageBox]::Show($r.Error, 'InvoicePass', 'OK', 'Warning') }
  })
  $del = New-Object Windows.Forms.Button; $del.Text = 'Αφαίρεση από τη λίστα'; $del.Font = Font 11; $del.FlatStyle = 'Flat'; $del.SetBounds(14, 502, 230, 44); $del.DialogResult = 'Abort'
  $end = New-Object Windows.Forms.Button; $end.Text = 'Κλείσιμο'; $end.Font = Font 11; $end.FlatStyle = 'Flat'; $end.SetBounds(806, 502, 200, 44); $end.DialogResult = 'Cancel'; $q.CancelButton = $end
  $q.Controls.AddRange(@($l, $sureB, $lv, $del, $new, $pass, $end)); $a = $q.ShowDialog(); $q.Dispose()
  # Ήρθε ως παρτίδα: ο έλεγχος τη φέρνει στα «Τιμολόγια» και από εκεί ο χρήστης πατά «Ναι, να περαστούν»
  if ($st.Sent) { Check-Now $true; return }
  if ($st.New) { if (-not (New-Items $id)) { Show-Photo $id }; return }
  if ($a -eq 'Abort') { $r = Call-Server "/device/photos/$id/dismiss" @{} $S.Cfg.Token; if (-not $r.Ok) { Say $r.Error }; Load-Photos }
}
# Παράθυρο με έτοιμο μήνυμα για την ομαδική του καταστήματος. Δεν στέλνει τίποτα, μόνο αντιγράφει.
function Show-Message {
  $rows = Changed-On $S.Cfg.Dir (Get-Date)
  if (-not $rows.Count) { $null = [Windows.Forms.MessageBox]::Show('Σήμερα δεν άλλαξε καμία τιμή σε αυτό το κατάστημα.', 'InvoicePass'); return }
  Show-Text (Group-Text $rows) 'Μήνυμα για την ομάδα'
}
function Show-Text([string]$body, [string]$title, [string]$hint = 'Πάτα «Αντιγραφή» και επικόλλησέ το στην ομαδική σας. Μπορείς να το αλλάξεις πριν.') {
  $q = New-Object Windows.Forms.Form; $q.Text = "InvoicePass - $title, $($S.Cfg.Store)"; $q.ClientSize = New-Object Drawing.Size 580, 460; $q.StartPosition = 'CenterScreen'; $q.FormBorderStyle = 'FixedDialog'; $q.MaximizeBox = $false; $q.MinimizeBox = $false; $q.TopMost = $true; $q.AutoScaleMode = 'Dpi'
  $l = New-Object Windows.Forms.Label; $l.Text = $hint; $l.Font = Font 10; $l.SetBounds(14, 12, 552, 26)
  $x = New-Object Windows.Forms.TextBox; $x.Multiline = $true; $x.ScrollBars = 'Vertical'; $x.Font = Font 11; $x.SetBounds(14, 42, 552, 350); $x.Text = $body; $x.Select(0, 0)
  $copy = New-Object Windows.Forms.Button; $copy.Text = 'Αντιγραφή'; $copy.Font = Font 12 'Bold'; $copy.FlatStyle = 'Flat'; $copy.BackColor = $blue; $copy.ForeColor = 'White'; $copy.SetBounds(14, 404, 270, 44)
  $end = New-Object Windows.Forms.Button; $end.Text = 'Κλείσιμο'; $end.Font = Font 12; $end.FlatStyle = 'Flat'; $end.SetBounds(296, 404, 270, 44); $end.DialogResult = 'Cancel'; $q.CancelButton = $end
  $copy.Add_Click({ try { [Windows.Forms.Clipboard]::SetText($x.Text); $copy.Text = 'Αντιγράφηκε' } catch { $copy.Text = 'Δεν αντιγράφηκε, ξαναπάτα' } })
  $q.Controls.AddRange(@($l, $x, $copy, $end)); $q.ActiveControl = $copy
  if ($env:INVOICEPASS_TEST_SHOT) { $q.Show(); $q.Refresh(); $bmp = New-Object Drawing.Bitmap $q.Width, $q.Height; $q.DrawToBitmap($bmp, (New-Object Drawing.Rectangle 0, 0, $q.Width, $q.Height)); $bmp.Save([IO.Path]::ChangeExtension($env:INVOICEPASS_TEST_SHOT, '.message.png')); $bmp.Dispose() } else { $null = $q.ShowDialog() }
  $q.Dispose()
}
# Ποια τιμολόγια δεν κατέβηκαν στο myDATA και ήρθαν από φωτογραφία, και το αντίθετο. Τα σύγκρινε ο server.
# Πέρασμα χωρίς «Ναι»: αμέσως μετά το διάβασμα, μόνο όσα ξέρει ολόκληρα το Kiosk Manager και δεν έχουν ξαναδοκιμαστεί. Πληρωμή πάντα ΟΧΙ.
function Auto-Pass {
  if (-not $S.Auto.Pass -or $S.Proc -or $S.Batch -or -not $S.Cfg -or $S.Cfg.Central) { return }
  $r = Call-Server '/device/ready' @{ go = $false; sure = $true } $S.Cfg.Token; if (-not $r.Ok) { return }
  $all = @($r.Data.ready | Where-Object { $_ }); if (-not $all.Count) { return }
  if (-not (Ask-Auto $S.Cfg $all.Count)) { Say "$($S.Cfg.Store): δεν πέρασα τα $($all.Count) έτοιμα. Πάτα «Πέρασμα έτοιμων» όταν θέλεις."; return }
  $r = Call-Server '/device/ready' @{ go = $true; sure = $true; ids = @($all | ForEach-Object { [string]$_.photoId }) } $S.Cfg.Token; if (-not $r.Ok) { Say $r.Error; return }
  $id = [string]$r.Data.batchId; $r = Call-Server '/device/next' @{ version = $IpVersion } $S.Cfg.Token; if (-not $r.Ok) { Say $r.Error; return }
  if (-not $id -or -not $r.Data.batch -or [string]$r.Data.batch.batchId -ne $id) { Say 'Τα έτοιμα μπήκαν στα «Τιμολόγια» και περιμένουν το «Ναι».'; return }
  $S.Batch = $r.Data.batch; $S.Alone = $true; Start-Batch; if (-not $S.Proc) { $S.Alone = $false }
}
function Pass-Ready {
  if (-not $S.Cfg -or $S.Proc) { return }; Say 'Βλέπω ποια είναι έτοιμα...'; [Windows.Forms.Application]::DoEvents()
  $r = Call-Server '/device/ready' @{ go = $false } $S.Cfg.Token; if (-not $r.Ok) { Say $r.Error; return }
  $all = @($r.Data.ready); if (-not $all.Count) { Say 'Δεν υπάρχει έτοιμο τιμολόγιο. Στα υπόλοιπα λείπουν κάρτες ή χρειάζονται έλεγχο.'; return }
  Say "Έτοιμα: $($all.Count) τιμολόγια."; $text = @($all | ForEach-Object { "$($_.supplier) $($_.number) ($($_.date)), $(Euro $_.gross)" }) -join "`r`n"
  if ([Windows.Forms.MessageBox]::Show("$text`r`n`r`nΝα μπουν στα «Τιμολόγια» για πέρασμα;", "Έτοιμα τιμολόγια: $($all.Count)", 'YesNo', 'Question') -ne 'Yes') { return }
  $r = Call-Server '/device/ready' @{ go = $true; ids = @($all | ForEach-Object { [string]$_.photoId }) } $S.Cfg.Token
  if ($r.Ok) { Check-Now $true } else { Say $r.Error }
}
function Show-Compare {
  if (-not $S.Cfg) { return }; $r = Call-Server '/device/compare' @{ days = 30 } $S.Cfg.Token
  if ($r.Ok) { Show-Text ([string]$r.Data.text) 'Φωτογραφίες και myDATA' 'Τι υπάρχει στις φωτογραφίες και τι στο myDATA, τις τελευταίες 30 μέρες.' } else { Say $r.Error }
}
function Start-Prices {
  $null = $grid.EndEdit(); $items = @(); $bad = @()
  foreach ($row in (Ticked)) {
    $v = Read-Money ([string]$row.Cells[6].Value); if ($null -eq $v) { $bad += "$($row.Tag.Name): «$($row.Cells[6].Value)» δεν είναι τιμή"; continue }
    if ($v -eq [decimal]$row.Tag.Sale) { $bad += "$($row.Tag.Name): η νέα λιανική είναι ίδια με την παλιά"; continue }
    $items += @{ Name = [string]$row.Tag.Name; Sale = [double]$row.Tag.Sale; NewSale = [double]$v; Cost = [double]$row.Tag.New; Vat = [double]$row.Tag.Vat; Cup = [bool]$row.Tag.Want }
  }
  if ($bad.Count) { $null = [Windows.Forms.MessageBox]::Show(($bad -join "`r`n"), 'Διόρθωσε πρώτα αυτά', 'OK', 'Warning'); return }
  if (-not $items.Count) { return }
  $txt = (@($items | Select-Object -First 25 | ForEach-Object {
    $l = "$($_.Name): $(Money $_.Sale) -> $(Money $_.NewSale) €"
    if ($_.Cup) { $l += '   το ένα τεμάχιο' } elseif ($_.NewSale / (1 + $_.Vat) -lt $_.Cost) { $l += '   ΠΡΟΣΟΧΗ: κάτω από το κόστος' } elseif ($_.NewSale -gt 2 * $_.Sale -or $_.NewSale -lt $_.Sale / 2) { $l += '   ΠΡΟΣΟΧΗ: μεγάλη διαφορά' }; $l }) -join "`r`n")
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
function Show-Skipped {
  $all = @($S.Skipped | Where-Object { $_ }); $S.Skipped = @(); if (-not $all.Count) { return }
  Show-Text (($all -join "`r`n`r`n") + "`r`n`r`nΌσα γράφουν «έμεινε πρόχειρο» τα βρίσκεις στο Kiosk Manager, στις «Παραγγελίες».") 'Δεν πέρασαν' 'Αυτά θέλουν διόρθωση στο Kiosk Manager:'
}
# Βρίσκει την επόμενη παρτίδα και μετρά αντίστροφα. «Αργότερα» το σταματά. Αν στο μεταξύ μπει νέα έκδοση, συνεχίζει μόλις ξανανοίξει το παράθυρο.
$chainFile = Join-Path $Dir 'synexeia.txt'
function Next-Batch([string]$t) {
  try { [IO.File]::WriteAllText($chainFile, (@($S.Skipped) -join "`n")); Check-Now $false } catch { Say "$t Δεν έλεγξα για άλλη παρτίδα: $($_.Exception.Message)" }
  if ($S.Quit) { return $true }
  if (Test-Path $chainFile) { Remove-Item $chainFile }
  $ok = Count-Down $t; if (-not $ok) { Say $t }; return $ok
}
function Count-Down([string]$t) {
  $to = $null; if ($S.Batch) { $to = $S.Cfg } else { $to = @($S.Stores | Where-Object { $_ -ne $S.Cfg -and $_.Batch })[0] }
  if (-not $to) { return $false }
  Show-Store $to; if ([string]$S.Batch.status -ne 'READY') { return $false }
  $tabs.SelectedTab = $t1; $S.Before = $t; $S.Wait = 20; $next.Start(); return $true
}
$next = New-Object Windows.Forms.Timer; $next.Interval = 1000; $next.Add_Tick({
  if ($S.Proc -or -not $S.Batch) { $next.Stop(); return }
  $S.Wait--
  if ($S.Wait -gt 0) { Say "$($S.Before) Συνεχίζω με $(@($S.Batch.Invoices).Count) τιμολόγια στο «$($S.Cfg.Store)» σε $($S.Wait) δευτερόλεπτα. Πάτα «Αργότερα» για να σταματήσω."; return }
  $next.Stop(); $S.Chain = $true; Start-Batch; if (-not $S.Proc) { $S.Chain = $false; Show-Skipped }
})
function End-Batch {
  $watch.Stop(); $S.Proc = $null; $total = @($S.Batch.Invoices).Count; $done = 0; $sum = $null; $log = 'Το πρόγραμμα έκλεισε χωρίς αναφορά.'
  if (Test-Path ($S.Out + '.txt')) { $log = [IO.File]::ReadAllText($S.Out + '.txt'); $S.Last = $S.Out + '.txt' }
  if (Test-Path ($S.Out + '.json')) { $sum = [IO.File]::ReadAllText($S.Out + '.json') | ConvertFrom-Json; $done = [int]$sum.done }
  Save-Result $S.Cfg.Dir $S.Batch.batchId $done $log
  $bad = Send-Results $S.Cfg.Dir $S.Cfg.Token
  $t = "Πέρασαν $done από $total τιμολόγια."
  if ($sum -and @($sum.aside).Count) { $t += " Έμειναν στα πρόχειρα: $(@($sum.aside).Count). Πάτα «Αναφορά»." } elseif ($done -lt $total) { $t += ' Σταμάτησε πριν τελειώσει.' }
  $fresh = @(); if ($sum) { $fresh = @($sum.prices | Where-Object { $_ }) }
  if ($fresh.Count) { $S.Dear = Merge-Dear $S.Dear $fresh; Save-Dear $S.Cfg.Dir $S.Dear; Fill-Dear; if ($S.Dear.Count) { $tabs.SelectedTab = $t2; $t += $(if (@($fresh | Where-Object { -not $_.Want }).Count) { " Ακρίβυναν $(@($fresh | Where-Object { -not $_.Want }).Count) είδη: τίκαρε όσα θέλεις, γράψε τη λιανική και πάτα «Αλλαγή τιμών»." }); if (@($fresh | Where-Object { $_.Want }).Count) { $t += " Λιανική ενός τεμαχίου σε $(@($fresh | Where-Object { $_.Want }).Count) ποτήρια ή καπάκια: είναι τικαρισμένα, πάτα «Αλλαγή τιμών»." } } }
  if ($bad) { $t += ' Η αναφορά θα σταλεί μόλις υπάρξει σύνδεση.' }
  $S.Batch = $null; $list.Items.Clear(); $more = @($S.Stores | Where-Object { Has-Work $_ } | ForEach-Object { $_.Store }); if ($more.Count) { $t += " Περιμένει και: $($more -join ', ')." }
  Fill-Stores; Say $t; Buttons; Show-Front; $alone = [bool]$S.Alone; $S.Alone = $false; $chain = [bool]$S.Chain; $S.Chain = $false
  # Μετά από «Ναι» συνεχίζει μόνο του με την επόμενη παρτίδα που περιμένει, αν αυτή έφτασε ως το τέλος. Όσα έμειναν στην άκρη τα δείχνει μαζί, στο τέλος.
  if ($chain -and -not $alone) {
    if ($sum) { $S.Skipped = @($S.Skipped) + @($sum.aside | Where-Object { $_ }) }
    if ($sum -and ($done + @($sum.aside | Where-Object { $_ }).Count) -ge $total -and (Next-Batch $t)) { return }
    Show-Skipped; return
  }
  if ($sum -and @($sum.aside).Count) {
    if ($alone) { $tray.ShowBalloonTip(15000, 'InvoicePass', "Δεν πέρασαν $(@($sum.aside).Count) τιμολόγια. Πάτα «Αναφορά».", 'Warning') }
    else { Show-Text ((@($sum.aside) -join "`r`n`r`n") + "`r`n`r`nΌσα γράφουν «έμεινε πρόχειρο» τα βρίσκεις στο Kiosk Manager, στις «Παραγγελίες».") 'Δεν πέρασαν' 'Αυτά θέλουν διόρθωση στο Kiosk Manager:' }
  }
}
$watch = New-Object Windows.Forms.Timer; $watch.Interval = 1500
$watch.Add_Tick({ if ($S.Proc -and $S.Proc.HasExited) { if ($S.Making) { End-Create } elseif ($S.Pricing) { End-Prices } elseif ($S.Reading) { End-Read } else { End-Batch } } })
$knock = New-Object Windows.Forms.Timer; $knock.Interval = 700; $knock.Add_Tick({ if ($call.WaitOne(0)) { Show-Front } })
$hour = New-Object Windows.Forms.Timer; $hour.Interval = 3600000; $hour.Add_Tick({ Check-Now $false; if (-not $S.Proc -and -not $S.Quit -and -not $S.Auto.On) { Viber-Photos $false } })
$tick = New-Object Windows.Forms.Timer; $tick.Interval = 60000; $tick.Add_Tick({ $tick.Stop(); try { Auto-Tick } catch { Say "Αυτόματος έλεγχος: $($_.Exception.Message)" } finally { $tick.Start() } })
$eyes = New-Object Windows.Forms.Timer; $eyes.Interval = 400; $eyes.Add_Tick({ Auto-Photo })
$S.Auto = Read-Auto $Dir; $auto.Checked = $S.Auto.On; $mAuto.Checked = $S.Auto.On; $mAuto.Add_Click({ $auto.Checked = -not $auto.Checked }); $auto.Add_CheckedChanged({ $S.Auto.On = $auto.Checked; $mAuto.Checked = $auto.Checked; Save-Auto $Dir $S.Auto })
$self.Checked = [bool]$S.Auto.Pass; $self.Add_CheckedChanged({
  if ($self.Checked -and -not $S.Auto.Pass -and [Windows.Forms.MessageBox]::Show("Μετά από κάθε διάβασμα myDATA θα τιμολογώ μόνος μου όσα έχουν ΟΛΟΥΣ τους κωδικούς γνωστούς στο Kiosk Manager, χωρίς πληρωμή.`r`n`r`nΚρατάω τις κάρτες και τα τεμάχια που έχει το Kiosk Manager στις συσχετίσεις του, άρα πρέπει να είναι σωστές (π.χ. ποτήρια σε τεμάχια). Όποιο δεν περάσει με την πρώτη, περιμένει εσένα.`r`n`r`nΝα το ανοίξω;", 'Πέρασμα χωρίς «Ναι»', 'YesNo', 'Question') -ne 'Yes') { $self.Checked = $false; return }
  $S.Auto.Pass = $self.Checked; Save-Auto $Dir $S.Auto })
$slow = New-Object Windows.Forms.Timer; $slow.Interval = 6000; $slow.Add_Tick({ if ($tabs.SelectedTab -ne $t3) { $slow.Stop() } elseif ($f.Visible -and -not $S.Proc) { Load-Photos } })
$mine.Add_Click({ Start-Mine }); $photo.Add_Click({ Choose-Photos }); $viber.Add_Click({ Viber-Photos $true }); $qr.Add_Click({ Show-Qr }); $ready.Add_Click({ Pass-Ready }); $pics.Add_DoubleClick({ if ($pics.SelectedItems.Count) { Show-Photo ([string]$pics.SelectedItems[0].Tag) } })
$yes.Add_Click({ $next.Stop(); if ($S.Batch) { $S.Chain = $true; Start-Batch; if (-not $S.Proc) { $S.Chain = $false } } elseif ($S.Read) { Start-Read } })
$tabs.Add_SelectedIndexChanged({ Buttons; if ($tabs.SelectedTab -eq $t3) { Load-Photos } })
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
$later.Add_Click({ if ($next.Enabled) { $next.Stop(); Say 'Σταμάτησα. Πάτα «Ναι» όταν θέλεις να συνεχίσω.'; Show-Skipped } else { $f.Hide() } }); $check.Add_Click({ Check-Now $true })
$report.Add_Click({ if ($tabs.SelectedTab -eq $t3) { Show-Compare } elseif ($S.Last -and (Test-Path $S.Last)) { Start-Process notepad.exe "`"$($S.Last)`"" } })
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
  $go = (Test-Path $chainFile) -and (Get-Item $chainFile).LastWriteTime -gt (Get-Date).AddMinutes(-10)
  if ($go) { $S.Skipped = @([IO.File]::ReadAllText($chainFile) -split "`n" | Where-Object { $_ }) }
  try { Show-Store $S.Stores[0]; Check-Now $true; if (-not $S.Quit -and (Test-Path $chainFile)) { Remove-Item $chainFile }; if ($go -and -not $S.Quit -and -not (Count-Down 'Μπήκε η νέα έκδοση.')) { Show-Skipped } } catch {
    # Αμέσως μετά από ενημέρωση σημαίνει ότι η νέα έκδοση δεν δουλεύει
    if (Test-Path (Join-Path $Dir 'enimerosi.json')) { $S.Code = 43; $S.Quit = $true; $f.Close(); return }
    Say "Κάτι πήγε στραβά: $($_.Exception.Message)"
  }
  $hour.Start(); if (-not $env:INVOICEPASS_TEST_EXIT) { $tick.Start() }
  $knock.Start(); if ($Quiet -and -not $wasOpen -and -not @($S.Stores | Where-Object { Has-Work $_ }).Count -and -not $S.Quit) { $f.Hide() }
  if ($env:INVOICEPASS_TEST_EXIT -and -not $S.Quit) {
    # Μόνο για το Test-InvoicePass.ps1: φωτογραφία του παραθύρου και αλλαγή τιμής χωρίς ερώτηση
    if ($env:INVOICEPASS_TEST_PRICE) { $tabs.SelectedTab = $t2; $grid.Rows[0].Cells[6].Value = $env:INVOICEPASS_TEST_PRICE; $grid.Rows[0].Cells[0].Value = $true; Pick-Tab }
    if ($env:INVOICEPASS_TEST_SHOT) { $tabs.SelectedTab = $t3; $slow.Stop(); $f.Refresh(); $bmp = New-Object Drawing.Bitmap $f.Width, $f.Height; $f.DrawToBitmap($bmp, (New-Object Drawing.Rectangle 0, 0, $f.Width, $f.Height)); $bmp.Save([IO.Path]::ChangeExtension($env:INVOICEPASS_TEST_SHOT, '.photos.png')); $bmp.Dispose(); $tabs.SelectedTab = $t2; $f.Refresh(); $bmp = New-Object Drawing.Bitmap $f.Width, $f.Height; $f.DrawToBitmap($bmp, (New-Object Drawing.Rectangle 0, 0, $f.Width, $f.Height)); $bmp.Save($env:INVOICEPASS_TEST_SHOT); $bmp.Dispose() }
    if ($env:INVOICEPASS_TEST_PRICE) { Start-Prices } else { $S.Quit = $true; $f.Close() }
  }
})
[Windows.Forms.Application]::Run($f)
$tray.Visible = $false; $mutex.ReleaseMutex()
exit $S.Code
