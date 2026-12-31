# InvoicePass - περνάει εγκεκριμένα τιμολόγια αγοράς στο Kiosk Manager, από την αρχή ως το τέλος
# 1. Ελέγχει ότι δεν υπάρχει ήδη (Τιμολόγια και Παραγγελίες). 2. Ανοίγει πρόχειρο. 3. Γράφει τα είδη. 4. Ελέγχει τα σύνολα.
# 5. Τιμολόγηση με πληρωμή ΟΧΙ. 6. Ξαναδιαβάζει το τιμολόγιο. Σε ό,τι δεν ξέρει, σταματάει και δεν απαντάει.
# ΔΕΝ πατάει Διαγραφή, Οριστικοποίηση ή Αποστολή email. ΔΕΝ καταχωρεί πληρωμή. Λιανική αλλάζει μόνο με -Prices και νέο είδος ανοίγει μόνο με -Create, για όσα διάλεξε ο χρήστης.
param([string]$File = 'partida.json', [switch]$Auto, [switch]$ReadOnly, [switch]$Prices, [switch]$Create, [string]$Dir = '')
# -Dir: ο φάκελος του καταστήματος. Κάθε κατάστημα έχει δικές του παρτίδες, αναφορές και τιμές.
$Base = $PSScriptRoot; if ($Dir) { $Base = $Dir }
# -Auto: το έχει ήδη εγκρίνει ο χρήστης στο παράθυρο του InvoicePass. Δεν ρωτά ξανά και γράφει και σύνοψη .json
$OutFile = Join-Path $Base ('apotelesma-' + [IO.Path]::GetFileNameWithoutExtension($File) + '.txt')
$SumFile = [IO.Path]::ChangeExtension($OutFile, '.json')
if ($Auto -and (Test-Path $SumFile)) { Remove-Item $SumFile }
$Forbidden = 'Διαγραφή Όλων', 'Διαγραφή', 'Αποστολή email', 'Επαναφορά', 'Οριστικοποίηση'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing


Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public class IpCtl { public IntPtr H; public string Cls; public string Text; public int L, T, R, B; public bool On; }
public static class IpWin2 {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] public struct GUI { public int cb, flags; public IntPtr active, focus, capture, menu, move, caret; public RECT rc; }
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr p, EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, StringBuilder l, uint f, uint t, out IntPtr r);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, string l, uint f, uint t, out IntPtr r);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern void mouse_event(uint f, uint x, uint y, uint d, UIntPtr e);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint t, ref GUI g);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  public static void Dpi() { try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { } }
  public static uint Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
  public static string Text(IntPtr h) { var s = new StringBuilder(1024); IntPtr r; SendMessageTimeout(h, 0x000D, new IntPtr(1024), s, 2, 2000, out r); return s.ToString(); }
  public static bool SetText(IntPtr h, string t) { IntPtr r; return SendMessageTimeout(h, 0x000C, IntPtr.Zero, t, 2, 5000, out r) != IntPtr.Zero; }
  public static void Press(IntPtr h) { PostMessage(h, 0x00F5, IntPtr.Zero, IntPtr.Zero); }
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool on);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  // Τα Windows συχνά δεν αφήνουν πρόγραμμα που τρέχει πίσω να φέρει παράθυρο μπροστά: δοκιμάζει ξανά, δεμένο με το παράθυρο που είναι τώρα μπροστά
  public static bool Front(IntPtr h) {
    if (IsIconic(h)) { ShowWindow(h, 9); System.Threading.Thread.Sleep(600); }
    SetForegroundWindow(h); System.Threading.Thread.Sleep(400);
    for (int i = 0; i < 4 && GetForegroundWindow() != h; i++) {
      uint p, me = GetCurrentThreadId(), top = GetWindowThreadProcessId(GetForegroundWindow(), out p); bool on = top != 0 && top != me && AttachThreadInput(me, top, true);
      try { BringWindowToTop(h); SetForegroundWindow(h); } finally { if (on) AttachThreadInput(me, top, false); }
      System.Threading.Thread.Sleep(500);
    }
    return GetForegroundWindow() == h;
  }
  public static IntPtr Focus(IntPtr h) { uint p; var g = new GUI(); g.cb = Marshal.SizeOf(typeof(GUI)); GetGUIThreadInfo(GetWindowThreadProcessId(h, out p), ref g); return g.focus; }
  public static bool Click(IntPtr target, int x, int y) {
    var p = new POINT(); p.X = x; p.Y = y;
    if (WindowFromPoint(p) != target) return false;
    SetCursorPos(x, y); System.Threading.Thread.Sleep(100);
    mouse_event(2, 0, 0, 0, UIntPtr.Zero); System.Threading.Thread.Sleep(60); mouse_event(4, 0, 0, 0, UIntPtr.Zero);
    System.Threading.Thread.Sleep(300); return true;
  }
  // Βάζει τον κέρσορα σε πεδίο χωρίς ποντίκι, για όταν ένα ξένο παράθυρο το σκεπάζει
  [DllImport("user32.dll")] static extern IntPtr SetFocus(IntPtr h);
  public static bool Enter(IntPtr h) {
    uint p, me = GetCurrentThreadId(), t = GetWindowThreadProcessId(h, out p); if (t == 0 || !IsWindowVisible(h) || !IsWindowEnabled(h)) return false;
    bool on = t != me && AttachThreadInput(me, t, true); try { SetFocus(h); } finally { if (on) AttachThreadInput(me, t, false); }
    System.Threading.Thread.Sleep(300); return Focus(h) == h;
  }
  // Το παράθυρο που φαίνεται σε ένα σημείο της οθόνης
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  public static IntPtr At(int x, int y) { var p = new POINT(); p.X = x; p.Y = y; return GetAncestor(WindowFromPoint(p), 2); }
  public static bool ClickPid(uint pid, int x, int y) {
    var p = new POINT(); p.X = x; p.Y = y;
    if (Pid(WindowFromPoint(p)) != pid) return false;
    SetCursorPos(x, y); System.Threading.Thread.Sleep(150);
    mouse_event(2, 0, 0, 0, UIntPtr.Zero); System.Threading.Thread.Sleep(60); mouse_event(4, 0, 0, 0, UIntPtr.Zero);
    System.Threading.Thread.Sleep(300); return true;
  }
  public static bool RightClickPid(uint pid, int x, int y) {
    var p = new POINT(); p.X = x; p.Y = y;
    if (Pid(WindowFromPoint(p)) != pid) return false;
    SetCursorPos(x, y); System.Threading.Thread.Sleep(150);
    mouse_event(8, 0, 0, 0, UIntPtr.Zero); System.Threading.Thread.Sleep(60); mouse_event(16, 0, 0, 0, UIntPtr.Zero);
    System.Threading.Thread.Sleep(300); return true;
  }
  // Λίστες των Windows (COMBOBOX): διαβάζει τις επιλογές, δεν αλλάζει τίποτα
  static int Ask(IntPtr h, uint m, int w) { IntPtr r; return SendMessageTimeout(h, m, new IntPtr(w), (StringBuilder)null, 2, 3000, out r) == IntPtr.Zero ? -1 : (int)(long)r; }
  public static List<string> Options(IntPtr h) {
    var o = new List<string>(); int n = Ask(h, 0x0146, 0);
    for (int i = 0; i < n && i < 2000; i++) { int len = Ask(h, 0x0149, i); var s = new StringBuilder(Math.Max(len, 0) + 2); IntPtr r; SendMessageTimeout(h, 0x0148, new IntPtr(i), s, 2, 3000, out r); o.Add(s.ToString()); }
    return o;
  }
  public static int Chosen(IntPtr h) { return Ask(h, 0x0147, 0); }
  public static bool Dropped(IntPtr h) { return Ask(h, 0x0157, 0) == 1; }
  public static void Shut(IntPtr h) { PostMessage(h, 0x0010, IntPtr.Zero, IntPtr.Zero); }
  public static IpCtl Get(IntPtr h) {
    var s = new StringBuilder(256); GetClassName(h, s, 256); RECT r; GetWindowRect(h, out r);
    return new IpCtl { H = h, Cls = s.ToString(), Text = Text(h), L = r.L, T = r.T, R = r.R, B = r.B, On = IsWindowEnabled(h) };
  }
  public static List<IntPtr> Tops() { var a = new List<IntPtr>(); EnumWindows((h, l) => { if (IsWindowVisible(h)) a.Add(h); return true; }, IntPtr.Zero); return a; }
  public static List<IpCtl> Kids(IntPtr p) { var a = new List<IntPtr>(); EnumChildWindows(p, (h, l) => { if (IsWindowVisible(h)) a.Add(h); return true; }, IntPtr.Zero); var o = new List<IpCtl>(); foreach (var h in a) o.Add(Get(h)); return o; }
}
'@

[IpWin2]::Dpi()

function Log([string]$t, [string]$color = 'Gray') {
  [IO.File]::AppendAllText($OutFile, $t + "`r`n", (New-Object Text.UTF8Encoding $true))
  Write-Host "   $t" -ForegroundColor $color
}

function Num([string]$t) {
  $c = $t -replace '[^0-9,\-]', ''
  if (-not $c) { return $null }
  return [decimal]::Parse(($c -replace ',', '.'), [Globalization.CultureInfo]::InvariantCulture)
}

function Same($a, $b) { return ($null -ne $a -and [Math]::Abs([decimal]$a - [decimal]$b) -lt [decimal]0.005) }

function Owned([string]$pattern, [int]$onlyPid = 0) {
  return , @([IpWin2]::Tops() | Where-Object {
    if ($onlyPid -and [IpWin2]::Pid($_) -ne $onlyPid) { return $false }
    if ([IpWin2]::Text($_) -notlike $pattern) { return $false }
    $p = Get-Process -Id ([int][IpWin2]::Pid($_)) -ErrorAction SilentlyContinue
    $p -and $p.ProcessName -like 'kioskmanager.rep*' })
}

function Safe-Press($ctl) {
  if ($Forbidden -contains $ctl.Text.Trim()) { throw "Απαγορευμένο κουμπί: $($ctl.Text)" }
  [IpWin2]::Press($ctl.H)
}

function Field($kids, [string]$label) {
  $lab = @($kids | Where-Object { $_.Text.Trim() -eq $label -and ($_.Cls -like '*STATIC*' -or $_.Cls -like '*.BUTTON.*') })
  if ($lab.Count -ne 1) { throw "Δεν βρήκα μία ετικέτα «$label» (βρήκα $($lab.Count))." }
  $l = $lab[0]; $mid = ($l.T + $l.B) / 2
  $e = @($kids | Where-Object { $_.Cls -like '*.EDIT.*' -and $_.T -le $mid -and $_.B -ge $mid -and $_.L -ge ($l.R - 10) } | Sort-Object L)
  if (-not $e.Count) { throw "Δεν βρήκα πεδίο δεξιά από «$label»." }
  return $e[0]
}

# Ποιο παράθυρο σκεπάζει το σημείο, για να ξέρει ο χρήστης τι να κλείσει
function Over-Name([int]$x, [int]$y) { $h = [IpWin2]::At($x, $y); $p = Get-Process -Id ([int][IpWin2]::Pid($h)) -ErrorAction SilentlyContinue; return "«$([IpWin2]::Text($h))» του προγράμματος $(if ($p) { $p.ProcessName })." }
function Type-In($win, $field, [string]$text, [string]$after) {
  # Αν μια ειδοποίηση των Windows πάρει για λίγο τον κέρσορα, ξαναπροσπαθεί. Δεν γράφει ποτέ αν δεν είναι στο σωστό πεδίο.
  $in = $false; $why = ''
  for ($n = 0; $n -lt 15 -and -not $in; $n++) {
    if ($n) { Start-Sleep -Milliseconds 1200; $null = [IpWin2]::Front($win) }
    $got = $false; foreach ($at in 0.5, 0.15, 0.85) { if ([IpWin2]::Click($field.H, [int]($field.L + $at * ($field.R - $field.L)), [int](($field.T + $field.B) / 2))) { $got = $true; break } }
    # Σκεπασμένο: γράφει μόνο αν το παράθυρο είναι μπροστά και ο κέρσορας μπήκε στο ίδιο πεδίο
    if (-not $got -and [IpWin2]::GetForegroundWindow() -eq $win) { $over = Over-Name ([int](($field.L + $field.R) / 2)) ([int](($field.T + $field.B) / 2)); $got = [IpWin2]::Enter($field.H); if ($got) { Log "   (το πεδίο ήταν σκεπασμένο: $over Μπήκα χωρίς ποντίκι)" } }
    if (-not $got) { $why = "Κάτι είναι πάνω από το πεδίο: $(Over-Name ([int](($field.L + $field.R) / 2)) ([int](($field.T + $field.B) / 2)))"; continue }
    if ($n) { Start-Sleep -Milliseconds 300 }
    $fg = [IpWin2]::GetForegroundWindow()
    $in = $fg -eq $win -and [IpWin2]::Focus($win) -eq $field.H
    if (-not $in) { $why = "Ο κέρσορας δεν μπήκε στο σωστό πεδίο. Μπροστά ήταν: «$([IpWin2]::Text($fg))»." }
  }
  if (-not $in) { throw $why }
  if ($n -gt 1) { Log "   (ξαναπροσπάθησα $($n - 1) φορές: $why)" }
  [Windows.Forms.SendKeys]::SendWait('{HOME}+{END}' + [regex]::Replace($text, '[+^%~(){}\[\]]', '{$0}'))
  # Το Kiosk Manager ψάχνει όσο γράφεις και αργεί: περιμένει έως 8 δευτερόλεπτα να εμφανιστεί ολόκληρο το κείμενο
  for ($n = 0; $n -lt 80; $n++) { Start-Sleep -Milliseconds 100; if ([IpWin2]::Text($field.H) -eq $text) { break } }
  Start-Sleep -Milliseconds 100
  if ([IpWin2]::Text($field.H) -ne $text) { throw "Έγραψα '$text' και διάβασα '$([IpWin2]::Text($field.H))'." }
  [Windows.Forms.SendKeys]::SendWait($after); Start-Sleep -Milliseconds 500
}

$AE = [Windows.Automation.AutomationElement]; $VP = [Windows.Automation.ValuePattern]; $TS = [Windows.Automation.TreeScope]
function Cond($prop, $val) { return New-Object Windows.Automation.PropertyCondition $prop, $val }
$IsTree = Cond ($AE::ControlTypeProperty) ([Windows.Automation.ControlType]::Tree)
$IsItem = Cond ($AE::ControlTypeProperty) ([Windows.Automation.ControlType]::DataItem)
$IsTab = Cond ($AE::ControlTypeProperty) ([Windows.Automation.ControlType]::TabItem)
$Cache = New-Object Windows.Automation.CacheRequest
$Cache.Add($AE::NameProperty); $Cache.Add($VP::ValueProperty)

# Κελιά μιας γραμμής: όνομα στήλης -> τιμή
function Cells($row) {
  $r = @{}
  $Cache.Push()
  try { $cells = $row.FindAll($TS::Children, [Windows.Automation.Condition]::TrueCondition) } finally { $Cache.Pop() }
  foreach ($c in $cells) {
    $n = [string]$c.GetCachedPropertyValue($AE::NameProperty)
    if ($n) { $r[$n] = [string]$c.GetCachedPropertyValue($VP::ValueProperty) }
  }
  return $r
}

# Επιστρέφει ολόκληρη τη λίστα ως ένα αντικείμενο: το @(Grid …) μετρά πάντα 1. Θέλει @((Grid …) | ForEach-Object { $_ }).
function Grid($win, [string]$must) {
  $out = New-Object Collections.ArrayList
  foreach ($tree in $AE::FromHandle($win).FindAll($TS::Descendants, $IsTree)) {
    foreach ($row in $tree.FindAll($TS::Children, $IsItem)) {
      if ($row.Current.AutomationId -eq '-1') { continue }
      $c = Cells $row
      if ($c.ContainsKey($must)) { $null = $out.Add(@{ Cells = $c; El = $row }) }
    }
  }
  return , $out
}

function To-Date([string]$t) {
  if ($t -match '(\d{1,2})/(\d{1,2})/(\d{4})') { return (Get-Date -Year $Matches[3] -Month $Matches[2] -Day $Matches[1]).Date }
  return $null
}

function Bare([string]$n) { $x = $n.Trim() -replace '^0+(?=.)', ''; return $x.ToUpperInvariant() }

function Wait-Window([string]$pattern, [int]$procId, [int]$sec = 15) {
  for ($i = 0; $i -lt $sec * 2; $i++) {
    $w = Owned $pattern $procId
    if ($w.Count -eq 1) { Start-Sleep -Milliseconds 800; return $w[0] }
    Start-Sleep -Milliseconds 500
  }
  throw "Δεν άνοιξε το παράθυρο «$pattern»."
}

function Click-Element($win, $el) {
  if (-not [IpWin2]::Front($win)) { throw 'Δεν ήρθε μπροστά το παράθυρο.' }
  $b = $el.Current.BoundingRectangle
  if (-not [IpWin2]::ClickPid([IpWin2]::Pid($win), [int]($b.X + $b.Width / 2), [int]($b.Y + $b.Height / 2))) { throw "Κάτι είναι πάνω από το «$($el.Current.Name)»." }
}

# Πατά κουμπί της κεντρικής γραμμής και περιμένει το παράθυρό του. Αν το πρώτο πάτημα χάθηκε, ξαναπατά έως δύο φορές.
function Open-Tool($main, [int]$procId, [scriptblock]$find, [string]$pattern, [string]$label) {
  $before = Mine $procId
  for ($try = 1; $try -le 3; $try++) {
    $tool = @(& $find)
    if ($tool.Count -ne 1) { throw "Δεν βρήκα το κουμπί «$label» (βρήκα $($tool.Count))." }
    Click-Element $main $tool[0]
    for ($i = 0; $i -lt 20; $i++) {
      Start-Sleep -Milliseconds 500
      $w = Owned $pattern $procId
      if ($w.Count -eq 1) { Start-Sleep -Milliseconds 800; return $w[0] }
    }
    $new = Fresh $procId $before
    if ($new.Count) { foreach ($n in $new) { Describe $n }; throw "Αντί για «$label» άνοιξε άλλο παράθυρο. Δεν απάντησα." }
    if ($try -lt 3) { Log "   Το «$label» δεν άνοιξε, ξαναπατάω" }
  }
  $b = $tool[0].Current.BoundingRectangle; $m = [IpWin2]::Get($main)
  Log "   Κουμπί «$label»: $([int]$b.X),$([int]$b.Y) $([int]$b.Width)x$([int]$b.Height), ενεργό=$($tool[0].Current.IsEnabled). Kiosk Manager: $($m.L),$($m.T),$($m.R),$($m.B), ενεργό=$($m.On)"
  throw "Δεν άνοιξε το παράθυρο «$label», παρότι το πάτησα τρεις φορές."
}

function Set-Date($win, $pick, [DateTime]$date, [double]$at = 0.30) {
  if (-not [IpWin2]::Front($win)) { throw 'Δεν ήρθε μπροστά το παράθυρο.' }
  $x = [int]($pick.L + $at * ($pick.R - $pick.L)); $y = [int](($pick.T + $pick.B) / 2)
  $in = $false; $over = ''
  for ($n = 0; $n -lt 8 -and -not $in; $n++) {
    # Μια επεξήγηση ή ειδοποίηση σβήνει μόνη της όταν φύγει το ποντίκι από πάνω
    if ($n) { [Windows.Forms.Cursor]::Position = New-Object Drawing.Point 5, 5; Start-Sleep -Milliseconds 900; $null = [IpWin2]::Front($win) }
    foreach ($up in 0, 0.25, -0.25) { if ([IpWin2]::Click($pick.H, $x, [int]($y + $up * ($pick.B - $pick.T)))) { $in = $true; break } }
    if (-not $in) { $over = Over-Name $x $y }
  }
  # Σκεπασμένη: μπαίνει χωρίς ποντίκι. Πιο κάτω διαβάζει την ημερομηνία και σταματά αν δεν γράφτηκε σωστά
  if (-not $in -and [IpWin2]::GetForegroundWindow() -eq $win) { $in = [IpWin2]::Enter($pick.H); if ($in) { Log "   (η ημερομηνία ήταν σκεπασμένη: $over Μπήκα χωρίς ποντίκι)" } }
  if (-not $in) { throw "Κάτι είναι πάνω από την ημερομηνία: $over" }
  if ([IpWin2]::GetForegroundWindow() -ne $win -or [IpWin2]::Focus($win) -ne $pick.H) { throw 'Ο κέρσορας δεν μπήκε στην ημερομηνία.' }
  foreach ($part in 'dd', 'MM', 'yyyy') {
    [Windows.Forms.SendKeys]::SendWait($date.ToString($part)); Start-Sleep -Milliseconds 200
    [Windows.Forms.SendKeys]::SendWait('{RIGHT}'); Start-Sleep -Milliseconds 250
  }
  $got = To-Date ([IpWin2]::Text($pick.H))
  if ($got -ne $date.Date) { throw "Έβαλα ημερομηνία $($date.ToString('dd/MM/yyyy')) και διάβασα $([IpWin2]::Text($pick.H))." }
}

function Search($win, [DateTime]$from, [DateTime]$to, [string]$must) {
  $kids = [IpWin2]::Kids($win)
  $pick = @($kids | Where-Object { $_.Cls -like '*SysDateTimePick32*' } | Sort-Object T)
  if ($pick.Count -ne 2) { throw "Περίμενα 2 ημερομηνίες και βρήκα $($pick.Count)." }
  Set-Date $win $pick[0] $from
  if ((To-Date ([IpWin2]::Text($pick[1].H))) -ne $to.Date) { Set-Date $win $pick[1] $to }
  $lens = @($kids | Where-Object { $_.Cls -like '*.BUTTON.*' -and $_.On -and -not $_.Text.Trim() -and $_.L -gt $pick[0].R -and (($_.T + $_.B) / 2) -ge ($pick[0].T - 10) -and (($_.T + $_.B) / 2) -le ($pick[1].B + 10) } | Sort-Object R -Descending)
  if (-not $lens.Count) { throw 'Δεν βρήκα το κουμπί αναζήτησης.' }
  foreach ($try in 1, 2) {
    [IpWin2]::Press($lens[0].H)
    $last = -1
    for ($i = 0; $i -lt 12; $i++) {
      Start-Sleep -Milliseconds 1200
      $n = 0
      foreach ($tree in $AE::FromHandle($win).FindAll($TS::Descendants, $IsTree)) { $n += $tree.FindAll($TS::Children, $IsItem).Count }
      if ($n -gt 1 -and $n -eq $last) { return (Grid $win $must) }
      $last = $n
    }
  }
  return (Grid $win $must)
}

function Describe($h) {
  Log "ΠΑΡΑΘΥΡΟ: $([IpWin2]::Text($h))" 'Cyan'
  foreach ($k in [IpWin2]::Kids($h)) {
    $t = ($k.Text -replace '\s+', ' ').Trim()
    if ($t -or $k.Cls -like '*EDIT*' -or $k.Cls -like '*COMBO*') { Log "   [$($k.Cls)] '$t' ενεργό=$($k.On) θέση=$($k.L),$($k.T),$($k.R),$($k.B)" }
  }
}

function Color-Kind([int]$r, [int]$g, [int]$b) {
  if ($b -gt 170 -and $g -gt 120 -and $r -lt 90 -and ($b - $r) -gt 110) { return 'blue' }
  if ($r -gt 220 -and $g -gt 120 -and $g -lt 200 -and $b -lt 120) { return 'orange' }
  return ''
}

function Payment-State($kids) {
  $lab = @($kids | Where-Object { $_.Text.Trim() -eq 'να γίνει και πληρωμή:' })
  if ($lab.Count -ne 1) { return 'ΑΓΝΩΣΤΟ' }
  $w = 70; $h = $lab[0].B - $lab[0].T + 12
  $bmp = New-Object Drawing.Bitmap $w, $h
  $g = [Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($lab[0].R + 5, $lab[0].T - 6, 0, 0, $bmp.Size)
  $blue = 0; $orange = 0
  for ($x = 0; $x -lt $w; $x++) { for ($y = 0; $y -lt $h; $y++) {
    $p = $bmp.GetPixel($x, $y); $k = Color-Kind $p.R $p.G $p.B
    if ($k -eq 'blue') { $blue++ } elseif ($k -eq 'orange') { $orange++ }
  } }
  $g.Dispose(); $bmp.Dispose()
  $all = $w * $h
  if ($blue -gt 0.10 * $all -and $orange -lt 0.01 * $all) { return 'ΟΧΙ' }
  if ($orange -gt 0.10 * $all -and $blue -lt 0.01 * $all) { return 'ΝΑΙ' }
  return 'ΑΓΝΩΣΤΟ'
}

function Check-Payment($dlg) {
  if (-not [IpWin2]::Front($dlg)) { throw 'Δεν ήρθε μπροστά το παράθυρο τιμολόγησης.' }
  [Windows.Forms.Cursor]::Position = New-Object Drawing.Point 5, 5; Start-Sleep -Milliseconds 300
  $kids = [IpWin2]::Kids($dlg)
  $state = Payment-State $kids
  if ($state -eq 'ΝΑΙ') {
    Log 'Η πληρωμή ήταν ΝΑΙ. Τη γυρνάω στο ΟΧΙ.' 'Yellow'
    $lab = @($kids | Where-Object { $_.Text.Trim() -eq 'να γίνει και πληρωμή:' })[0]
    $x = $lab.R + 35; $y = [int](($lab.T + $lab.B) / 2)
    $sw1 = @($kids | Where-Object { $_.L -le $x -and $_.R -ge $x -and $_.T -le $y -and $_.B -ge $y -and ($_.R - $_.L) -lt 200 } | Sort-Object { ($_.R - $_.L) * ($_.B - $_.T) })
    if (-not $sw1.Count -or -not [IpWin2]::Click($sw1[0].H, $x, $y)) { throw 'Η πληρωμή είναι «ΝΑΙ» και δεν μπόρεσα να πατήσω τον διακόπτη. Δεν καταχώρησα.' }
    [Windows.Forms.Cursor]::Position = New-Object Drawing.Point 5, 5; Start-Sleep -Seconds 1
    $kids = [IpWin2]::Kids($dlg)
    $state = Payment-State $kids
  }
  if ($state -ne 'ΟΧΙ') { throw "Η πληρωμή είναι «$state» και όχι «ΟΧΙ». Δεν καταχώρησα." }
  $extra = @($kids | Where-Object { $_.Text -match 'πληρωμ' -and $_.Text.Trim() -ne 'να γίνει και πληρωμή:' })
  if ($extra.Count) { throw "Φαίνεται πεδίο πληρωμής: «$($extra[0].Text)». Δεν καταχώρησα." }
}

function Get-Dialog([int]$procId) {
  $d = @((Owned 'Kiosk Manager' $procId) | Where-Object { @([IpWin2]::Kids($_) | Where-Object { $_.Text -like '*Μετατροπή παραγγελίας*Τιμολόγιο αγοράς*' }).Count })
  return , $d
}

function Check-Dialog($dlg, $value, $total) {
  $k = [IpWin2]::Kids($dlg)
  if (-not @($k | Where-Object { $_.Text -like '*Μετατροπή παραγγελίας*' -and (Has-Name $_.Text $Supplier) }).Count) { throw "Το παράθυρο τιμολόγησης δεν είναι του $Supplier." }
  if ((Field $k 'Αριθμός τιμολογίου:').Text.Trim() -ne $InvoiceNo) { throw 'Λάθος αριθμός στο παράθυρο τιμολόγησης.' }
  # Το Kiosk Manager γράφει 2/12/2026 και όχι 02/12/2026, γι' αυτό συγκρίνει ημερομηνίες και όχι κείμενο
  $dates = @($k | Where-Object { $_.Cls -like '*SysDateTimePick32*' } | ForEach-Object { $_.Text })
  if (-not @($dates | Where-Object { (To-Date $_) -eq (To-Date $InvoiceDate) }).Count) { throw "Λάθος ημερομηνία στο παράθυρο τιμολόγησης: περίμενα $InvoiceDate και διάβασα $($dates -join ', ')." }
  if (-not @($k | Where-Object { $_.Cls -like '*COMBOBOX*' -and $_.Text -like 'ΤΙΜΟΛΟΓΙΟ ΑΓΟΡΑΣ (ΠΑΡΑΛΑΒΗ*' }).Count) { throw 'Λάθος τύπος παραστατικού.' }
  $v = Num (Field $k 'Σύνολο αξίας:').Text; $f = Num (Field $k 'Σύνολο ΦΠΑ:').Text
  # Στον πρώτο έλεγχο δέχεται έως 3 λεπτά διαφορά στρογγυλοποίησης. Πριν την καταχώρηση πρέπει να είναι ακριβώς ίδιος.
  if ($value) { if (-not (Same $f $Vat)) { throw "ΦΠΑ $f αντί για $Vat." } }
  elseif ($null -eq $f -or [Math]::Abs($f - $Vat - [decimal]$script:vatGap) -gt $(if ($script:vatGap) { [decimal]0.06 } else { [decimal]0.03 })) { throw "ΦΠΑ: το Kiosk Manager βγάζει $f και το τιμολόγιο γράφει $Vat." }
  if ($value -and -not (Same $v $value)) { throw "Σύνολο αξίας $v αντί για $value." }
  if ($total -and -not @($k | Where-Object { $_.Text -like '*€*' -and (Same (Num $_.Text) $total) }).Count) { throw "Δεν βλέπω τελικό σύνολο $total €." }
  if ([Math]::Abs($v - $Net) -gt [decimal]0.05) { throw "Σύνολο αξίας $v, μακριά από το $Net του τιμολογίου." }
}

function Known-Question($kids) {
  $t = (@($kids | Where-Object { $_.Cls -eq 'Static' -and $_.Text.Trim() } | ForEach-Object { $_.Text }) -join ' ') -replace '\s+', ' '
  return $t.Trim() -eq 'ΣΗΜΕΙΩΣΗ: θα γίνει παραλαβή τιμολογίου για όλα τα είδη της παραγγελίας και ενημέρωση της αποθήκης. Θέλετε να συνεχίσετε;'
}

# «Τιμή αγοράς μεγαλύτερη από την τιμή πώλησης»: η μόνη ερώτηση γραμμής που ξέρει. Αφορά μόνο το πρόχειρο.
function Price-Question($kids) {
  $t = (@($kids | Where-Object { $_.Cls -eq 'Static' -and $_.Text.Trim() } | ForEach-Object { $_.Text }) -join ' ') -replace '\s+', ' '
  return $t.Trim() -eq 'ΠΡΟΣΟΧΗ: η αρχική τιμή αγοράς τεμαχίου (προ ΦΠΑ) μεγαλύτερη από την τιμή πώλησης (Λιανική προ ΦΠΑ). Θέλετε να συνεχίσετε την καταχώρηση;'
}
function Yes-Price($h) {
  $yes = @([IpWin2]::Kids($h) | Where-Object { $_.Cls -eq 'Button' -and ($_.Text -replace '&', '').Trim() -eq 'Ναι' })
  if ($yes.Count -ne 1) { throw 'Δεν βρήκα το κουμπί «Ναι» στην ερώτηση για την τιμή.' }
  # Τα Windows αγνοούν το πάτημα όταν η ερώτηση δεν είναι μπροστά, γι' αυτό τη φέρνει πρώτα μπροστά
  for ($n = 0; $n -lt 3; $n++) {
    $null = [IpWin2]::Front($h)
    if ($n -eq 0) { Safe-Press $yes[0] }
    else { $y = [IpWin2]::Get($yes[0].H); $null = [IpWin2]::Click($y.H, [int](($y.L + $y.R) / 2), [int](($y.T + $y.B) / 2)) }
    for ($i = 0; $i -lt 6; $i++) { Start-Sleep -Milliseconds 400; if (-not [IpWin2]::IsWindowVisible($h)) { return } }
  }
  throw 'Η ερώτηση για την τιμή δεν έκλεισε.'
}
# Προηγούμενη καθαρή τιμή αγοράς: η τιμή που φέρνει έτοιμη το Kiosk Manager μείον τις εκπτώσεις της. $null αν δεν συμφωνεί με την κάρτα.
function Old-Cost($kids, [string]$card) {
  $shown = $null; if ($card -match '\(([^|()]*)\|') { $shown = Num $Matches[1] }
  if (-not $shown) { return $null }
  $p = Num (Field $kids 'Τιμή μονάδος:').Text
  if ($p) { foreach ($z in 'Έκπτωση1 (%):', 'Έκπτωση2 (%):', 'Έκπτωση3 (%):') { $d = Num (Field $kids $z).Text; if ($d) { $p = $p * (100 - $d) / 100 } } }
  if ($p -and [Math]::Abs($p - $shown) -le [decimal]0.006) { return $p }
  return $shown
}
# Ακρίβυνε: τουλάχιστον 1 λεπτό και 1%. Επιστρέφει κείμενο ή κενό.
function Price-Rise([string]$name, $old, [decimal]$new, $sale, [decimal]$vat) {
  if (-not $old -or ($new - $old) -lt [decimal]0.01 -or ($new / $old) -lt [decimal]1.01) { return '' }
  $t = "$($name): αγορά $(Dec ([Math]::Round($old, 3))) -> $(Dec ([Math]::Round($new, 3))) € (+$(Dec ([Math]::Round(($new / $old - 1) * 100, 1)))%)"
  if ($sale -and $sale -gt [decimal]0.02) {
    $n = $sale / (1 + $vat); $same = [Math]::Ceiling($sale * $new / $old * 10) / 10
    $t += " | λιανική $(Dec $sale) €, κέρδος $([Math]::Round(($n / $old - 1) * 100))% -> $([Math]::Round(($n / $new - 1) * 100))%"
    if ($same -gt $sale) { $t += ", για το ίδιο κέρδος $($same.ToString('0.00', [Globalization.CultureInfo]::InvariantCulture).Replace('.', ',')) €" }
  } else { $t += ' | χωρίς λιανική στην κάρτα' }
  return $t
}
# Ίδιος κωδικός: αγνοεί γράμματα και μηδενικά μπροστά (το KM κρατά «1710» για το FR1710), παύλες και το V του Παπαδόπουλου
function Code-Key([string]$c) { return (((($c -replace '[^\p{L}\p{Nd}]', '') -replace '^\p{L}+(?=\d)', '') -replace '^0+(?=.)', '') -replace '(?<=\d)[Vv]$', '').ToUpperInvariant() }
function Card-Sale([string]$t) { if ($t -match '\|([^|()]*)\)\s*$') { return (Num $Matches[1]) }; return $null }
# Απαντά «Ναι» μόνο στη γνωστή ερώτηση. Αν το είδος έχει κανονική λιανική, το τιμολόγιο δεν τιμολογείται, μένει στην άκρη.
function Answer-Price([int]$procId, $before, $line, $sale) {
  $new = Fresh $procId $before
  if (-not $new.Count) { return $false }
  if ($new.Count -ne 1 -or -not (Price-Question ([IpWin2]::Kids($new[0])))) { foreach ($n in $new) { Describe $n }; throw 'Το Kiosk Manager άνοιξε παράθυρο που δεν ξέρω. Δεν απάντησα.' }
  Yes-Price $new[0]
  if ($line.NoSale -or $line.Retail) { Log '   Αναλώσιμο ή πρώτη ύλη, συνεχίζω' }
  elseif ($null -ne $sale -and $sale -le [decimal]0.02) { Log "   Λιανική $(Dec $sale) € στην κάρτα, συνεχίζω" }
  else { $script:dear += "$($line.Name): τιμή αγοράς πάνω από τη λιανική ($sale €)"; Log "   Τιμή αγοράς πάνω από τη λιανική ($sale €), δεν θα το τιμολογήσω" 'Yellow' }
  return $true
}

function Fresh([int]$procId, $before) {
  return , @([IpWin2]::Tops() | Where-Object { [IpWin2]::Pid($_) -eq $procId -and $before -notcontains $_ -and ([IpWin2]::Get($_).Cls -notlike '*tooltips*') -and ([IpWin2]::Text($_) -or [IpWin2]::Kids($_).Count) })
}
function Mine([int]$procId) { return , @([IpWin2]::Tops() | Where-Object { [IpWin2]::Pid($_) -eq $procId }) }
function Plain([string]$t) {
  $d = $t.ToUpperInvariant().Normalize([Text.NormalizationForm]::FormD) -replace '\p{Mn}', ''
  return ($d -replace '[^\p{L}\p{Nd}]+', ' ').Trim()
}
# Η κάρτα που δείχνει η φόρμα: «ΟΝΟΜΑ (κόστος | markup | λιανική €)»
function Card($kids) {
  foreach ($k in $kids) { if ($k.Text -match '^(.*\S)\s+\([^()|]*\|[^()|]*\|[^()|]*\)\s*$') { return @{ Name = $Matches[1].Trim(); Text = $k.Text } } }
  return $null
}
# Ίδιο όνομα, ή τουλάχιστον τα μισά στοιχεία του ονόματος ίδια. Ο κωδικός ελέγχεται πάντα μετά, στη γραμμή.
function Name-Fits([string]$a, [string]$b) {
  $x = Plain $a; $y = Plain $b
  if ($x -eq $y) { return $true }
  $p = @($x -split ' ' | Select-Object -Unique); $q = @($y -split ' ' | Select-Object -Unique)
  $same = @($p | Where-Object { $q -contains $_ }).Count
  return ($same / [Math]::Max($p.Count, $q.Count)) -ge 0.5
}
function Lines-Of($win) { return , @((Grid $win 'Ποσότητα') | Where-Object { $_.Cells.ContainsKey('Περιγραφή') } | ForEach-Object { $_.Cells }) }
function Line-Hit($rows, $line) { return , @($rows | Where-Object { (Plain "$($_['Περιγραφή'])") -eq (Plain $(if ($line.Card) { $line.Card } else { $line.Name })) }) }
# Κιλά με δεκαδικά: η λίστα του Kiosk Manager δείχνει στρογγυλή ποσότητα (5,645 κιλά φαίνονται 6, Βούλα 31/12/2026). Μόνο τότε δέχεται τη στρογγυλή, και το σύνολο πρέπει πάντα να συμφωνεί. Η ακριβής ποσότητα έχει ήδη ελεγχθεί στο πεδίο πριν μπει η γραμμή.
function Qty-Good($shown, [decimal]$qty) { if ($null -eq $shown) { return $false }; if ($shown -eq $qty) { return $true }; return ([decimal]::Truncate($qty) -ne $qty -and [Math]::Abs($shown - $qty) -le [decimal]0.5) }
function Line-Good($r, $line) { return ((Qty-Good (Num $r['Ποσότητα']) ([decimal]$line.Qty)) -and [Math]::Abs((Num $r['Σύνολο']) - [decimal]$line.Total) -le [decimal]0.01) }

function Has-Name([string]$text, [string]$name) { return (' ' + (Plain $text) + ' ').Contains(' ' + (Plain $name) + ' ') }

function Find-Form([int]$procId) {
  $f = @((Owned '*Παραγγελία' $procId) + (Owned '*Διόρθωση Παραγγελίας' $procId) | Select-Object -Unique)
  return , @($f | Where-Object { $k = [IpWin2]::Kids($_); @($k | Where-Object { $_.Text -like "*αριθμό τιμολογίου $InvoiceNo*" }).Count -and @($k | Where-Object { Has-Name $_.Text $Supplier }).Count })
}

# Παραγγελίες από 1/1/2024: παράθυρο και γραμμές
function Open-Orders($main, [int]$procId) {
  $w = Open-Tool $main $procId { $AE::FromHandle($main).FindAll($TS::Descendants, [Windows.Automation.Condition]::TrueCondition) | Where-Object { $_.Current.Name -match '^Παραγγελίες\b' -and $_.Current.AutomationId -like '*UltraToolbar1*' } } "$StoreName*| *Αγορές" 'Παραγγελίες'
  $script:opened += $w
  $kids = [IpWin2]::Kids($w)
  $pick = @($kids | Where-Object { $_.Cls -like '*SysDateTimePick32*' } | Sort-Object L)
  if ($pick.Count -ne 2) { throw 'Δεν βρήκα τις ημερομηνίες στις Παραγγελίες.' }
  Set-Date $w $pick[0] (Get-Date -Year 2024 -Month 1 -Day 1).Date
  $box = [IpWin2]::Get($w)
  $lens = @($kids | Where-Object { $_.Cls -like '*.BUTTON.*' -and $_.On -and -not $_.Text.Trim() -and $_.L -gt ($box.L + 0.85 * ($box.R - $box.L)) -and (($_.T + $_.B) / 2) -ge ($pick[0].T - 100) -and (($_.T + $_.B) / 2) -le ($pick[0].B + 10) } | Sort-Object R -Descending)
  if (-not $lens.Count) { throw 'Δεν βρήκα την αναζήτηση στις Παραγγελίες.' }
  [IpWin2]::Press($lens[0].H)
  # Περιμένει δύο ίδιες αναγνώσεις, γιατί το παράθυρο ανοίγει ήδη με τις τελευταίες ημέρες
  $g = @(); $last = -1
  for ($i = 0; $i -lt 12; $i++) {
    Start-Sleep -Milliseconds 1800
    $g = @((Grid $w 'Αρ. τιμολογίου') | ForEach-Object { $_ })
    if ($i -ge 1 -and $g.Count -and $g.Count -eq $last) { break }
    $last = $g.Count
  }
  return @{ Win = $w; Rows = $g }
}
function Close-Orders([int]$procId) {
  foreach ($w in (Owned "$StoreName*| *Αγορές" $procId)) { [IpWin2]::Shut($w); Start-Sleep -Seconds 2 }
  $script:opened = @()
}
# Ανοίγει ξανά πρόχειρο που είχε μείνει στην άκρη: μολυβάκι, το πρώτο από τα τρία εικονίδια της γραμμής (μολυβάκι, σημείωμα, κάδος)
function Open-Draft($main, [int]$procId, $sup) {
  $o = Open-Orders $main $procId
  $m = @($o.Rows | Where-Object { "$($_.Cells['Προμηθευτής'])".Trim() -eq $sup.Name -and (Bare "$($_.Cells['Αρ. τιμολογίου'])") -eq (Bare $InvoiceNo) })
  if ($m.Count -ne 1) { Close-Orders $procId; throw "ΑΚΡΗ: Βρήκα $($m.Count) πρόχειρα με αυτόν τον αριθμό. Δεν άνοιξα κανένα." }
  $p = $null; if ($m[0].El.TryGetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern, [ref]$p)) { try { $p.ScrollIntoView() } catch { }; Start-Sleep -Milliseconds 400 }
  $cells = @($m[0].El.FindAll($TS::Children, [Windows.Automation.Condition]::TrueCondition) | ForEach-Object { $r = $_.Current.BoundingRectangle; if (-not $r.IsEmpty) { @{ Name = $_.Current.Name; L = $r.Left; T = $r.Top; R = $r.Right; B = $r.Bottom } } })
  $pen = Pick-Pencil $cells
  if (-not $pen) {
    Log 'Δεν είμαι σίγουρος για το μολυβάκι του πρόχειρου. Τα κελιά της γραμμής:' 'Yellow'
    foreach ($c in ($cells | Sort-Object { $_.L })) { Log "   '$($c.Name)' $([int]$c.L)-$([int]$c.R), $([int]$c.T)-$([int]$c.B)" }
    Close-Orders $procId; throw 'ΑΚΡΗ: Δεν μπόρεσα να ανοίξω το πρόχειρο.'
  }
  if (-not [IpWin2]::Front($o.Win)) { throw 'Δεν ήρθαν μπροστά οι Παραγγελίες.' }
  $before = Mine $procId
  if (-not [IpWin2]::ClickPid([uint32]$procId, [int](($pen.L + $pen.R) / 2), [int](($pen.T + $pen.B) / 2))) { throw 'Κάτι είναι πάνω από το μολυβάκι του πρόχειρου.' }
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 600
    $f = Find-Form $procId
    if ($f.Count -eq 1) { $script:opened = @(); Start-Sleep -Seconds 1; Log "Συνεχίζω το πρόχειρο $Supplier $InvoiceNo" 'Green'; return $f[0] }
    $new = Fresh $procId $before
    if ($i -ge 6 -and $new.Count) { foreach ($n in $new) { Describe $n }; throw 'Άνοιξε άλλο παράθυρο αντί για το πρόχειρο. Δεν απάντησα.' }
  }
  throw 'Δεν άνοιξε το πρόχειρο.'
}
# Ακριβώς τρία κελιά αριστερά από την «Κατάσταση»· το πιο αριστερό είναι το μολυβάκι. Αλλιώς κενό.
function Pick-Pencil($cells) {
  $st = @($cells | Where-Object { $_.Name -eq 'Κατάσταση' })
  if ($st.Count -ne 1) { return $null }
  $x = @($cells | Where-Object { $_.R -le ($st[0].L + 3) -and ($_.R - $_.L) -ge 12 -and ($_.B - $_.T) -ge 8 } | Sort-Object { $_.L })
  if ($x.Count -ne 3) { return $null }
  return $x[0]
}

# Προμηθευτές και περασμένα τιμολόγια των τελευταίων 4 μηνών
function Load-Entered($main, [int]$procId) {
  $w = Open-Tool $main $procId { $AE::FromHandle($main).FindAll($TS::Descendants, (Cond ($AE::NameProperty) 'Προμηθευτές')) | Where-Object { $_.Current.AutomationId -like '*UltraToolbar1*' } } "$StoreName*| *Προμηθευτές" 'Προμηθευτές'
  $script:opened += $w
  $sup = @()
  for ($i = 0; $i -lt 10 -and -not $sup.Count; $i++) { $sup = @((Grid $w 'ΑΦΜ') | ForEach-Object { $_.Cells }); if (-not $sup.Count) { Start-Sleep -Seconds 1 } }
  if (-not $sup.Count) { throw 'Δεν διάβασα τους προμηθευτές.' }
  $tab = @($AE::FromHandle($w).FindAll($TS::Descendants, $IsTab) | Where-Object { $_.Current.Name -eq 'Τιμολόγια' })
  if ($tab.Count -ne 1) { throw 'Δεν βρήκα την καρτέλα «Τιμολόγια».' }
  Click-Element $w $tab[0]; Start-Sleep -Seconds 2
  # Άδεια λίστα στους 4 μήνες: ή δεν διάβασα σωστά, ή το κατάστημα δεν περνούσε τιμολόγια (Εκάλη: τελευταίο 11/4/2026). Το δείχνουν τα παλιότερα.
  $ent = @((Search $w (Get-Date).Date.AddMonths(-4) (Get-Date).Date 'Παραστατικό') | ForEach-Object { $_.Cells })
  if (-not $ent.Count) { $ent = @((Search $w (Get-Date).Date.AddMonths(-24) (Get-Date).Date 'Παραστατικό') | ForEach-Object { $_.Cells }); if ($ent.Count) { Log "Τους τελευταίους 4 μήνες δεν υπάρχει τιμολόγιο. Βρήκα $($ent.Count) στους 24 μήνες." } }
  if (-not $ent.Count) { throw 'Δεν διάβασα κανένα περασμένο τιμολόγιο, άρα δεν μπορώ να ελέγξω για διπλό.' }
  [IpWin2]::Shut($w); Start-Sleep -Seconds 2; $script:opened = @()
  return @{ Sup = $sup; Ent = $ent }
}
function Has-Header($win, [string]$name) { return $AE::FromHandle($win).FindAll($TS::Descendants, (Cond ($AE::NameProperty) $name)).Count -gt 0 }
# Διαβάζει μία φορά: προμηθευτές, περασμένα τιμολόγια και πρόχειρα
function Load-State($main, [int]$procId) {
  $e = Load-Entered $main $procId; $sup = $e.Sup; $ent = $e.Ent
  $o = Open-Orders $main $procId; $w = $o.Win; $dra = @($o.Rows | ForEach-Object { $_.Cells })
  # Κανένα πρόχειρο: δεκτό μόνο αν φαίνεται η επικεφαλίδα της λίστας, αλλιώς η λίστα δεν άνοιξε
  if (-not $dra.Count -and -not (Has-Header $w 'Αρ. τιμολογίου')) { throw 'Δεν διάβασα τις πρόχειρες παραγγελίες, άρα δεν μπορώ να ελέγξω για διπλό.' }
  [IpWin2]::Shut($w); Start-Sleep -Seconds 2; $script:opened = @()
  Log "Διάβασα $($sup.Count) προμηθευτές, $($ent.Count) περασμένα και $($dra.Count) πρόχειρα."
  return @{ Sup = $sup; Ent = $ent; Dra = $dra }
}
function Sup-List($m) { return (@($m | ForEach-Object { "$("$($_['Επωνυμία'])".Trim()) (κωδικός $("$($_['Κωδικός'])".Trim()), ΑΦΜ $("$($_['ΑΦΜ'])".Trim()))" }) -join ' | ') }
function Find-Supplier($state, $v) {
  $afm = $v.Afm
  $m = @($state.Sup | Where-Object { "$($_['ΑΦΜ'])".Trim() -eq $afm }); $all = $m
  # Δεν υπάρχει με αυτό το ΑΦΜ, αλλά η παρτίδα γράφει τον κωδικό του: κενό ή παλιό ΑΦΜ (COFFEE UNION, ΚΑΤ) και ίδιο όνομα
  if (-not $m.Count -and $v.SupCode) {
    $m = @($state.Sup | Where-Object { "$($_['Κωδικός'])".Trim() -eq $v.SupCode -and (Name-Fits "$($_['Επωνυμία'])" $v.Label) }); $all = $m
    if ($m.Count -eq 1) { Log "   Προμηθευτής με τον κωδικό της παρτίδας, όχι με ΑΦΜ ${afm}: $(Sup-List $m)" }
  }
  # Ο ίδιος προμηθευτής σε δύο κάρτες με το ίδιο ΑΦΜ (ΡΑΠΤΟΔΗΜΟΣ, ΔΕΒΕΡΑΚΗ στο ΚΑΤ): αυτή που δέχεται τα τιμολόγια των τελευταίων μηνών
  if ($m.Count -gt 1) {
    $n = @{}; foreach ($x in $m) { $c = "$($x['Κωδικός'])".Trim(); $n[$c] = @($state.Ent | Where-Object { "$($_['Κωδικός'])".Trim() -eq $c }).Count }
    $top = @($n.Values | Sort-Object -Descending)
    if ($n.Count -eq $m.Count -and $top[0] -gt 0 -and $top[0] -gt $top[1]) {
      $m = @($m | Where-Object { $n["$($_['Κωδικός'])".Trim()] -eq $top[0] })
      Log "   ΑΦΜ $afm σε $($all.Count) κάρτες προμηθευτή. Παίρνω αυτή με τα $($top[0]) περασμένα τιμολόγια: $(Sup-List $m)"
    }
  }
  # Καμία δεν ξεχωρίζει από τα τιμολόγια (ΔΕΒΕΡΑΚΗ, ΚΑΤ 31/12/2026): μόνο με τον κωδικό της παρτίδας. Όχι με το όνομα: οι αγορές ήταν στην κάρτα που δεν ταίριαζε.
  if ($m.Count -gt 1 -and $v.SupCode) {
    $by = @($m | Where-Object { "$($_['Κωδικός'])".Trim() -eq $v.SupCode })
    if ($by.Count -eq 1) { $m = $by; Log "   ΑΦΜ $afm σε $($all.Count) κάρτες προμηθευτή. Παίρνω αυτή με τον κωδικό της παρτίδας: $(Sup-List $m)" }
  }
  if ($m.Count -ne 1) {
    if ($m.Count) { throw "ΑΚΡΗ: Περίμενα έναν προμηθευτή με ΑΦΜ $afm και βρήκα $($m.Count): $(Sup-List $m)" }
    $w1 = @((Plain $v.Label) -split ' ')[0]
    $near = @(if ($w1.Length -ge 4) { $state.Sup | Where-Object { @((Plain "$($_['Επωνυμία'])") -split ' ') -contains $w1 } } ) | Select-Object -First 4
    throw "ΑΚΡΗ: Περίμενα έναν προμηθευτή με ΑΦΜ $afm και βρήκα 0.$(if ($near) { " Μοιάζουν: $(Sup-List $near)" })"
  }
  return @{ Code = "$($m[0]['Κωδικός'])".Trim(); Name = "$($m[0]['Επωνυμία'])".Trim(); Codes = @($all | ForEach-Object { "$($_['Κωδικός'])".Trim() }); Names = @($all | ForEach-Object { "$($_['Επωνυμία'])".Trim() }) }
}
# Για διπλό κοιτάω όλες τις κάρτες του ίδιου ΑΦΜ, όχι μόνο αυτή που διάλεξα
function Check-Duplicate($state, $sup) {
  $codes = @(if ($sup.Codes) { $sup.Codes } else { $sup.Code }); $names = @(if ($sup.Names) { $sup.Names } else { $sup.Name })
  if (@($state.Ent | Where-Object { $codes -contains "$($_['Κωδικός'])".Trim() -and (Bare "$($_['Παραστατικό'])") -eq (Bare $InvoiceNo) }).Count) { return 'στα Τιμολόγια' }
  if (@($state.Dra | Where-Object { $names -contains "$($_['Προμηθευτής'])".Trim() -and (Bare "$($_['Αρ. τιμολογίου'])") -eq (Bare $InvoiceNo) }).Count) { return 'σε πρόχειρο' }
  return ''
}

function Empty-Form($h) {
  $k = [IpWin2]::Kids($h)
  if (-not @($k | Where-Object { $_.Text -like '*Καταχώρηση νέας παραγγελίας*' }).Count) { return $false }
  if (@($k | Where-Object { $_.Text -like '*αριθμό τιμολογίου*' }).Count) { return $false }
  return -not (Field $k 'Αρ. τιμολογίου:').Text.Trim()
}
function New-Draft($main, [int]$procId, [string]$code) {
  if (-not [IpWin2]::Front($main)) { throw 'Δεν ήρθε μπροστά το Kiosk Manager.' }
  $b = @([IpWin2]::Kids($main) | Where-Object { $_.Text.Trim() -eq 'Νέα παραλαβή' -and $_.On })
  if ($b.Count -eq 1) {
    if (-not [IpWin2]::ClickPid([uint32]$procId, [int](($b[0].L + $b[0].R) / 2), [int](($b[0].T + $b[0].B) / 2))) { throw 'Κάτι είναι πάνω από το «Νέα παραλαβή».' }
  } else {
    $u = @($AE::FromHandle($main).FindAll($TS::Descendants, (Cond ($AE::NameProperty) 'Νέα παραλαβή')))
    if ($u.Count -ne 1) { throw "Δεν βρήκα το κουμπί «Νέα παραλαβή» (βρήκα $($b.Count) και $($u.Count))." }
    Click-Element $main $u[0]
  }
  $w = Wait-Window "$StoreName*| *Παραγγελία" $procId
  if (-not [IpWin2]::Front($w)) { throw 'Δεν ήρθε μπροστά η φόρμα.' }
  $kids = [IpWin2]::Kids($w)
  $sf = Field $kids 'Προμηθευτής:'; $nf = Field $kids 'Αρ. τιμολογίου:'
  if ([IpWin2]::Text($sf.H) -or [IpWin2]::Text($nf.H)) { throw 'Η νέα φόρμα δεν είναι άδεια.' }
  # Πρώτα με τον κωδικό. Αν ταιριάζει σε πολλούς (το «4» φέρνει και τον 4F), ξαναπροσπαθεί με ολόκληρο το όνομα.
  $ok = $false
  # Οι πρώτοι 20 χαρακτήρες φτάνουν. Το πλήρες όνομα ελέγχεται πάντα μετά, δίπλα στο πεδίο.
  $short = $Supplier.Substring(0, [Math]::Min(20, $Supplier.Length)).Trim()
  foreach ($key in $code, $short) {
    if ($ok) { break }
    Type-In $w (Field ([IpWin2]::Kids($w)) 'Προμηθευτής:') $key '{ENTER}'
    # Περιμένει έως 8 δευτερόλεπτα να εμφανιστεί το όνομα του προμηθευτή, σε οποιοδήποτε πεδίο της φόρμας
    $seen = @()
    for ($i = 0; $i -lt 16 -and -not $ok; $i++) {
      Start-Sleep -Milliseconds 500
      $seen = @([IpWin2]::Kids($w) | Where-Object { $_.T -ge ($sf.T - 15) -and $_.T -le ($sf.B + 15) -and $_.L -gt ($sf.R - 5) -and $_.Text.Trim() })
      $ok = @($seen | Where-Object { Has-Name $_.Text $Supplier }).Count -gt 0
      if (-not $ok -and $i -ge 3) {
        $ui = @($AE::FromHandle($w).FindAll($TS::Descendants, [Windows.Automation.Condition]::TrueCondition) | Where-Object {
          $r = $_.Current.BoundingRectangle; $r.Top -ge ($sf.T - 15) -and $r.Top -le ($sf.B + 15) -and $r.Left -gt ($sf.R - 5) } | ForEach-Object {
          $p = $null; $v = $_.Current.Name
          if ($_.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern, [ref]$p)) { $v = "$v $($p.Current.Value)" }
          if ("$v".Trim()) { @{ Text = "$v"; Cls = "UIA $($_.Current.ClassName)" } } })
        $seen += $ui
        $ok = @($ui | Where-Object { Has-Name $_.Text $Supplier }).Count -gt 0
      }
    }
  }
  if (-not $ok) {
    Log "Στο πεδίο κωδικού γράφει: '$([IpWin2]::Text($sf.H))'. Δίπλα βλέπω:" 'Yellow'
    foreach ($x in $seen) { Log "   [$($x.Cls)] '$($x.Text)'" }
    $bk = @([IpWin2]::Kids($w) | Where-Object { $_.Cls -like '*.BUTTON.*' -and $_.Text.Trim() -eq 'Επιστροφή' })
    if ($bk.Count -eq 1) { Safe-Press $bk[0]; Start-Sleep -Seconds 2 }
    throw "ΑΚΡΗ: Ο κωδικός $code δεν έφερε τον $Supplier. Δεν άνοιξα πρόχειρο και έκλεισα τη φόρμα."
  }
  Type-In $w (Field ([IpWin2]::Kids($w)) 'Αρ. τιμολογίου:') $InvoiceNo '{TAB}'
  $pick = @([IpWin2]::Kids($w) | Where-Object { $_.Cls -like '*SysDateTimePick32*' })
  if ($pick.Count -ne 1) { throw 'Δεν βρήκα την ημερομηνία της φόρμας.' }
  Set-Date $w $pick[0] ([DateTime]::ParseExact($InvoiceDate, 'dd/MM/yyyy', [Globalization.CultureInfo]::InvariantCulture)) 0.08
  $kids = [IpWin2]::Kids($w)
  if ((Field $kids 'Αρ. τιμολογίου:').Text.Trim() -ne $InvoiceNo) { throw 'Ο αριθμός τιμολογίου δεν γράφτηκε σωστά.' }
  # Μπλε βέλος: το πιο δεξιό κουμπί χωρίς κείμενο στο ύψος των βασικών στοιχείων
  $top = Field $kids 'Προμηθευτής:'; $low = Field $kids 'Περιγραφή:'; $box = [IpWin2]::Get($w)
  $go = @($kids | Where-Object { $_.Cls -like '*.BUTTON.*' -and $_.On -and -not $_.Text.Trim() -and $_.L -gt ($box.L + 0.9 * ($box.R - $box.L)) -and (($_.T + $_.B) / 2) -ge $top.T -and (($_.T + $_.B) / 2) -le $low.B })
  if ($go.Count -ne 1) { throw "Δεν είμαι σίγουρος για το μπλε βέλος (βρήκα $($go.Count))." }
  $before = Mine $procId
  Safe-Press $go[0]
  for ($i = 0; $i -lt 16; $i++) {
    Start-Sleep -Milliseconds 700
    $f = Find-Form $procId
    if ($f.Count -eq 1) { Log "Άνοιξε πρόχειρο: $Supplier $InvoiceNo ($InvoiceDate)" 'Green'; return $f[0] }
    $new = Fresh $procId $before
    if ($new.Count) { foreach ($n in $new) { Describe $n }; throw 'Το Kiosk Manager άνοιξε παράθυρο. Δεν απάντησα.' }
  }
  throw 'Δεν επιβεβαιώθηκε ότι άνοιξε το πρόχειρο.'
}

# Φέρνει την κάρτα με barcode. $true αν βρέθηκε η σωστή.
$script:codeMiss = 0
function Card-Fits([string]$name, $line) { if ($line.Exact) { return (Plain $name) -eq (Plain ([string]$line.Name)) }; return (Name-Fits $name ([string]$line.Name)) }
# Ο μεγάλος φακός δίπλα στο «Είδος»: το δεξιότερο εικονίδιο της ίδιας σειράς, κοντά στο πεδίο. Πιο δεξιά είναι τα εικονίδια της φόρμας, που δεν τα θέλουμε.
function Item-Lens($kids, $field) {
  $h = $field.B - $field.T; $mid = ($field.T + $field.B) / 2
  $c = @($kids | Where-Object { $_.Cls -notlike '*EDIT*' -and $_.On -and -not $_.Text.Trim() -and $_.L -ge ($field.R - 4) -and $_.R -le ($field.R + 6 * $h) -and $_.T -le $mid -and $_.B -ge $mid -and ($_.R - $_.L) -ge 0.5 * $h -and ($_.R - $_.L) -le 3 * $h } | Sort-Object R -Descending)
  if ($c.Count -lt 2) { return $null }; return $c[0]
}
# Πού είναι το τικ της γραμμής: το κελί ακριβώς αριστερά από την περιγραφή
function Tick-Point($cells, $name, $row) {
  $left = @($cells | Where-Object { $_.R -le ($name.L + 3) -and ($_.R - $_.L) -ge 8 } | Sort-Object R -Descending)
  $y = [int](($name.T + $name.B) / 2)
  if ($left.Count) { return @{ X = [int](($left[0].L + $left[0].R) / 2); Y = $y } }
  return @{ X = [int]($name.L - 0.7 * ($row.B - $row.T)); Y = $y }
}
function Rect-Of($el) { $r = $el.Current.BoundingRectangle; if ($r.IsEmpty) { return $null }; return @{ L = $r.Left; T = $r.Top; R = $r.Right; B = $r.Bottom } }
# Βρίσκει το είδος με το όνομα, όπως ο χρήστης: όνομα στο «Είδος», μεγάλος φακός, τικ στη γραμμή (βίντεο ιδιοκτήτη, Βούλα 29/12/2026). Το πεδίο με ENTER δέχεται μόνο barcode.
# Δέχεται μόνο κάρτα με ακριβώς το ίδιο όνομα. Αν υπάρχουν δύο με το ίδιο όνομα, αποφασίζει ο εσωτερικός κωδικός.
function Search-Item($win, [int]$procId, $line) {
  $c = Card ([IpWin2]::Kids($win)); if ($c -and (Card-Fits $c.Name $line)) { $line | Add-Member -NotePropertyName Card -NotePropertyValue $c.Name -Force; Log "Κάρτα (ήδη ανοιχτή): $($c.Text)"; return $true }
  $name = ([string]$line.Name).Trim(); $inner = @(@($line.Barcodes) | Where-Object { "$_".Trim() -and (Plain "$_") -ne (Plain $name) -and "$_" -notmatch '^(\d{8}|\d{12,14})$' })
  if (-not [IpWin2]::Front($win)) { throw 'Δεν ήρθε μπροστά η φόρμα.' }
  $field = Field ([IpWin2]::Kids($win)) 'Είδος:'
  # Αν το πεδίο δεν χωρά ολόκληρο το όνομα, φτάνει η αρχή του: η λίστα ελέγχεται μετά με το πλήρες όνομα
  try { Type-In $win $field $name '' } catch { $got = [IpWin2]::Text($field.H); if ($got.Length -lt 4 -or -not $name.StartsWith($got)) { throw } }
  $lens = Item-Lens ([IpWin2]::Kids($win)) $field; if (-not $lens) { Describe $win; throw 'Δεν βρήκα τον φακό δίπλα στο «Είδος».' }
  $before = Mine $procId
  if (-not [IpWin2]::ClickPid([uint32]$procId, [int](($lens.L + $lens.R) / 2), [int](($lens.T + $lens.B) / 2))) { throw 'Κάτι είναι πάνω από τον φακό του είδους.' }
  $w = $null
  for ($i = 0; $i -lt 24 -and -not $w; $i++) {
    Start-Sleep -Milliseconds 500; $new = Fresh $procId $before
    # Όταν το όνομα ταιριάζει σε ένα μόνο είδος, ο φακός βάζει την κάρτα κατευθείαν στη φόρμα, χωρίς λίστα (Βούλα 31/12/2026)
    if (-not $new.Count) { $c = Card ([IpWin2]::Kids($win)); if ($c -and (Card-Fits $c.Name $line)) { $line | Add-Member -NotePropertyName Card -NotePropertyValue $c.Name -Force; Log "Κάρτα: $($c.Text)"; return $true } }
    # Το πρώτο κλικ μπορεί να χαθεί, όσο η φόρμα φεύγει από το πεδίο: ένα δεύτερο, μόνο αν δεν άνοιξε τίποτα
    if ($i -eq 11 -and -not $new.Count) { $null = [IpWin2]::Front($win); $null = [IpWin2]::ClickPid([uint32]$procId, [int](($lens.L + $lens.R) / 2), [int](($lens.T + $lens.B) / 2)) }
    if ($new.Count -gt 1 -or ($new.Count -and $i -gt 4 -and -not @([IpWin2]::Kids($new[0]) | Where-Object { $_.Text.Trim() -eq 'Αναζήτηση είδους' }).Count)) { foreach ($n in $new) { Describe $n }; throw 'Ο φακός άνοιξε άλλο παράθυρο. Δεν απάντησα.' }
    if ($new.Count -and @([IpWin2]::Kids($new[0]) | Where-Object { $_.Text.Trim() -eq 'Αναζήτηση είδους' }).Count) { $w = $new[0] }
  }
  if (-not $w) {
    Log "   Πάτησα τον φακό στο $([int]$lens.L)-$([int]$lens.R), $([int]$lens.T)-$([int]$lens.B). Πεδίο «Είδος»: $([int]$field.L)-$([int]$field.R), $([int]$field.T)-$([int]$field.B). Γράφει «$([IpWin2]::Text($field.H))»." 'Yellow'
    foreach ($k in @([IpWin2]::Kids($win) | Where-Object { $_.T -le $field.B -and $_.B -ge $field.T })) { Log "   [$($k.Cls)] '$($k.Text)' ενεργό=$($k.On) $([int]$k.L)-$([int]$k.R), $([int]$k.T)-$([int]$k.B)" }
    throw 'Δεν άνοιξε η «Αναζήτηση είδους».'
  }
  $rows = @(); $hit = @(); $last = -1
  for ($i = 0; $i -lt 16; $i++) {
    Start-Sleep -Milliseconds 600; $rows = @((Grid $w 'Περιγραφή') | ForEach-Object { $_ }); $hit = @($rows | Where-Object { Card-Fits "$($_.Cells['Περιγραφή'])" $line })
    if ($rows.Count -eq $last -and ($hit.Count -or $i -ge 12)) { break }; $last = $rows.Count
  }
  if ($hit.Count -gt 1) { $hit = Same-Pick $hit $line }
  if ($hit.Count -ne 1) {
    Log "   Αναζήτηση «$name»: $($rows.Count) είδη, $($hit.Count) με αυτό το όνομα" 'Yellow'; Log-Rows $rows
    [IpWin2]::Shut($w); Start-Sleep -Seconds 1; if ([IpWin2]::IsWindowVisible($w)) { throw 'Η «Αναζήτηση είδους» δεν έκλεισε.' }
    $field = Field ([IpWin2]::Kids($win)) 'Είδος:'; if ([IpWin2]::Text($field.H)) { $null = [IpWin2]::SetText($field.H, '') }; return $false
  }
  $el = $hit[0].El; $p = $null; if ($el.TryGetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern, [ref]$p)) { try { $p.ScrollIntoView() } catch { }; Start-Sleep -Milliseconds 400 }
  $row = Rect-Of $el; $desc = @($el.FindAll($TS::Children, (Cond ($AE::NameProperty) 'Περιγραφή'))); if (-not $desc.Count) { throw 'Δεν βρήκα την περιγραφή στη λίστα.' }; $nameAt = Rect-Of $desc[0]
  if (-not $row -or -not $nameAt) { throw 'Η γραμμή του είδους δεν φαίνεται στη λίστα.' }
  $cells = @($el.FindAll($TS::Children, [Windows.Automation.Condition]::TrueCondition) | ForEach-Object { Rect-Of $_ } | Where-Object { $_ })
  $at = Tick-Point $cells $nameAt $row
  for ($try = 0; $try -lt 2 -and [IpWin2]::IsWindowVisible($w); $try++) {
    $null = [IpWin2]::Front($w); if (-not [IpWin2]::ClickPid([uint32]$procId, $at.X, $at.Y)) { throw 'Κάτι είναι πάνω από το τικ του είδους.' }
    for ($i = 0; $i -lt 10 -and [IpWin2]::IsWindowVisible($w); $i++) { Start-Sleep -Milliseconds 400 }
  }
  if ([IpWin2]::IsWindowVisible($w)) {
    Log "   Το τικ δεν έπιασε στο $($at.X),$($at.Y). Γραμμή $([int]$row.L)-$([int]$row.R), όνομα από $([int]$nameAt.L), κελιά: $(@($cells | ForEach-Object { "$([int]$_.L)-$([int]$_.R)" }) -join ' ')" 'Yellow'
    [IpWin2]::Shut($w); throw 'Δεν μπόρεσα να διαλέξω το είδος από τη λίστα.'
  }
  for ($i = 0; $i -lt 15; $i++) {
    $c = Card ([IpWin2]::Kids($win)); if ($c -and (Card-Fits $c.Name $line)) { $line | Add-Member -NotePropertyName Card -NotePropertyValue $c.Name -Force; Log "Κάρτα: $($c.Text)"; return $true }
    Start-Sleep -Milliseconds 400
  }
  throw "Διάλεξα «$name» και η φόρμα δείχνει «$($c.Name)». Δεν πρόσθεσα τη γραμμή."
}
# Δύο κάρτες με το ίδιο barcode (ΚΑΤ 30/12/2026, MONO CREATINE RASPBERRY): είναι το ίδιο προϊόν. Παίρνει αυτήν από όπου φεύγουν οι πωλήσεις, δηλαδή τη μόνη με αρνητική αποθήκη.
# Αλλιώς τη μόνη με το ίδιο όνομα, αλλιώς τη μόνη με τον κωδικό του τιμολογίου. Αν δεν ξεχωρίζει, -1.
function Twin-Pick($cells, $line, [string]$bc) {
  $cells = @($cells); if ($cells.Count -lt 2) { return -1 }
  foreach ($c in $cells) { if (@("$($c['BARCODE'])" -split '[,;\s]+') -notcontains $bc) { return -1 } }
  $all = 0..($cells.Count - 1); $code = Code-Key "$($line.Code)"
  $sold = @($all | Where-Object { $n = Num "$($cells[$_]['Αποθήκη'])"; $null -ne $n -and $n -lt 0 }); if ($sold.Count -eq 1) { return $sold[0] }
  $same = @($all | Where-Object { (Plain "$($cells[$_]['Περιγραφή'])") -eq (Plain "$($line.Name)") }); if ($same.Count -eq 1) { return $same[0] }
  if ($code) { $own = @($all | Where-Object { @("$($cells[$_]['Κωδικός τιμολόγιο'])" -split '[,\s]+' | Where-Object { $_ } | ForEach-Object { Code-Key $_ }) -contains $code }); if ($own.Count -eq 1) { return $own[0] } }
  return -1
}
# Δύο κάρτες με ακριβώς το ίδιο όνομα στην ίδια λίστα (Βούλα 31/12/2026, VF PLUS 104385): πρώτα αυτή με τον εσωτερικό κωδικό του είδους, αλλιώς η μόνη με αρνητική αποθήκη, από όπου φεύγουν οι πωλήσεις. Αν δεν ξεχωρίζει, καμία.
function Same-Pick($hits, $line) {
  $hits = @($hits); $inner = @(@($line.Barcodes) | Where-Object { "$_".Trim() -and (Plain "$_") -ne (Plain ([string]$line.Name)) -and "$_" -notmatch '^(\d{8}|\d{12,14})$' })
  if ($inner.Count) { $own = @($hits | Where-Object { "$($_.Cells['Εσωτ. κωδικός'])".Trim() -eq "$($inner[0])".Trim() }); if ($own.Count -eq 1) { return , $own }; if ($own.Count) { $hits = $own } }
  # Η «Αναζήτηση είδους» δείχνει την ίδια κάρτα μία φορά για κάθε κωδικό τιμολογίου της (Βούλα 31/12/2026): ίδιος εσωτερικός κωδικός και ίδια λιανική είναι μία κάρτα. Προτιμά τη γραμμή με τον κωδικό του τιμολογίου.
  $keys = @($hits | ForEach-Object { "$($_.Cells['Εσωτ. κωδικός'])".Trim() + '|' + "$($_.Cells['Λιανική'])".Trim() } | Select-Object -Unique)
  if ($keys.Count -eq 1 -and -not $keys[0].StartsWith('|')) {
    $k = Code-Key "$($line.Code)"; $mine = @($hits | Where-Object { $k -and (Code-Key "$($_.Cells['κωδ τιμολογίου'])") -eq $k }); if (-not $mine.Count) { $mine = $hits }
    Log "   Η ίδια κάρτα $($hits.Count) φορές στη λίστα (κωδικός $("$($hits[0].Cells['Εσωτ. κωδικός'])".Trim()))"; return , @($mine[0])
  }
  $sold = @($hits | Where-Object { $n = Num "$($_.Cells['Αποθήκη'])"; $null -ne $n -and $n -lt 0 }); if ($sold.Count -eq 1) { return , $sold }
  return , $hits
}
# Για την αναφορά: τι έδειχνε η λίστα όταν δεν διάλεξε
function Log-Rows($rows) { foreach ($r in @($rows | Select-Object -First 6)) { Log "      $(@($r.Cells.Keys | Sort-Object | Where-Object { "$($r.Cells[$_])".Trim() } | ForEach-Object { "$($_): $($r.Cells[$_])" }) -join ' | ')" } }
function Load-Card($win, [int]$procId, $line) {
  # Αν τα barcodes του είδους είναι σε δύο κάρτες, προτιμά αυτήν με ακριβώς το ίδιο όνομα
  # Exact: από φωτογραφία, όπου μπορεί να γράψει κωδικό ή όνομα. Δέχεται μόνο κάρτα με ακριβώς το ίδιο όνομα, αλλιώς δοκιμάζει το επόμενο.
  # Μόνο κανονικά μήκη barcode (8, 12, 13, 14). Οι εσωτερικοί κωδικοί του ΚΑΤ έχουν 9 ψηφία (100029858) και δεν βρίσκονταν ποτέ, απλώς αργούσαν.
  $all = @($line.Barcodes); $near = $null; $exact = [bool]$line.Exact
  # Χωρίς barcode: πρώτα ο κωδικός του προμηθευτή, που το Kiosk Manager κρατά στην κάρτα, και μετά αναζήτηση με το όνομα. Αν δύο φορές δεν τον δέχτηκε, δεν τον ξαναδοκιμάζει σε αυτό το πέρασμα.
  $own = ''; if ($exact) { $all = @($all | Where-Object { "$_" -match '^(\d{8}|\d{12,14})$' }); if ($script:codeMiss -lt 2 -and "$($line.Code)" -match '^[\p{L}\p{Nd}][\p{L}\p{Nd}\-./]+$') { $own = "$($line.Code)"; $all += $own }; if (-not $all.Count) { return (Search-Item $win $procId $line) } }
  for ($bi = 0; $bi -le $all.Count; $bi++) {
    if ($bi -eq $all.Count) { if (-not $near) { break }; $bc = $near } else { $bc = $all[$bi] }
    if (-not [IpWin2]::Front($win)) { throw 'Δεν ήρθε μπροστά η φόρμα.' }
    $kids = [IpWin2]::Kids($win)
    $old = ''; $c = Card $kids; if ($c) { $old = $c.Text }
    $code = Field $kids 'Είδος:'
    # Από διακοπή: η ίδια κάρτα είναι ήδη φορτωμένη
    if ($c -and ($exact -or $code.Text.Trim() -eq $bc) -and (Card-Fits $c.Name $line)) { $line | Add-Member -NotePropertyName Card -NotePropertyValue $c.Name -Force; Log "Κάρτα (ήδη ανοιχτή): $($c.Text)"; return $true }
    $before = Mine $procId
    Type-In $win $code $bc '{ENTER}'
    for ($i = 0; $i -lt 12; $i++) {
      Start-Sleep -Milliseconds 400
      $new = Fresh $procId $before
      if ($new.Count) {
        $pick = @($new | Where-Object { [IpWin2]::Text($_) -like '*επιλογή είδους' })
        if ($pick.Count) {
          Start-Sleep -Milliseconds 700
          $opts = @((Grid $pick[0] 'Περιγραφή') | ForEach-Object { $_.Cells })
          if ($exact) {
            $seen = @((Grid $pick[0] 'Περιγραφή') | ForEach-Object { $_ }); $hit = @($seen | Where-Object { Card-Fits "$($_.Cells['Περιγραφή'])" $line })
            if ($hit.Count -gt 1) { $hit = Same-Pick $hit $line; if ($hit.Count -eq 1) { Log "   $($bc): δύο κάρτες με το ίδιο όνομα, παίρνω αυτήν με κωδικό $($hit[0].Cells['Εσωτ. κωδικός']) και αποθήκη $($hit[0].Cells['Αποθήκη'])" 'Yellow' } }
            if ($hit.Count -ne 1) { Log "   $($bc): η λίστα έχει $($opts.Count) είδη και $($hit.Count) με αυτό το όνομα"; Log-Rows $seen; [IpWin2]::Shut($pick[0]); Start-Sleep -Seconds 1; if ([IpWin2]::IsWindowVisible($pick[0])) { throw 'Η λίστα επιλογής είδους δεν έκλεισε.' }; break }
            Click-Element $pick[0] $hit[0].El; Start-Sleep -Milliseconds 500; $opts = @($hit[0].Cells)
          }
          if (-not $exact) {
            $list = @((Grid $pick[0] 'Περιγραφή') | ForEach-Object { $_ }); $at = Twin-Pick @($list | ForEach-Object { $_.Cells }) $line "$bc"
            if ($at -ge 0) {
              $mine = "$($list[$at].Cells['Περιγραφή'])".Trim(); $rest = @(0..($list.Count - 1) | Where-Object { $_ -ne $at } | ForEach-Object { "$($list[$_].Cells['Περιγραφή'])".Trim() }) -join ', '
              Log "   Δύο κάρτες με barcode $($bc): παίρνω «$mine» (αποθήκη $($list[$at].Cells['Αποθήκη'])), όχι «$rest»" 'Yellow'
              $script:twins += "$mine | $bc | και στην κάρτα «$rest»"
              $line.Name = $mine; $line | Add-Member -NotePropertyName Twin -NotePropertyValue $true -Force
              Click-Element $pick[0] $list[$at].El; Start-Sleep -Milliseconds 500; $opts = @($list[$at].Cells)
            }
          }
          $names = @($opts | ForEach-Object { "$($_['Περιγραφή'])".Trim() } | Select-Object -Unique)
          if ($names.Count -ne 1 -or -not (Name-Fits $names[0] $line.Name)) { [IpWin2]::Shut($pick[0]); Start-Sleep -Seconds 1; $aside = ''; if (-not [IpWin2]::IsWindowVisible($pick[0])) { $aside = 'ΑΚΡΗ: ' }; throw "$($aside)Η λίστα επιλογής για το $bc έχει: $($names -join ', '). Δεν διάλεξα." }
          $ok = @([IpWin2]::Kids($pick[0]) | Where-Object { $_.Cls -like '*.BUTTON.*' -and $_.Text.Trim() -eq 'Επιλογή' })
          if ($ok.Count -ne 1) { throw 'Δεν βρήκα το κουμπί «Επιλογή».' }
          Safe-Press $ok[0]; Start-Sleep -Seconds 1; continue
        }
        $nk = [IpWin2]::Kids($new[0]); $txt = (@($nk | ForEach-Object { $_.Text }) -join ' ') -replace '\s+', ' '
        # «δεν βρέθηκε»: μόνο ΟΚ ή Όχι, ποτέ δημιουργία νέου είδους
        $no = @($nk | Where-Object { $_.Cls -like '*BUTTON*' -and ($_.Text -replace '&', '').Trim() -in 'Όχι', 'No' })
        $okb = @($nk | Where-Object { $_.Cls -like '*BUTTON*' -and $_.Text.Trim() })
        if ($txt -match 'δεν (βρέθηκ|υπάρχ|εντοπίστηκ)' -and ($no.Count -eq 1 -or $okb.Count -eq 1)) {
          $b = $okb[0]; if ($no.Count -eq 1) { $b = $no[0] }
          if ($own -and $bc -eq $own) { $script:codeMiss++ }
          Log "   $($bc): $($txt.Trim())"; Safe-Press $b; Start-Sleep -Milliseconds 800; break
        }
        foreach ($n in $new) { Describe $n }
        throw "Άγνωστο παράθυρο για το $bc. Δεν απάντησα."
      }
      $c = Card ([IpWin2]::Kids($win))
      if ($c -and $c.Text -ne $old) {
        if (-not $exact -and $bi -lt ($all.Count - 1) -and (Name-Fits $c.Name $line.Name) -and (Plain $c.Name) -ne (Plain $line.Name)) { if (-not $near) { $near = $bc }; Log "   $($bc): $($c.Name), δοκιμάζω και το άλλο barcode"; break }
        if (Card-Fits $c.Name $line) { if ($own -and $bc -eq $own) { $script:codeMiss = -1000; Log "   Βρέθηκε με τον κωδικό προμηθευτή $own" }; $line | Add-Member -NotePropertyName Card -NotePropertyValue $c.Name -Force; Log "Κάρτα: $($c.Text)"; return $true }
        if ($exact) { Log "   $($bc): βγάζει «$($c.Name)», δεν είναι αυτό"; break }
        throw "ΑΚΡΗ: Το barcode $bc είναι στο Kiosk Manager το «$($c.Name)» και όχι το «$($line.Name)». Δεν πρόσθεσα τη γραμμή."
      }
    }
    # Κανένα μήνυμα «δεν βρέθηκε» και ίδια κάρτα με πριν: και τα δύο barcodes είναι στην ίδια κάρτα
    if ($i -ge 12 -and $near) {
      $c = Card ([IpWin2]::Kids($win))
      if ($c -and (Card-Fits $c.Name $line)) { $line | Add-Member -NotePropertyName Card -NotePropertyValue $c.Name -Force; Log "Κάρτα: $($c.Text)"; return $true }
    }
    # Δεν βρέθηκε με αυτό: καθαρίζω το πεδίο και δοκιμάζω το επόμενο barcode
    $code = Field ([IpWin2]::Kids($win)) 'Είδος:'
    if ([IpWin2]::Text($code.H)) { $null = [IpWin2]::SetText($code.H, ''); Start-Sleep -Milliseconds 300 }
  }
  if ($exact) { return (Search-Item $win $procId $line) }
  return $false
}

function Dec([decimal]$v) { return $v.ToString('0.######', [Globalization.CultureInfo]::InvariantCulture).Replace('.', ',') }

# Μολυβάκι στην ονομασία -> «Διόρθωση κωδικού τιμολογίου». Σε κενό γράφει τον κωδικό, αλλιώς γράφει το $full (παλιός,νέος με κόμμα). '' αν γράφτηκε, αλλιώς ο λόγος.
function Write-Code($win, [int]$procId, $line, [string]$has, [string]$full) {
  if ($line.Code -and $line.Code -notmatch '^[\p{L}\p{Nd}][\p{L}\p{Nd}\-./]*$') { return 'ο κωδικός έχει ειδικούς χαρακτήρες' }
  $key = Plain $(if ($line.Card) { $line.Card } else { $line.Name })
  $row = @((Grid $win 'Ποσότητα') | Where-Object { (Plain "$($_.Cells['Περιγραφή'])") -eq $key })
  if ($row.Count -ne 1) { return 'δεν βρήκα μία γραμμή' }
  $cell = @($row[0].El.FindAll($TS::Children, (Cond ($AE::NameProperty) 'Περιγραφή')))
  if ($cell.Count -ne 1) { return 'δεν βρήκα το κελί της ονομασίας' }
  $p = $null; if ($cell[0].TryGetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern, [ref]$p)) { try { $p.ScrollIntoView() } catch { }; Start-Sleep -Milliseconds 300 }
  $r = $cell[0].Current.BoundingRectangle
  if ($r.IsEmpty -or $r.Height -lt 8 -or $r.Width -lt 40) { return 'το μολυβάκι δεν φαίνεται' }
  if (-not [IpWin2]::Front($win)) { throw 'Δεν ήρθε μπροστά η φόρμα.' }
  $before = Mine $procId
  if (-not [IpWin2]::ClickPid([uint32]$procId, [int]($r.Left + $r.Height / 2), [int]($r.Top + $r.Height / 2))) { return 'κάτι είναι πάνω από το μολυβάκι' }
  $new = @(); for ($i = 0; $i -lt 10 -and -not $new.Count; $i++) { Start-Sleep -Milliseconds 400; $new = Fresh $procId $before }
  if (-not $new.Count) { return 'δεν άνοιξε το παράθυρο του κωδικού' }
  $d = $new[0]; $k = [IpWin2]::Kids($d)
  if ($new.Count -ne 1 -or -not @($k | Where-Object { $_.Text.Trim() -eq 'Διόρθωση κωδικού τιμολογίου' }).Count) { foreach ($n in $new) { Describe $n }; throw 'Άνοιξε άλλο παράθυρο από το μολυβάκι. Δεν απάντησα.' }
  $why = ''; $code = Field $k 'Κωδικός τιμολογίου:'; $name = (Field $k 'Περιγραφή:').Text
  if (-not @($k | Where-Object { Has-Name $_.Text $Supplier }).Count) { $why = 'άλλος προμηθευτής στο παράθυρο' }
  elseif ((Plain $name) -ne $key) { $why = "άλλο είδος στο παράθυρο: $name" }
  elseif ($code.Text.Trim() -ne $has) { $why = "το παράθυρο γράφει κωδικό «$($code.Text.Trim())» και η γραμμή «$has»" }
  elseif ($has -and $has -notmatch '^[\p{L}\p{Nd}\-./, ]+$') { $why = "ο παλιός κωδικός «$has» έχει ειδικούς χαρακτήρες" }
  $press = 'Επιστροφή'
  if (-not $why) {
    if (-not [IpWin2]::Front($d)) { throw 'Δεν ήρθε μπροστά το παράθυρο του κωδικού.' }
    # Αν δεν χωράει ή δεν γράφτηκε σωστά, βγαίνει με «Επιστροφή» και ο παλιός κωδικός μένει όπως ήταν
    try { Type-In $d $code $full '{TAB}' } catch { $why = "δεν γράφτηκε σωστά: $($_.Exception.Message)" }
    $k = [IpWin2]::Kids($d)
    if (-not $why -and ((Field $k 'Κωδικός τιμολογίου:').Text -ne $full -or (Field $k 'Περιγραφή:').Text -ne $name)) { $why = 'τα πεδία δεν ήταν όπως έπρεπε' }
    if (-not $why) { $press = 'Καταχώρηση' }
  }
  $b = @($k | Where-Object { $_.Cls -like '*.BUTTON.*' -and $_.On -and $_.Text.Trim() -eq $press })
  if ($b.Count -ne 1) { throw "Δεν βρήκα το «$press» στο παράθυρο του κωδικού." }
  $before = Mine $procId
  Safe-Press $b[0]
  for ($i = 0; $i -lt 15; $i++) {
    Start-Sleep -Milliseconds 400
    $new = Fresh $procId $before
    if ($new.Count) { foreach ($n in $new) { Describe $n }; throw 'Το Kiosk Manager ρώτησε κάτι για τον κωδικό. Δεν απάντησα.' }
    if (-not [IpWin2]::IsWindowVisible($d)) { break }
  }
  if ([IpWin2]::IsWindowVisible($d)) { throw 'Το παράθυρο του κωδικού δεν έκλεισε.' }
  if ($why) { return $why }
  for ($i = 0; $i -lt 6; $i++) {
    Start-Sleep -Milliseconds 400
    $now = @((Lines-Of $win) | Where-Object { (Plain "$($_['Περιγραφή'])") -eq $key })
    if ($now.Count -eq 1 -and "$($now[0]['ΚΩΔ'])".Trim() -eq $full -and (Line-Good $now[0] $line)) { return '' }
  }
  return 'τον έγραψα, αλλά δεν τον βλέπω στη γραμμή'
}

# Τι πρέπει να γράφει η γραμμή: διορθώνει όσους είχαν γραφτεί με κενό και προσθέτει τον νέο με κόμμα
function Want-Code([string]$has, [string]$new, [string]$card) {
  $w = $has
  foreach ($x in @($Batch.Fix)) { if ($x -and $x.Bad -eq $has -and (Plain $x.Name) -eq (Plain $card)) { $w = $x.Good } }
  if ($new) {
    $keys = @($w -split '[,\s]+' | Where-Object { $_ } | ForEach-Object { Code-Key $_ })
    if ($keys -notcontains (Code-Key $new)) { $w = "$w,$new".Trim(',') }
  }
  return $w
}
function Sync-Code($win, [int]$procId, $line, $row) {
  $has = "$($row['ΚΩΔ'])".Trim(); $card = "$($row['Περιγραφή'])".Trim()
  $want = Want-Code $has $(if ($line.Twin) { '' } else { "$($line.Code)" }) $card  # Ο κωδικός μένει στη δίδυμη κάρτα: όχι ο ίδιος σε δύο
  if ($want -eq $has) { return }
  $no = Write-Code $win $procId $line $has $want
  if ($no) { $script:warn += "$Supplier | $card | $want | $no"; return }
  $item = "$Supplier | $card | $want"; if ($has) { $item += " | πριν: $has" }
  $script:wrote += $item; Log "   ΚΩΔΙΚΟΣ: έγραψα $want" 'Green'
}

# Ακρίβυνε; Γράφεται στην αναφορά και στη λίστα για αλλαγή λιανικής
function Note-Rise($row, $line, $oldCost) {
  $net1 = Num $row['Σύνολο']; $vat1 = [decimal]0; if ($net1) { $vat1 = (Num $row['Σύνολο με ΦΠΑ']) / $net1 - 1 }; if ($null -ne $oldCost) { $oldCost = [decimal]$oldCost }
  $rise = Price-Rise "$($row['Περιγραφή'])".Trim() $oldCost ([decimal]$line.Total / [decimal]$line.Qty) $(if ($line.NoSale) { $null } else { Num $row['Λιανική'] }) $vat1
  if (-not $rise) { return }
  $rn = "$($row['Περιγραφή'])".Trim(); Log "   ΑΚΡΙΒΥΝΕ: $rise" 'Yellow'; $script:rises[$rn] = "$rise [$Supplier $InvoiceNo, $InvoiceDate]"
  $rs = Num $row['Λιανική']
  if (-not $line.NoSale -and -not $line.Retail -and $rs -gt [decimal]0.02) { $script:dearer[$rn] = @{ Name = $rn; Barcode = "$(@($line.Barcodes)[0])"; Old = [double]$oldCost; New = [double]([decimal]$line.Total / [decimal]$line.Qty); Sale = [double]$rs; Vat = [double][Math]::Round($vat1, 4); From = "$Supplier $InvoiceNo ($InvoiceDate)" } }
}
# Ποτήρι, καπάκι ή καλαμάκι που μπήκε ένα ένα: η γραμμή του τιμολογίου που του ανήκει, με ίδιο ποσό και ίδιο κωδικό ή όνομα. $null σε ό,τι άλλο.
function Cup-Line($row, $lines) {
  $q = Num $row['Ποσότητα']; $t = Num $row['Σύνολο']; if (-not $q -or -not $t -or ($t / $q) -gt [decimal]0.5) { return $null }
  $keys = @("$($row['ΚΩΔ'])" -split '[,\s]+' | Where-Object { $_ } | ForEach-Object { Code-Key $_ })
  $hit = @($lines | Where-Object { $_.Retail -and [Math]::Abs([decimal]$_.Total - $t) -le [decimal]0.01 -and (($_.Code -and $keys -contains (Code-Key "$($_.Code)")) -or (Plain "$($row['Περιγραφή'])") -eq (Plain "$($_.Name)")) })
  if ($hit.Count -eq 1) { return $hit[0] }; return $null
}
# Η γραμμή πήγε σε κάρτα που καταναλώνει το κατάστημα, σε τιμή που μοιάζει με της κάρτας: η λιανική της δεν μετράει
function Used-Row($row, $lines) {
  $q = Num $row['Ποσότητα']; $t = Num $row['Σύνολο']; if (-not $q -or -not $t) { return $false }; $n = Plain "$($row['Περιγραφή'])"
  foreach ($l in $lines) { if ([Math]::Abs([decimal]$l.Total - $t) -gt [decimal]0.01) { continue }
    foreach ($o in @($l.OldCosts)) { if ($o -and $o.Used -and (Plain "$($o.Name)") -eq $n) { $k = $t / $q / [decimal]$o.Cost; if ($k -ge [decimal]0.6 -and $k -le [decimal]1.67) { return $true } } } }
  return $false
}
# Η κάρτα έχει ακόμα λιανική πακέτου: τη βάζει στη λίστα με έτοιμη τη λιανική του ενός. Την αλλαγή την πατάει ο χρήστης.
function Note-Cup($row, $line) {
  $rs = Num $row['Λιανική']; $new = [decimal]$line.Retail; if (-not $rs -or $rs -le [decimal]0.02 -or (Same $rs $new)) { return }
  $rn = "$($row['Περιγραφή'])".Trim(); $c = [double]((Num $row['Σύνολο']) / (Num $row['Ποσότητα'])); $vat1 = [decimal]0; if (Num $row['Σύνολο με ΦΠΑ']) { $vat1 = (Num $row['Σύνολο με ΦΠΑ']) / (Num $row['Σύνολο']) - 1 }
  Log "   ΛΙΑΝΙΚΗ ΤΕΜΑΧΙΟΥ: $($rn): $(Dec $rs) -> $(Dec $new) €" 'Yellow'
  $script:dearer[$rn] = @{ Name = $rn; Barcode = ''; Old = $c; New = $c; Sale = [double]$rs; Want = [double]$new; Vat = [double][Math]::Round($vat1, 4); From = "$Supplier $InvoiceNo ($InvoiceDate)" }
}
function Add-Line($win, [int]$procId, $line) {
  # Οι γραμμές είναι ήδη διαβασμένες μετά το προηγούμενο είδος. Σε μεγάλο τιμολόγιο το διάβασμα της λίστας είναι το πιο αργό.
  if ($null -eq $script:shown) { $script:shown = Lines-Of $win }; $count = @($script:shown).Count
  if (-not (Load-Card $win $procId $line)) { return $false }
  $sale = $null; $c0 = Card ([IpWin2]::Kids($win)); if ($c0) { $sale = Card-Sale $c0.Text }
  $oldCost = $null; if ($c0) { $oldCost = Old-Cost ([IpWin2]::Kids($win)) $c0.Text }
  $before = Mine $procId
  if (-not [IpWin2]::Front($win)) { throw 'Δεν ήρθε μπροστά η φόρμα.' }
  foreach ($z in 'Έκπτωση1 (%):', 'Έκπτωση2 (%):', 'Έκπτωση3 (%):', 'σύνολο ΕΦΚ:') {
    $f = Field ([IpWin2]::Kids($win)) $z
    if (Num $f.Text) { Log "   $z ήταν $($f.Text), το κάνω 0"; Type-In $win $f '0' '{TAB}'; $null = Answer-Price $procId $before $line $sale }
  }
  Type-In $win (Field ([IpWin2]::Kids($win)) 'Ποσότητα:') (Dec ([decimal]$line.Qty)) '{TAB}'; $null = Answer-Price $procId $before $line $sale
  $price = [Math]::Round([decimal]$line.Total / [decimal]$line.Qty, 6)
  Type-In $win (Field ([IpWin2]::Kids($win)) 'Τιμή μονάδος:') (Dec $price) '{TAB}'
  # Περιμένει να ξαναϋπολογιστεί το σύνολο, ή να βγει η ερώτηση για την τιμή
  for ($i = 0; $i -lt 10; $i++) {
    $null = Answer-Price $procId $before $line $sale
    $kids = [IpWin2]::Kids($win)
    $q = Num (Field $kids 'Ποσότητα:').Text; $t = Num (Field $kids 'Σύνολο:').Text
    if ($null -ne $t -and [Math]::Abs($t - [decimal]$line.Total) -le [decimal]0.01) { break }
    Start-Sleep -Milliseconds 400
  }
  if ($q -ne [decimal]$line.Qty -or $null -eq $t -or [Math]::Abs($t - [decimal]$line.Total) -gt [decimal]0.01) { throw "$($line.Name): ποσότητα $q και σύνολο $t, ενώ περίμενα $($line.Qty) και $($line.Total). Δεν πρόσθεσα τη γραμμή." }
  foreach ($z in 'Έκπτωση1 (%):', 'Έκπτωση2 (%):', 'Έκπτωση3 (%):', 'σύνολο ΕΦΚ:') { $v = Num (Field $kids $z).Text; if ($v) { throw "$($line.Name): το πεδίο $z έμεινε $v. Δεν πρόσθεσα τη γραμμή." } }
  if ((Field $kids '(Νέα) Λιανική:').Text.Trim()) { throw "$($line.Name): η νέα λιανική δεν είναι κενή. Δεν πρόσθεσα τη γραμμή." }

  $lab = @($kids | Where-Object { $_.Text.Trim() -eq '(Νέα) Λιανική:' })[0]
  $icons = @($kids | Where-Object { $_.Cls -like '*.BUTTON.*' -and -not $_.Text.Trim() -and $_.B -le ($lab.B + 25) })
  $right = ($icons | Measure-Object R -Maximum).Maximum
  $col = @($icons | Where-Object { $_.R -ge ($right - 6) } | Sort-Object T)
  $add = $col[-1]
  if ($col.Count -ne 5 -or [Math]::Abs((($add.T + $add.B) - ($lab.T + $lab.B)) / 2) -gt 20) { throw "Δεν είμαι σίγουρος για το κουμπί αποθήκευσης γραμμής (βρήκα $($col.Count) εικονίδια)." }
  # Η ερώτηση για την τιμή μπορεί να βγει καθυστερημένα. Κρατά τα παράθυρα που ήξερε ΠΡΙΝ από την τιμή, ώστε να μην της ξεφύγει.
  Start-Sleep -Milliseconds 600
  $null = Answer-Price $procId $before $line $sale
  Safe-Press $add
  $quiet = 0; $again = $false
  for ($i = 0; $i -lt 26; $i++) {
    Start-Sleep -Milliseconds 600
    $new = Fresh $procId $before
    if ($new.Count) { $null = Answer-Price $procId $before $line $sale; $quiet = 0; continue }
    $rows = Lines-Of $win
    # Το πάτημα χάθηκε: καμία νέα γραμμή, καμία ερώτηση, και τα πεδία είναι ακόμα γεμάτα με το ίδιο είδος. Ξαναπατά μία φορά.
    $quiet++
    if (-not $again -and $quiet -ge 10 -and $rows.Count -eq $count) {
      $kids = [IpWin2]::Kids($win); $c1 = Card $kids
      if ($c0 -and $c1 -and $c1.Text -eq $c0.Text -and (Num (Field $kids 'Ποσότητα:').Text) -eq [decimal]$line.Qty -and [Math]::Abs((Num (Field $kids 'Σύνολο:').Text) - [decimal]$line.Total) -le [decimal]0.01) {
        $again = $true; Log '   Το πάτημα δεν έπιασε, ξαναπατάω'
        if (-not [IpWin2]::Front($win)) { throw 'Δεν ήρθε μπροστά η φόρμα.' }
        Safe-Press $add; continue
      }
    }
    if ($rows.Count -eq $count + 1) {
      $hit = Line-Hit $rows $line
      if ($hit.Count -ne 1 -or -not (Line-Good $hit[0] $line)) { throw "$($line.Name): η γραμμή που μπήκε δεν έχει το σωστό όνομα ή τα σωστά ποσά. Περίμενα $($line.Qty) τεμ. και $($line.Total) €. Βρήκα $($hit.Count) γραμμές$(if ($hit.Count) { ": $($hit[0]['Ποσότητα']) τεμ. και $($hit[0]['Σύνολο']) €" })." }
      Log "ΜΠΗΚΕ: $($hit[0]['ΚΩΔ']) $($hit[0]['Περιγραφή']) | $($line.Qty) τεμ. | $(Dec (Num $hit[0]['Σύνολο'])) €" 'Green'
      Note-Rise $hit[0] $line $oldCost
      Sync-Code $win $procId $line $hit[0]
      $script:shown = $rows
      return $true
    }
  }
  throw "$($line.Name): δεν επιβεβαιώθηκε ότι μπήκε η γραμμή."
}

# Είδη που στην κάρτα έχουν άλλον συντελεστή ΦΠΑ από το τιμολόγιο. Επιστρέφει τη συνολική διαφορά ΦΠΑ που εξηγούν.
function Vat-Gap($rows) {
  $gap = [decimal]0
  foreach ($line in $Lines) {
    if ($null -eq $line.VatRate) { continue }
    $h = Line-Hit $rows $line; if ($h.Count -ne 1) { continue }
    $km = Num $h[0]['% ΦΠΑ']; $inv = [decimal]$line.VatRate
    if ($null -eq $km -or [Math]::Abs($km - $inv) -lt [decimal]0.5) { continue }
    $gap += [decimal]$line.Total * ($km - $inv) / 100
    $t = "$("$($h[0]['Περιγραφή'])".Trim()): κάρτα $(Dec $km)%, τιμολόγιο $(Dec $inv)% [$Supplier $InvoiceNo, $InvoiceDate]"
    if ($script:vats -notcontains $t) { $script:vats += $t; Log "   ΑΛΛΟΣ ΦΠΑ: $t" 'Yellow' }
  }
  return [Math]::Round($gap, 2)
}

function Do-Invoice($win, [int]$procId) {
  $dlg = Get-Dialog $procId
  if ($dlg.Count -eq 0) {
    if (-not [IpWin2]::Front($win)) { throw 'Δεν ήρθε μπροστά η φόρμα.' }
    $btn = @([IpWin2]::Kids($win) | Where-Object { $_.Cls -like '*.BUTTON.*' -and $_.On -and $_.Text.Trim() -eq 'Τιμολόγηση' })
    if ($btn.Count -ne 1) { throw 'Δεν βρήκα το κουμπί «Τιμολόγηση».' }
    $before = Mine $procId
    Safe-Press $btn[0]
    for ($i = 0; $i -lt 24 -and $dlg.Count -eq 0; $i++) { Start-Sleep -Milliseconds 500; $dlg = Get-Dialog $procId }
    if ($dlg.Count -ne 1) { foreach ($n in (Fresh $procId $before)) { Describe $n }; throw 'Δεν άνοιξε το παράθυρο τιμολόγησης που ξέρω.' }
  }
  $d = $dlg[0]; Start-Sleep -Seconds 1; $null = [IpWin2]::Front($d)
  try { Check-Dialog $d $null $null }
  catch {
    if ($_.Exception.Message -notlike 'ΦΠΑ:*') { throw }
    # Ανεξήγητος ΦΠΑ: βγαίνει με «Επιστροφή» και το τιμολόγιο μένει στην άκρη
    $why = $_.Exception.Message
    $b = @([IpWin2]::Kids($d) | Where-Object { $_.Cls -like '*.BUTTON.*' -and $_.On -and $_.Text.Trim() -eq 'Επιστροφή' })
    if ($b.Count -ne 1) { throw $why }
    Safe-Press $b[0]; Start-Sleep -Seconds 2
    if ([IpWin2]::IsWindowVisible($d)) { throw $why }
    throw "ΑΚΡΗ: $why"
  }
  Check-Payment $d
  $val = Field ([IpWin2]::Kids($d)) 'Σύνολο αξίας:'
  if (-not (Same (Num $val.Text) $Net)) { Log "Διορθώνω τη στρογγυλοποίηση: $($val.Text) σε $(Dec $Net)"; Type-In $d $val (Dec $Net) '{TAB}' }
  $vf = Field ([IpWin2]::Kids($d)) 'Σύνολο ΦΠΑ:'
  if (-not (Same (Num $vf.Text) $Vat)) { Log "Βάζω τον ΦΠΑ του τιμολογίου: $($vf.Text) σε $(Dec $Vat)"; Type-In $d $vf (Dec $Vat) '{TAB}' }
  Check-Dialog $d $Net $Gross
  Check-Payment $d
  Log "Έτοιμο για καταχώρηση: $Net + $Vat = $Gross €, πληρωμή ΟΧΙ" 'Green'
  $save = @([IpWin2]::Kids($d) | Where-Object { $_.Cls -like '*.BUTTON.*' -and $_.On -and $_.Text.Trim() -eq 'Καταχώρηση' })
  if ($save.Count -ne 1) { throw 'Δεν βρήκα το κουμπί «Καταχώρηση».' }
  $before = Mine $procId
  Safe-Press $save[0]
  $q = @()
  for ($i = 0; $i -lt 20 -and -not $q.Count; $i++) { Start-Sleep -Milliseconds 700; $q = Fresh $procId $before; if (-not [IpWin2]::IsWindowVisible($d)) { break } }
  if ($q.Count) {
    if ($q.Count -ne 1 -or -not (Known-Question ([IpWin2]::Kids($q[0])))) { foreach ($n in $q) { Describe $n }; throw 'Το Kiosk Manager ρωτάει κάτι που δεν ξέρω. Δεν απάντησα.' }
    $pay = Payment-State ([IpWin2]::Kids($d))
    if ($pay -eq 'ΝΑΙ') { throw 'Η πληρωμή διαβάζεται «ΝΑΙ». Δεν απάντησα.' }
    $null = [IpWin2]::Front($q[0])
    $yes = @([IpWin2]::Kids($q[0]) | Where-Object { $_.Cls -eq 'Button' -and ($_.Text -replace '&', '').Trim() -eq 'Ναι' })
    if ($yes.Count -ne 1) { throw 'Δεν βρήκα το κουμπί «Ναι».' }
    $before = Mine $procId
    Safe-Press $yes[0]
    for ($i = 0; $i -lt 40; $i++) {
      Start-Sleep -Milliseconds 700
      $new = Fresh $procId $before
      if ($new.Count) { foreach ($n in $new) { Describe $n }; throw 'Μετά το «Ναι» άνοιξε κι άλλο παράθυρο. Δεν απάντησα. ΜΗΝ το ξανατρέξεις.' }
      if (-not [IpWin2]::IsWindowVisible($d)) { break }
    }
  }
  if ([IpWin2]::IsWindowVisible($d)) { throw 'Το παράθυρο τιμολόγησης δεν έκλεισε. ΜΗΝ το ξανατρέξεις.' }
  Log 'ΚΑΤΑΧΩΡΗΘΗΚΕ.' 'Green'
}

function Verify($main, [int]$procId, $done) {
  Start-Sleep -Seconds 2
  $w = Open-Tool $main $procId { $AE::FromHandle($main).FindAll($TS::Descendants, (Cond ($AE::NameProperty) 'Προμηθευτές')) | Where-Object { $_.Current.AutomationId -like '*UltraToolbar1*' } } "$StoreName*| *Προμηθευτές" 'Προμηθευτές'
  $script:opened += $w
  $tab = @($AE::FromHandle($w).FindAll($TS::Descendants, $IsTab) | Where-Object { $_.Current.Name -eq 'Τιμολόγια' })
  Click-Element $w $tab[0]; Start-Sleep -Seconds 2
  $list = @((Search $w (Get-Date).Date.AddMonths(-4) (Get-Date).Date 'Παραστατικό') | ForEach-Object { $_.Cells })
  Log 'ΤΕΛΙΚΟΣ ΕΛΕΓΧΟΣ ΣΤΑ ΤΙΜΟΛΟΓΙΑ:'
  foreach ($x in $done) {
    $hit = @($list | Where-Object { (Bare "$($_['Παραστατικό'])") -eq (Bare $x.Number) -and "$($_['Κωδικός'])".Trim() -eq $x.Code })
    foreach ($h in $hit) { Log "   $($h['Επωνυμία']) $($h['Παραστατικό']) $($h['Ημερομηνία']) | $($h['Σύνολο αξίας']) + $($h['Σύνολο ΦΠΑ'])" 'Green' }
    if ($hit.Count -ne 1) { Log "   $($x.Number): περίμενα να το δω μία φορά και το βλέπω $($hit.Count)." 'Yellow' }
  }
  [IpWin2]::Shut($w); $script:opened = @()
}

# Ταιριάζει τις γραμμές ανοιχτού προχείρου με το τιμολόγιο: πρώτα ίδιο όνομα, μετά παρόμοιο από όσες έμειναν
# (COCA COLA, ZERO και LIGHT 330ML έχουν ίδια τεμάχια και ίδια αξία, γι' αυτό προηγείται το ίδιο όνομα)
function Form-Supplier($texts) {
  foreach ($t in $texts) { if ($t -like '*αριθμό τιμολογίου*' -and $t -match '(?s)\[(.+)\]\s*$') { return ($Matches[1] -replace '\s+', ' ').Trim() } }
  foreach ($t in $texts) { if ($t -match '(?s)^\s*\[(.+)\]\s*$') { return ($Matches[1] -replace '\s+', ' ').Trim() } }
  return ''
}
function Match-Draft($rows, $list) {
  # Γραμμές που τις ξέρει μόνο το Kiosk Manager (Kiosk): δεκτή η κάρτα και τα τεμάχια που έβαλε, με τον ίδιο κωδικό και την ίδια αξία
  $free = New-Object Collections.ArrayList; foreach ($x in @($list | Where-Object { $_.Kiosk })) { $null = $free.Add($x) }; $list = @($list | Where-Object { -not $_.Kiosk })
  $used = @(); $rest = @()
  foreach ($r in $rows) {
    $m = @($list | Where-Object { $used -notcontains $_.Name -and (Plain "$($r['Περιγραφή'])") -eq (Plain $_.Name) })
    if ($m.Count -eq 1) {
      if (-not (Line-Good $r $m[0])) { return "$($r['ΚΩΔ']) $($r['Περιγραφή'])" }
      $m[0] | Add-Member -NotePropertyName Card -NotePropertyValue "$($r['Περιγραφή'])".Trim() -Force; $used += $m[0].Name
    } else { $rest += $r }
  }
  foreach ($r in $rest) {
    $m = @($list | Where-Object { $used -notcontains $_.Name -and (Name-Fits "$($r['Περιγραφή'])" $_.Name) -and (Line-Good $r $_) })
    # Άλλο όνομα, αλλά ο ίδιος κωδικός προμηθευτή και τα ίδια ποσά: η κάρτα που έχει δέσει το ίδιο το Kiosk Manager
    if (-not $m.Count) { $k = Code-Key "$($r['ΚΩΔ'])"; $m = @($list | Where-Object { $used -notcontains $_.Name -and $k -and $_.Code -and (Code-Key ([string]$_.Code)) -eq $k -and (Line-Good $r $_) }); if ($m.Count -eq 1) { Log "   Ο κωδικός $($r['ΚΩΔ']) είναι δεμένος στο «$("$($r['Περιγραφή'])".Trim())» (περίμενα «$($m[0].Name)»), κρατάω του Kiosk Manager" 'Yellow' } }
    if (-not $m.Count) {
      $k = Code-Key "$($r['ΚΩΔ'])"; $t = Num $r['Σύνολο']; $q = Num $r['Ποσότητα']
      $o = @($free | Where-Object { $k -and (Code-Key ([string]$_.Code)) -eq $k -and [Math]::Abs($t - [decimal]$_.Total) -le [decimal]0.06 })
      if (-not $o.Count) { $o = @($free | Where-Object { [Math]::Abs($t - [decimal]$_.Total) -le [decimal]0.01 }); if ($o.Count -gt 1) { $o = @() } }
      if ($o.Count -and $q -gt 0) {
        $free.Remove($o[0]); $name = "$($r['Περιγραφή'])".Trim(); $o[0].Qty = $q; $o[0] | Add-Member -NotePropertyName Card -NotePropertyValue $name -Force
        $c = @($o[0].OldCosts | Where-Object { $_ -and (Plain $_.Name) -eq (Plain $name) }); if ($c.Count) { $o[0] | Add-Member -NotePropertyName OldCost -NotePropertyValue $c[0].Cost -Force }
        continue
      }
    }
    if ($m.Count -ne 1) { return "$($r['ΚΩΔ']) $($r['Περιγραφή'])" }
    $m[0] | Add-Member -NotePropertyName Card -NotePropertyValue "$($r['Περιγραφή'])".Trim() -Force; $used += $m[0].Name
  }
  return ''
}

# Όπως πέρασε το ίδιο είδος την προηγούμενη φορά (5 κιλά = 117 τεμάχια). '' όταν δεν το ξέρει ή όταν ούτε έτσι βγαίνει κέρδος.
function Before-Qty($r, $list) {
  $n = Plain "$($r['Περιγραφή'])"; $q = Num $r['Ποσότητα']; $t = Num $r['Σύνολο']; $g = Num $r['Σύνολο με ΦΠΑ']; $sale = Num $r['Λιανική']
  $b = @($list | Where-Object { $_.Before -and (Plain ([string]$_.Before.Name)) -eq $n -and [Math]::Abs($t - [decimal]$_.Total) -le [decimal]0.06 }); if ($b.Count -ne 1) { return 0 }
  $k = [decimal]$b[0].Before.Qty; if ($k -le 0 -or $k -eq $q -or $sale -le [decimal]0.02 -or -not $q -or ($g / $q) -le $sale -or ($g / $k) -gt $sale) { return 0 }
  return $k
}
# Το μολυβάκι «Διόρθωση εγγραφής» μιας γραμμής: α/α, μολυβάκι, καλάθι, ΚΩΔ (βίντεο ιδιοκτήτη 30/12/2026). Σε κάθε άλλη διάταξη δεν πατά τίποτα, γιατί δίπλα είναι το καλάθι.
function Pick-Edit($cells) {
  $k = @($cells | Where-Object { $_.Name -eq 'ΚΩΔ' }); if ($k.Count -ne 1) { return $null }
  $x = @($cells | Where-Object { $_.R -le ($k[0].L + 3) -and ($_.R - $_.L) -ge 12 -and ($_.B - $_.T) -ge 8 } | Sort-Object { $_.L })
  if ($x.Count -ne 3 -or $x[0].Name -notmatch '^\s*[αa]\s*/\s*[αa]\s*$') { return $null }
  $w = @($x | ForEach-Object { $_.R - $_.L }); if ($w[1] -ge $w[0] -or $w[2] -ge $w[0] -or [Math]::Abs($w[1] - $w[2]) -gt 24) { return $null }
  return $x[1]
}
# Αλλάζει τεμάχια και τιμή μονάδας μιας γραμμής του πρόχειρου, με την ίδια αξία. '' αν έγινε, αλλιώς ο λόγος και η γραμμή μένει όπως ήταν.
function Edit-Line($win, [int]$procId, $line, [decimal]$qty) {
  $key = Plain ([string]$line.Card); $row = @((Grid $win 'Ποσότητα') | Where-Object { (Plain "$($_.Cells['Περιγραφή'])") -eq $key }); if ($row.Count -ne 1) { return 'δεν βρήκα μία γραμμή' }
  $p = $null; if ($row[0].El.TryGetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern, [ref]$p)) { try { $p.ScrollIntoView() } catch { }; Start-Sleep -Milliseconds 300 }
  $cells = @($row[0].El.FindAll($TS::Children, [Windows.Automation.Condition]::TrueCondition) | ForEach-Object { $r = $_.Current.BoundingRectangle; if (-not $r.IsEmpty) { @{ Name = $_.Current.Name; L = $r.Left; T = $r.Top; R = $r.Right; B = $r.Bottom } } })
  $pen = Pick-Edit $cells
  if (-not $pen) { Log '   Δεν είμαι σίγουρος για το μολυβάκι της γραμμής. Τα κελιά:' 'Yellow'; foreach ($c in ($cells | Sort-Object { $_.L })) { Log "      '$($c.Name)' $([int]$c.L)-$([int]$c.R)" }; return 'δεν είμαι σίγουρος για το μολυβάκι' }
  if (-not [IpWin2]::Front($win)) { throw 'Δεν ήρθε μπροστά η φόρμα.' }
  $before = Mine $procId
  if (-not [IpWin2]::ClickPid([uint32]$procId, [int](($pen.L + $pen.R) / 2), [int](($pen.T + $pen.B) / 2))) { return 'κάτι είναι πάνω από το μολυβάκι' }
  $new = @(); for ($i = 0; $i -lt 10 -and -not $new.Count; $i++) { Start-Sleep -Milliseconds 400; $new = Fresh $procId $before }
  if (-not $new.Count) { return 'δεν άνοιξε η διόρθωση της γραμμής' }
  $d = $new[0]; $k = [IpWin2]::Kids($d)
  if ($new.Count -ne 1 -or -not @($k | Where-Object { $_.Text.Trim() -eq 'Διόρθωση εγγραφής παραγγελίας' }).Count) { foreach ($n in $new) { Describe $n }; throw 'Άνοιξε άλλο παράθυρο αντί για τη διόρθωση της γραμμής. Δεν απάντησα.' }
  # Η ερώτηση «τιμή αγοράς πάνω από λιανική» μπορεί να βγει ενδιάμεσα, όσο υπάρχει μόνο η μία αλλαγή. Το τελικό κόστος ελέγχεται παρακάτω, πριν από την τιμολόγηση.
  $known = Mine $procId; $ask = { $n = Fresh $procId $known; if ($n.Count) { if ($n.Count -ne 1 -or -not (Price-Question ([IpWin2]::Kids($n[0])))) { foreach ($x in $n) { Describe $x }; throw 'ΑΓΝΩΣΤΟ: Το Kiosk Manager άνοιξε παράθυρο που δεν ξέρω. Δεν απάντησα.' }; Yes-Price $n[0] } }
  $why = ''; $press = 'Επιστροφή'; $total = [decimal]$line.Total; $price = [Math]::Round($total / $qty, 6)
  if (-not @($k | Where-Object { Has-Name $_.Text ([string]$line.Card) }).Count) { $why = 'άλλο είδος στο παράθυρο' }
  if (-not $why) {
    try {
      $sale = (Field $k '(Νέα) Λιανική:').Text; foreach ($z in 'Έκπτωση1 (%):', 'Έκπτωση2 (%):', 'Έκπτωση3 (%):', 'σύνολο ΕΦΚ:') { if (Num (Field $k $z).Text) { throw "έχει $z" } }
      if (-not [IpWin2]::Front($d)) { throw 'δεν ήρθε μπροστά το παράθυρο' }
      Type-In $d (Field $k 'Τιμή μονάδος:') (Dec $price) '{TAB}'; & $ask
      Type-In $d (Field ([IpWin2]::Kids($d)) 'Ποσότητα:') (Dec $qty) '{TAB}'; & $ask
      for ($i = 0; $i -lt 10; $i++) { $k = [IpWin2]::Kids($d); $q = Num (Field $k 'Ποσότητα:').Text; $t = Num (Field $k 'Σύνολο:').Text; if ($q -eq $qty -and [Math]::Abs($t - $total) -le [decimal]0.01) { break }; Start-Sleep -Milliseconds 400; & $ask }
      if ($q -ne $qty -or [Math]::Abs($t - $total) -gt [decimal]0.01) { throw "διάβασα ποσότητα $q και σύνολο $t" }
      if ((Num (Field $k '(Νέα) Λιανική:').Text) -ne (Num $sale)) { throw 'άλλαξε η λιανική' }
      $press = 'Καταχώρηση'
    } catch { if ($_.Exception.Message -like 'ΑΓΝΩΣΤΟ:*') { throw }; $why = $_.Exception.Message }
  }
  $b = @([IpWin2]::Kids($d) | Where-Object { $_.Cls -like '*.BUTTON.*' -and $_.On -and $_.Text.Trim() -eq $press }); if ($b.Count -ne 1) { throw "Δεν βρήκα το «$press» στη διόρθωση της γραμμής." }
  Safe-Press $b[0]
  for ($i = 0; $i -lt 15; $i++) { Start-Sleep -Milliseconds 400; & $ask; if (-not [IpWin2]::IsWindowVisible($d)) { break } }
  if ([IpWin2]::IsWindowVisible($d)) { throw 'Το παράθυρο διόρθωσης της γραμμής δεν έκλεισε.' }
  if ($why) { return $why }
  for ($i = 0; $i -lt 8; $i++) {
    Start-Sleep -Milliseconds 400; $now = @((Lines-Of $win) | Where-Object { (Plain "$($_['Περιγραφή'])") -eq $key })
    if ($now.Count -eq 1 -and (Num $now[0]['Ποσότητα']) -eq $qty -and [Math]::Abs((Num $now[0]['Σύνολο']) - $total) -le [decimal]0.01) { return '' }
  }
  throw "ΑΚΡΗ: $($line.Card): άλλαξα τα τεμάχια, αλλά η γραμμή δεν δείχνει $qty τεμάχια και $total €. Έλεγξέ την."
}
# Τεμάχια που όρισε ο χρήστης για τον κωδικό (πακέτο ποτήρια = 100), ή όσα πέρασαν την προηγούμενη φορά όταν το κέρδος βγαίνει αρνητικό
function Fix-Pieces($win, [int]$procId, $list) {
  foreach ($line in @($list | Where-Object { $_.Kiosk -and $_.Card })) {
    $r = Line-Hit (Lines-Of $win) $line; if ($r.Count -ne 1) { continue }; $q = Num $r[0]['Ποσότητα']
    $to = $(if ($line.Want) { [decimal]$line.Want } else { [decimal](Before-Qty $r[0] $list) }); if ($to -le 0 -or $to -eq $q) { continue }
    $why = Edit-Line $win $procId $line $to
    if ($why) { Log "   Δεν άλλαξα τα τεμάχια στο $($line.Card): $why" 'Yellow'; if ($line.Want) { throw "ΑΚΡΗ: $($line.Card): γράψε ποσότητα $to, τιμή μονάδας $(Dec ([Math]::Round([decimal]$line.Total / $to, 6))), σύνολο $($line.Total) ($why)" }; continue }
    $line.Qty = $to; Log "ΔΙΟΡΘΩΣΑ ΤΕΜΑΧΙΑ: $($line.Card): $(Dec $q) σε $(Dec $to), $(Dec ([Math]::Round([decimal]$line.Total / $to, 6))) € το ένα" 'Green'
  }
}
function Before-Fix($r, $list) {
  $n = Plain "$($r['Περιγραφή'])"; $q = Num $r['Ποσότητα']; $t = Num $r['Σύνολο']; $g = Num $r['Σύνολο με ΦΠΑ']; $sale = Num $r['Λιανική']
  $b = @($list | Where-Object { $_.Before -and (Plain ([string]$_.Before.Name)) -eq $n -and [Math]::Abs($t - [decimal]$_.Total) -le [decimal]0.06 }); if ($b.Count -ne 1) { return '' }
  $k = [decimal]$b[0].Before.Qty; if ($k -le 0 -or $k -eq $q -or ($g / $k) -gt $sale) { return '' }
  return "Την προηγούμενη φορά πέρασε σε τεμάχια: γράψε ποσότητα $k, τιμή μονάδας $(Dec ([Math]::Round([decimal]$b[0].Total / $k, 6))), σύνολο $($b[0].Total)"
}

function Enter-Invoice($main, [int]$procId, $sup) {
  $win = $null; $script:dear = @()
  $f = Find-Form $procId
  if ($f.Count -eq 1) { $win = $f[0]; Log 'Συνεχίζω το πρόχειρο που είναι ήδη ανοιχτό.' } elseif ($sup.Draft) { $win = Open-Draft $main $procId $sup }
  elseif ($Mark -and (Kiosk-Draft $main $procId $Mark $InvoiceDate)) {
    $n = Count-Drafts $main $procId $sup
    if ($n.All -and $n.Own -ne 1) { throw "ΑΚΡΗ: Βρήκα $($n.All) πρόχειρα με αυτόν τον αριθμό ($($n.Who)). Δεν άνοιξα κανένα. Δεν άνοιξα πρόχειρο." }
    if (-not $n.All -and @($Lines | Where-Object { $_.Kiosk }).Count) { throw 'ΑΚΡΗ: Δεν άνοιξα πρόχειρο: το Kiosk Manager δεν ξέρει πια όλους τους κωδικούς. Πάτα «Από myDATA» και διάλεξε τις κάρτες που λείπουν.' }
    if ($n.Own -eq 1) { $sup.Draft = $true; $win = Open-Draft $main $procId $sup } else { Log '   Το Kiosk Manager δεν έφτιαξε πρόχειρο, το γράφω γραμμή γραμμή' 'Yellow'; $win = New-Draft $main $procId $sup.Code }
  } elseif (@($Lines | Where-Object { $_.Kiosk }).Count) { throw 'ΑΚΡΗ: Δεν άνοιξα πρόχειρο: δεν έγινε η καταχώρηση από το myDATA. Ξαναδοκίμασε.' } else { $win = New-Draft $main $procId $sup.Code }
  $rows = Lines-Of $win
  $left = Match-Draft $rows $Lines
  if ($left) { throw "ΑΚΡΗ: Το πρόχειρο έχει γραμμή που δεν είναι του τιμολογίου: $left" }
  Fix-Pieces $win $procId $Lines
  $miss = @(); $script:shown = Lines-Of $win; $clock = [Diagnostics.Stopwatch]::StartNew(); $was = @($script:shown).Count
  foreach ($line in $Lines) {
    if ($line.Kiosk -and -not $line.Card) { $miss += $line; continue }
    $old = Line-Hit $script:shown $line
    if ($old.Count) { if ($old.Count -eq 1 -and $line.OldCost) { Note-Rise $old[0] $line $line.OldCost }; if ($old.Count -eq 1 -and -not (Get-Dialog $procId).Count) { Sync-Code $win $procId $line $old[0] }; continue }
    if (-not (Add-Line $win $procId $line)) { $miss += $line; Log "ΔΕΝ ΒΡΕΘΗΚΕ στο Kiosk Manager: $($line.Name) ($($line.InvText))" 'Yellow' }
  }
  $rows = Lines-Of $win; $sum = [decimal]0; $low = @(); $script:shown = $null; $new = @($rows).Count - $was
  if ($new -gt 0) { Log "Χρόνος: $([int]$clock.Elapsed.TotalSeconds) δευτερόλεπτα για $new είδη" }
  foreach ($r in $rows) {
    $sum += Num $r['Σύνολο']; $sale = Num $r['Λιανική']; $q = Num $r['Ποσότητα']; $g = Num $r['Σύνολο με ΦΠΑ']
    $own = @($Lines | Where-Object { $_.NoSale -and (Plain "$($r['Περιγραφή'])") -eq (Plain $(if ($_.Card) { $_.Card } else { $_.Name })) }).Count
    $cup = Cup-Line $r $Lines; if ($cup) { Note-Cup $r $cup; $own = 1 } elseif (-not $own -and (Used-Row $r $Lines)) { $own = 1 }
    if (-not $own -and $sale -gt [decimal]0.02 -and $q -and ($g / $q) -gt $sale) { $low += "$($r['Περιγραφή']): κόστος με ΦΠΑ $([Math]::Round($g / $q, 3)), λιανική $sale"; $fix = Before-Fix $r $Lines; if ($fix) { $low[-1] += ". $fix" } }
    Log "   $($r['ΚΩΔ']) $($r['Περιγραφή']) | $($r['Ποσότητα']) | $($r['Σύνολο']) | λιανική $($r['Λιανική']) | απόθεμα $($r['Αποθήκη'])"
  }
  Log "Σύνολο πρόχειρου: $($rows.Count) είδη, $sum €. Τιμολόγιο: $($Lines.Count) είδη, $Net €"
  if ($miss.Count) { throw "ΑΚΡΗ: Λείπουν $($miss.Count) είδη: $((@($miss | ForEach-Object { $_.Name })) -join ', ')" }
  if (-not $low.Count) { $low = @($script:dear | Select-Object -Unique) }
  if ($low.Count) { throw "ΑΚΡΗ: Κόστος πάνω από τη λιανική: $($low -join ' / ')" }
  if ($rows.Count -ne $Lines.Count -or [Math]::Abs($sum - $Net) -gt [decimal]0.05) { throw 'ΑΚΡΗ: Τα σύνολα δεν συμφωνούν.' }
  $script:vatGap = Vat-Gap $rows
  Do-Invoice $win $procId
  if ([IpWin2]::IsWindowVisible($win)) {
    $b = @([IpWin2]::Kids($win) | Where-Object { $_.Cls -like '*.BUTTON.*' -and $_.On -and $_.Text.Trim() -eq 'Επιστροφή' })
    if ($b.Count -eq 1) { Safe-Press $b[0]; Start-Sleep -Seconds 2 }
  }
  Close-Orders $procId
}

function Set-Aside($main, [int]$procId, [string]$why) {
  # Δεν πέρασε: ό,τι φάνηκε να ακρίβυνε δεν ισχύει ακόμα, και με λάθος τεμάχια είναι ψεύτικο
  foreach ($k in @($script:rises.Keys)) { if ("$($script:rises[$k])".EndsWith("[$Supplier $InvoiceNo, $InvoiceDate]")) { $script:rises.Remove($k) } }
  foreach ($k in @($script:dearer.Keys)) { if ([string]$script:dearer[$k].From -eq "$Supplier $InvoiceNo ($InvoiceDate)") { $script:dearer.Remove($k) } }
  $script:aside += "$Supplier $InvoiceNo ($InvoiceDate), έμεινε πρόχειρο: $($why -replace '^ΑΚΡΗ: ', '')"
  Log "ΣΤΗΝ ΑΚΡΗ: $($script:aside[-1])" 'Yellow'
  $f = Find-Form $procId
  if (-not $f.Count -and $why -match 'πρόχειρα με αυτόν|να ανοίξω το πρόχειρο|Δεν άνοιξα πρόχειρο') { return }
  if ($f.Count -ne 1) { throw 'Δεν βρήκα τη φόρμα για να την κλείσω.' }
  $b = @([IpWin2]::Kids($f[0]) | Where-Object { $_.Cls -like '*.BUTTON.*' -and $_.On -and $_.Text.Trim() -eq 'Επιστροφή' })
  if ($b.Count -ne 1) { throw 'Δεν βρήκα την «Επιστροφή».' }
  Safe-Press $b[0]; Start-Sleep -Seconds 3
  Close-Orders $procId
  $left = @([IpWin2]::Tops() | Where-Object { [IpWin2]::Pid($_) -eq $procId -and $_ -ne $main -and [IpWin2]::Text($_) -and [IpWin2]::Get($_).Cls -notlike '*tooltips*' })
  if ($left.Count) { foreach ($x in $left) { Describe $x }; throw 'Έμεινε ανοιχτό παράθυρο. Δεν απάντησα.' }
}

# Ο Τιμοκατάλογος δεν κλείνει με το Χ των Windows, μόνο με το δικό του «Κλείσιμο». Δεν έχει τίποτα να χαθεί: το InvoicePass μόνο τον διαβάζει.
function Close-Catalog([int]$procId) {
  # Πρώτα το παράθυρο της τιμής, αν έμεινε ανοιχτό: «Επιστροφή», ποτέ «Καταχώρηση»
  foreach ($d in @([IpWin2]::Tops() | Where-Object { [IpWin2]::Pid($_) -eq $procId -and [IpWin2]::Text($_).Trim() -eq 'Kiosk Manager' -and (Is-PriceWin $_) })) { Back-Out $d }
  foreach ($w in @([IpWin2]::Tops() | Where-Object { [IpWin2]::Pid($_) -eq $procId -and [IpWin2]::Text($_).Trim() -eq 'Τιμοκατάλογος' })) {
    $b = @([IpWin2]::Kids($w) | Where-Object { $_.Cls -like '*.BUTTON.*' -and $_.On -and $_.Text.Trim() -eq 'Κλείσιμο' })
    if ($b.Count -eq 1) { Safe-Press $b[0] } else { [IpWin2]::Shut($w) }
    for ($i = 0; $i -lt 10 -and [IpWin2]::IsWindowVisible($w); $i++) { Start-Sleep -Milliseconds 500 }
    if ([IpWin2]::IsWindowVisible($w)) { Log 'Ο Τιμοκατάλογος έμεινε ανοιχτός.' 'Yellow' }
  }
}

# --- Διάβασμα (-ReadOnly): αγορές ενός έτους και κάρτες ειδών. Δεν γράφει και δεν αποθηκεύει τίποτα στο Kiosk Manager ---
function Tab-Click($main, [string]$name) {
  $t = @($AE::FromHandle($main).FindAll($TS::Descendants, $IsTab) | Where-Object { $_.Current.Name -eq $name })
  if ($t.Count -ne 1) { throw "Δεν βρήκα την καρτέλα «$name» (βρήκα $($t.Count))." }
  Click-Element $main $t[0]; Start-Sleep -Seconds 2
}
function Read-History($main, [int]$procId) {
  Tab-Click $main 'Ανάλυση αγορών'
  $kids = [IpWin2]::Kids($main)
  $by = @($kids | Where-Object { $_.Text.Trim() -eq 'ανά προμηθευτή' -and $_.On })
  if ($by.Count -ne 1) { throw "Δεν βρήκα το «ανά προμηθευτή» (βρήκα $($by.Count))." }
  Safe-Press $by[0]; Start-Sleep -Milliseconds 600
  $pick = @($kids | Where-Object { $_.Cls -like '*SysDateTimePick32*' } | Sort-Object T)
  if ($pick.Count -ne 2) { throw "Περίμενα 2 ημερομηνίες και βρήκα $($pick.Count)." }
  Set-Date $main $pick[0] (Get-Date).Date.AddYears(-1)
  if ((To-Date ([IpWin2]::Text($pick[1].H))) -ne (Get-Date).Date) { Set-Date $main $pick[1] (Get-Date).Date }
  $lens = @($kids | Where-Object { $_.Cls -like '*.BUTTON.*' -and $_.On -and -not $_.Text.Trim() -and $_.L -gt $by[0].R -and (($_.T + $_.B) / 2) -ge ($pick[0].T - 15) -and (($_.T + $_.B) / 2) -le ($pick[1].B + 15) } | Sort-Object R -Descending)
  if (-not $lens.Count) { throw 'Δεν βρήκα την αναζήτηση.' }
  Safe-Press $lens[0]
  $rows = @(); $last = -1
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 1500
    $rows = @((Grid $main 'Περιγραφή') | Where-Object { $_.Cells.ContainsKey('Margin') })
    if ($rows.Count -gt 1 -and $rows.Count -eq $last) { break }; $last = $rows.Count
  }
  if ($rows.Count -lt 2) { throw "Διάβασα μόνο $($rows.Count) προμηθευτές." }
  Log "Προμηθευτές: $($rows.Count)" 'Green'
  $Raw = [Windows.Automation.TreeWalker]::RawViewWalker
  $isDesc = New-Object Windows.Automation.AndCondition (Cond ($AE::NameProperty) 'Περιγραφή είδους'), (Cond ($AE::ControlTypeProperty) ([Windows.Automation.ControlType]::Edit))
  $tree = $Raw.GetParent($rows[0].El); $script:seen = @{}; $script:where = ''
  # Γραμμές ειδών: ψάχνει μέσα στη γραμμή του προμηθευτή, μετά σε όλη τη λίστα, μετά σε όλο το παράθυρο
  function Item-Rows($el) {
    $scopes = [ordered]@{ 'γραμμή' = $el; 'λίστα' = $tree; 'παράθυρο' = $AE::FromHandle($main) }
    foreach ($k in $scopes.Keys) {
      if ($script:where -and $script:where -ne $k) { continue }
      $out = @()
      foreach ($c in @($scopes[$k].FindAll($TS::Descendants, $isDesc))) {
        $r = $Raw.GetParent($c); if (-not $r) { continue }
        $id = ($r.GetRuntimeId() -join '.'); if ($script:seen.ContainsKey($id)) { continue }
        $out += @{ Id = $id; El = $r }
      }
      if ($out.Count) { $script:where = $k; return , $out }
    }
    return , @()
  }
  function Lens-Click($s) {
    $p = $null; if ($s.El.TryGetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern, [ref]$p)) { try { $p.ScrollIntoView() } catch { }; Start-Sleep -Milliseconds 400 }
    $cell = @($s.El.FindAll($TS::Children, (Cond ($AE::NameProperty) 'Περιγραφή')))[0]
    $r = $cell.Current.BoundingRectangle
    if ($r.IsEmpty -or $r.Height -lt 8) { return $false }
    $null = [IpWin2]::Front($main)
    $script:lastRect = $r
    return [IpWin2]::ClickPid([uint32]$procId, [int]($r.Left + $r.Height / 2), [int]($r.Top + $r.Height / 2))
  }
  $cols = 'ID', 'Ημερομηνία', 'Περιγραφή είδους', 'Ποσότητα', 'ΜΜ', 'Σύνολο (Χ)', 'Συν.ΦΠΑ', 'ΦΠΑ (%)', 'Τιμή Τμχ', 'Εκπτ.1 (%)', 'ΔΩΡΟ', 'Κατηγορία'
  $all = New-Object Collections.ArrayList; $n = 0; $odd = 0
  foreach ($s in $rows) {
    $n++; $name = "$($s.Cells['Περιγραφή'])".Trim(); $got = @()
    if (-not (Lens-Click $s)) { Log "$($name): δεν μπόρεσα να πατήσω τον φακό" 'Yellow' }
    for ($i = 0; $i -lt 8 -and -not $got.Count; $i++) { Start-Sleep -Milliseconds 600; $got = Item-Rows $s.El }
    if (-not $got.Count -and $n -eq 1) { throw "Δεν διάβασα τα είδη του πρώτου προμηθευτή ($name)." }
    $q = [decimal]0
    foreach ($g in $got) {
      $script:seen[$g.Id] = 1; $c = Cells $g.El; $v = Num "$($c['Ποσότητα'])"; if ($v) { $q += $v }
      $null = $all.Add(@(@($name) + @($cols | ForEach-Object { "$($c[$_])".Trim() })))
    }
    $want = Num "$($s.Cells['Ποσότητα'])"
    if ($null -eq $want -or [Math]::Abs($want - $q) -gt [decimal]0.01) { $odd++; Log "$($name): διάβασα ποσότητα $q αντί για $want" 'Yellow' }
    $p = $null; if ($s.El.TryGetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$p)) { try { $p.Collapse() } catch { } }
  }
  Log "ΑΓΟΡΕΣ: $($rows.Count) προμηθευτές, $($all.Count) γραμμές, $odd με διαφορά στην ποσότητα" 'Green'
  return @{ Cols = @(@('Προμηθευτής') + $cols); Rows = $all }
}

# myDATA μέσα στο Kiosk Manager: ποια τιμολόγια δεν έχουν περαστεί, με τα είδη τους. Πρώτα πατά «λήψη» για τις τελευταίες μέρες. Δεν καταχωρεί τίποτα.
# Σύγκριση με τα περασμένα: ίδιο ΜΑΡΚ, ίδιος προμηθευτής και αριθμός, ή ίδιος αριθμός και ποσό σε κάρτα χωρίς αυτό το ΑΦΜ.
function Find-Entered($inv, $entered, $suppliers) {
  if ($inv.Mark -and @($entered | Where-Object { $_.Mark -eq $inv.Mark }).Count) { return @{ State = 'ΠΕΡΑΣΜΕΝΟ'; Why = 'ίδιο ΜΑΡΚ' } }
  $codes = @($suppliers | Where-Object { $_.Afm -and $_.Afm -eq $inv.Afm } | ForEach-Object { $_.Code }); $num = Bare $inv.Number
  if (@($entered | Where-Object { $codes -contains $_.Code -and (Bare $_.Number) -eq $num }).Count) { return @{ State = 'ΠΕΡΑΣΜΕΝΟ'; Why = 'ίδιος προμηθευτής και αριθμός' } }
  $near = @($entered | Where-Object { $null -ne $_.Net -and $null -ne $inv.Net -and $_.Date -and $inv.Date -and [Math]::Abs($_.Net - $inv.Net) -le [decimal]0.05 -and [Math]::Abs(($_.Date - $inv.Date).TotalDays) -le 5 })
  if (@($near | Where-Object { (Bare $_.Number) -eq $num }).Count) { return @{ State = 'ΠΕΡΑΣΜΕΝΟ'; Why = 'ίδιος αριθμός και ποσό, σε κάρτα χωρίς αυτό το ΑΦΜ' } }
  $m = @($near | Where-Object { $codes -contains $_.Code })
  if ($m.Count) { return @{ State = 'ΓΙΑ ΕΛΕΓΧΟ'; Why = "ίδιος προμηθευτής και ποσό, άλλος αριθμός ($($m[0].Number))" } }
  if ("$($inv.Type)" -notlike '1.*') { return @{ State = 'ΟΧΙ ΤΙΜΟΛΟΓΙΟ ΑΓΟΡΑΣ'; Why = '' } }
  if (-not $codes.Count) { return @{ State = 'ΛΕΙΠΕΙ'; Why = 'ο προμηθευτής δεν υπάρχει με αυτό το ΑΦΜ' } }
  return @{ State = 'ΛΕΙΠΕΙ'; Why = '' }
}
$MyCols = 'Κατάσταση', 'Λόγος', 'ΜΑΡΚ', 'ΑΦΜ', 'Προμηθευτής', 'Σειρά', 'Αριθμός', 'Ημερομηνία', 'Τύπος', 'Καθαρή', 'ΦΠΑ', 'Σύνολο', 'Κωδικός είδους', 'Είδος', 'Σχόλιο', 'Ποσότητα', 'ΜΜ', 'Αξία', 'ΦΠΑ %'
function My-Rows($d) {
  $c = $d.Cells; $day = ''; if ($d.Date) { $day = $d.Date.ToString('dd/MM/yyyy') }
  $h = @($d.State, $d.Why, $d.Mark, $d.Afm, $c['Προμηθευτής'], $c['σειρά'], $d.Number, $day, $d.Type, $c['καθ. αξία'], $c['ΦΠΑ'], $c['σύνολο']); $out = New-Object Collections.ArrayList
  foreach ($l in @($d.Lines)) { $null = $out.Add(@(($h + @($l['κωδικός'], $l['ονομασία'], $l['σχόλια κωδικού τιμολογίου'], $l['ποσότητα'], $l['μον. μέτρησης'], $l['καθ. αξία'], $l['ΦΠΑ (%)'])) | ForEach-Object { "$_".Trim() })) }
  if (-not $out.Count) { $null = $out.Add(@(($h + @('', '', '', '', '', '', '')) | ForEach-Object { "$_".Trim() })) }
  return , $out
}
# Το «myDATA λήψη» είναι εικόνα χωρίς κείμενο: το πλησιέστερο στοιχείο αριστερά από το «τρέχουσα εγκατάσταση», δεξιά από τις ημερομηνίες.
# Ανάμεσα υπάρχει και το Χ, που είναι στενό. Αν δεν είναι σίγουρο ποιο είναι, γυρίζει $null και δεν πατά τίποτα.
function Fetch-Button($kids) {
  $pick = @($kids | Where-Object { $_.Cls -like '*SysDateTimePick32*' } | Sort-Object T); $box = @($kids | Where-Object { $_.Text -like '*εγκατάσταση*branch*' })
  if ($pick.Count -ne 2 -or $box.Count -ne 1) { return $null }
  $right = [Math]::Max($pick[0].R, $pick[1].R); $h = $pick[0].B - $pick[0].T
  $c = @($kids | Where-Object { $m = ($_.T + $_.B) / 2; $_.On -and (-not $_.Text.Trim() -or $_.Text -like '*λήψη*') -and $_.L -ge ($right - 4) -and $_.R -le ($box[0].L + 8) -and $m -ge $pick[0].T -and $m -le $pick[1].B -and ($_.B - $_.T) -ge $h } | Sort-Object R -Descending)
  if (-not $c.Count) { return $null }
  # Το ίδιο σημείο μπορεί να το πιάνουν δύο στοιχεία (κουμπί και εικόνα μέσα του): κρατά το μεγαλύτερο
  $x = ($c[0].L + $c[0].R) / 2; $same = @($c | Where-Object { $_.L -le $x -and $_.R -ge $x } | Sort-Object { ($_.R - $_.L) * ($_.B - $_.T) } -Descending)
  $rest = @($c | Where-Object { $_.R -le ($same[0].L + 8) })
  if (-not $rest.Count -or ($same[0].R - $same[0].L) -lt 1.2 * ($rest[0].R - $rest[0].L)) { return $null }
  return $same[0]
}
# Πόσα έφερε η λήψη. $null όταν το μήνυμα δεν είναι το γνωστό.
function Fetch-Count([string]$t) {
  $t = Plain $t
  if ($t -match 'ΔΕΝ ΒΡ\S+ΘΗΚ') { return 0 }
  if ($t -match 'ΒΡ\S+ΘΗΚ(ΑΝ|Ε) (\d+) ΕΓΓΡ') { return [int]$Matches[2] }
  return $null
}
function Get-Fresh-MyData($w, [int]$procId, [DateTime]$from, [DateTime]$to) {
  $kids = [IpWin2]::Kids($w); $btn = Fetch-Button $kids
  if (-not $btn) { Log 'Δεν βρήκα με σιγουριά το κουμπί «λήψη» του myDATA. Διαβάζω ό,τι έχει ήδη κατέβει.' 'Yellow'; Describe $w; return $false }
  $pick = @($kids | Where-Object { $_.Cls -like '*SysDateTimePick32*' } | Sort-Object T)
  Set-Date $w $pick[0] $from
  if ((To-Date ([IpWin2]::Text($pick[1].H))) -ne $to.Date) { Set-Date $w $pick[1] $to }
  $before = Mine $procId
  if (-not [IpWin2]::Front($w)) { throw 'Δεν ήρθε μπροστά το παράθυρο myDATA.' }
  if (-not [IpWin2]::ClickPid([uint32]$procId, [int](($btn.L + $btn.R) / 2), [int](($btn.T + $btn.B) / 2))) { throw 'Κάτι είναι πάνω από το κουμπί «λήψη».' }
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while ($sw.Elapsed.TotalSeconds -lt 180) {
    Start-Sleep -Milliseconds 700
    foreach ($h in (Fresh $procId $before)) {
      $k = [IpWin2]::Kids($h); $ok = @($k | Where-Object { $_.Cls -eq 'Button' }); if (-not $ok.Count) { continue }
      $text = (@($k | Where-Object { $_.Cls -eq 'Static' -and $_.Text.Trim() } | ForEach-Object { $_.Text }) -join ' ') -replace '\s+', ' '
      $n = Fetch-Count $text
      if ($null -eq $n -or $ok.Count -ne 1) { Describe $h; throw "Το myDATA έδειξε άλλο μήνυμα και δεν απάντησα: «$text»" }
      $null = [IpWin2]::Front($h); Safe-Press $ok[0]
      for ($i = 0; $i -lt 20 -and [IpWin2]::IsWindowVisible($h); $i++) { Start-Sleep -Milliseconds 300 }
      if ([IpWin2]::IsWindowVisible($h)) { throw 'Το μήνυμα της λήψης δεν έκλεισε.' }
      Log "Λήψη από myDATA ($($from.ToString('dd/MM/yyyy')) έως $($to.ToString('dd/MM/yyyy'))): $n εγγραφές" 'Green'; Start-Sleep -Seconds 2; return $true
    }
  }
  throw 'Η λήψη από το myDATA δεν τελείωσε σε 3 λεπτά.'
}
# Οι γραμμές ειδών που έχουν ανοίξει στη λίστα του myDATA και δεν τις έχει ξαναδεί. Θυμάται αν τις βρίσκει μέσα στη γραμμή, στη λίστα ή στο παράθυρο.
function Doc-Lines($w, $el, $seen) {
  $raw = [Windows.Automation.TreeWalker]::RawViewWalker; $what = New-Object Windows.Automation.AndCondition (Cond ($AE::NameProperty) 'ονομασία'), (Cond ($AE::ControlTypeProperty) ([Windows.Automation.ControlType]::Edit)); $out = @()
  $scopes = [ordered]@{ 'γραμμή' = $el; 'λίστα' = $raw.GetParent($el); 'παράθυρο' = $AE::FromHandle($w) }
  foreach ($k in $scopes.Keys) {
    if (-not $scopes[$k] -or ($script:docWhere -and $script:docWhere -ne $k)) { continue }
    foreach ($c in @($scopes[$k].FindAll($TS::Descendants, $what))) {
      $row = $raw.GetParent($c); if (-not $row -or $row.Current.AutomationId -eq '-1') { continue }; $id = ($row.GetRuntimeId() -join '.'); if ($seen.ContainsKey($id)) { continue }
      $seen[$id] = 1; $out += Cells $row
    }
    if ($out.Count) { $script:docWhere = $k; break }
  }
  return , $out
}
# Ανοίγει ή κλείνει ένα παραστατικό πατώντας τον φακό του, όπως ο χρήστης. Η εντολή «άνοιξε» των Windows δεν κάνει τίποτα σε αυτή τη λίστα (Βούλα, 29/12/2026).
function Doc-Click($w, [int]$procId, $el) {
  $p = $null; if ($el.TryGetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern, [ref]$p)) { try { $p.ScrollIntoView() } catch { }; Start-Sleep -Milliseconds 350 }
  $cell = @($el.FindAll($TS::Children, (Cond ($AE::NameProperty) 'παραστατικό')))[0]; if (-not $cell) { return $false }
  $r = $cell.Current.BoundingRectangle; if ($r.IsEmpty -or $r.Height -lt 8) { return $false }
  $null = [IpWin2]::Front($w)
  return [IpWin2]::ClickPid([uint32]$procId, [int]($r.Left + $r.Height / 2), [int]($r.Top + $r.Height / 2))
}
# Οι γραμμές ανήκουν στο παραστατικό μόνο αν βγάζουν την καθαρή του αξία. Έτσι δεν μπαίνουν ποτέ είδη άλλου τιμολογίου που έτυχε να είναι ανοιχτό.
function Lines-Fit($lines, $net) {
  $sum = [decimal]0; $n = 0; foreach ($l in @($lines | Where-Object { "$($_['ονομασία'])".Trim() })) { $v = Num "$($l['καθ. αξία'])"; if ($null -eq $v) { return $false }; $sum += $v; $n++ }
  return ($n -gt 0 -and $null -ne $net -and [Math]::Abs($sum - [decimal]$net) -le [decimal]0.05)
}
# Από πότε κοιτά: 45 μέρες πίσω, ή από την αρχή που έχει ορίσει το κατάστημα αν είναι πιο πρόσφατη (π.χ. μετά την απογραφή)
function Start-Day([DateTime]$to, [string]$start, [int]$days = 45) {
  $from = $to.AddDays(-$days); $d = [DateTime]::MinValue
  if ([DateTime]::TryParseExact($start, 'yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture, 'None', [ref]$d) -and $d -gt $from) { $from = $d }
  if ($from -gt $to) { $from = $to }; return $from
}
# Ποια περασμένα τιμολόγια αξίζει να ανοίξει, για να μάθει ποια κάρτα πήρε κάθε κωδικός προμηθευτή: πρώτα των προμηθευτών που έχουν τώρα τιμολόγιο που λείπει
function Past-Docs($docs, $have) {
  $want = @($docs | Where-Object { $_.State -eq 'ΛΕΙΠΕΙ' } | ForEach-Object { $_.Afm }); $n = @{}; $first = @(); $rest = @()
  foreach ($d in @($docs | Where-Object { $_.State -eq 'ΠΕΡΑΣΜΕΝΟ' -and $_.Type -like '1.*' -and $_.Afm -and $_.Mark -and @($have) -notcontains $_.Mark } | Sort-Object { $_.Date } -Descending)) {
    $n[$d.Afm] = 1 + [int]$n[$d.Afm]; if ($want -contains $d.Afm) { if ($n[$d.Afm] -le 8) { $first += $d } } elseif ($n[$d.Afm] -le 3) { $rest += $d }
  }
  return , @(@($first | Select-Object -First 80) + @($rest | Select-Object -First ([Math]::Max(0, 40 - $first.Count))))
}
function Open-MyData($main, [int]$procId) {
  # Το πλακίδιο myDATA δεν έχει κείμενο: είναι αμέσως δεξιά από την «Κίνηση ταμείου»
  if (-not [IpWin2]::Front($main)) { throw 'Δεν ήρθε μπροστά το Kiosk Manager.' }
  $kids = [IpWin2]::Kids($main); $kin = @($kids | Where-Object { $_.Text.Trim() -eq 'Κίνηση ταμείου' })
  if ($kin.Count -ne 1) { throw 'Δεν βρήκα το «Κίνηση ταμείου», άρα ούτε το πλακίδιο myDATA.' }
  $kw = $kin[0].R - $kin[0].L; $y = [int](($kin[0].T + $kin[0].B) / 2)
  $tile = @($kids | Where-Object { $_.L -ge ($kin[0].R - 4) -and $_.L -le ($kin[0].R + $kw) -and $_.T -le $y -and $_.B -ge $y -and ($_.R - $_.L) -gt 0.5 * $kw -and ($_.R - $_.L) -lt 2 * $kw } | Sort-Object L)
  if (-not $tile.Count) { throw 'Αυτό το Kiosk Manager δεν έχει πλακίδιο myDATA.' }
  if (-not [IpWin2]::ClickPid([uint32]$procId, [int](($tile[0].L + $tile[0].R) / 2), $y)) { throw 'Κάτι είναι πάνω από το πλακίδιο myDATA.' }
  return (Wait-Window 'myDATA Live' $procId)
}
# Το ίδιο το Kiosk Manager φτιάχνει το πρόχειρο από το myDATA: δεξί κλικ στο τιμολόγιο, «καταχώρηση σαν παραγγελία-αγορά (με ανάλυση)» (βίντεο ιδιοκτήτη, Βούλα 29/12/2026 23:32).
# Βάζει μόνο του κάρτες και τεμάχια από τους κωδικούς του προμηθευτή. $true αν το ζήτησε και απάντησε. $false αν δεν ζητήθηκε τίποτα, οπότε το πρόχειρο γράφεται με το χέρι.
function Menu-Item([int]$procId, $known, [string]$like) {
  foreach ($h in @([IpWin2]::Tops() | Where-Object { [IpWin2]::Pid($_) -eq $procId -and $known -notcontains $_ })) {
    try { $el = $AE::FromHandle($h) } catch { continue }
    $m = @($el.FindAll($TS::Descendants, [Windows.Automation.Condition]::TrueCondition) | Where-Object { "$($_.Current.Name)".Trim() -like $like -and -not $_.Current.BoundingRectangle.IsEmpty })
    if ($m.Count) { return $m[0] }
  }
  return $null
}
function Kiosk-Draft($main, [int]$procId, [string]$mark, [string]$date) {
  $w = $null; $day = To-Date $date; if (-not $day) { return $false }
  try {
    try { $w = Open-MyData $main $procId } catch { Log "   Το πρόχειρο θα γραφτεί γραμμή γραμμή: $($_.Exception.Message)" 'Yellow'; return $false }
    $row = @((Search $w $day.AddDays(-1) (Get-Date).Date 'Mark') | Where-Object { "$($_.Cells['Mark'])".Trim() -eq $mark })
    if ($row.Count -ne 1) { Log "   Στο myDATA βρήκα $($row.Count) γραμμές με αυτό το ΜΑΡΚ, γράφω το πρόχειρο γραμμή γραμμή" 'Yellow'; return $false }
    $el = $row[0].El; $p = $null; if ($el.TryGetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern, [ref]$p)) { try { $p.ScrollIntoView() } catch { }; Start-Sleep -Milliseconds 500 }
    $c = @($el.FindAll($TS::Children, (Cond ($AE::NameProperty) 'Ημερομηνία')))[0]; $at = $null; if ($c) { $at = Rect-Of $c }; if (-not $at) { Log '   Η γραμμή δεν φαίνεται στη λίστα του myDATA' 'Yellow'; return $false }
    $known = @([IpWin2]::Tops()); $before = Mine $procId; $null = [IpWin2]::Front($w)
    if (-not [IpWin2]::RightClickPid([uint32]$procId, [int](($at.L + $at.R) / 2), [int](($at.T + $at.B) / 2))) { Log '   Κάτι είναι πάνω από τη γραμμή του myDATA' 'Yellow'; return $false }
    $item = $null; for ($i = 0; $i -lt 8 -and -not $item; $i++) { Start-Sleep -Milliseconds 400; $item = Menu-Item $procId $known 'καταχώρηση σαν παραγγελία*' }
    if (-not $item) {
      foreach ($h in @([IpWin2]::Tops() | Where-Object { [IpWin2]::Pid($_) -eq $procId -and $known -notcontains $_ })) { Describe $h }
      [Windows.Forms.SendKeys]::SendWait('{ESC}'); Start-Sleep -Milliseconds 500; Log '   Δεν διάβασα το μενού του δεξιού κλικ, γράφω το πρόχειρο γραμμή γραμμή' 'Yellow'; return $false
    }
    $q = $item.Current.BoundingRectangle; Log "   myDATA: $($item.Current.Name)"
    if (-not [IpWin2]::ClickPid([uint32]$procId, [int]($q.Left + $q.Width / 2), [int]($q.Top + $q.Height / 2))) { [Windows.Forms.SendKeys]::SendWait('{ESC}'); return $false }
    # Από εδώ και κάτω το Kiosk Manager έχει πάρει την εντολή: δεν ξαναγράφει ποτέ δεύτερο πρόχειρο χωρίς να κοιτάξει
    for ($i = 0; $i -lt 90; $i++) {
      Start-Sleep -Milliseconds 700
      foreach ($h in (Fresh $procId $before)) {
        $k = [IpWin2]::Kids($h); $ok = @($k | Where-Object { $_.Cls -eq 'Button' }); if (-not $ok.Count) { continue }
        $text = (@($k | Where-Object { $_.Cls -eq 'Static' -and $_.Text.Trim() } | ForEach-Object { $_.Text }) -join ' ') -replace '\s+', ' '
        if ($ok.Count -ne 1) { Describe $h; throw "Το Kiosk Manager ρώτησε κάτι για την καταχώρηση από το myDATA και δεν απάντησα: «$text»" }
        Log "   Kiosk Manager: $text"; $null = [IpWin2]::Front($h); Safe-Press $ok[0]; for ($z = 0; $z -lt 20 -and [IpWin2]::IsWindowVisible($h); $z++) { Start-Sleep -Milliseconds 300 }
        if ([IpWin2]::IsWindowVisible($h)) { throw 'Το μήνυμα της καταχώρησης δεν έκλεισε.' }; return $true
      }
    }
    throw 'Το Kiosk Manager δεν απάντησε στην καταχώρηση από το myDATA σε ένα λεπτό.'
  } finally { if ($w) { [IpWin2]::Shut($w); Start-Sleep -Seconds 1 } }
}
# Μετά την καταχώρηση από το myDATA: πόσα πρόχειρα έχουν αυτόν τον αριθμό, και πόσα από αυτά είναι του προμηθευτή
function Count-Drafts($main, [int]$procId, $sup) {
  $o = Open-Orders $main $procId; $m = @($o.Rows | Where-Object { (Bare "$($_.Cells['Αρ. τιμολογίου'])") -eq (Bare $InvoiceNo) }); Close-Orders $procId
  return @{ All = $m.Count; Own = @($m | Where-Object { "$($_.Cells['Προμηθευτής'])".Trim() -eq $sup.Name }).Count; Who = (@($m | ForEach-Object { "$($_.Cells['Προμηθευτής'])".Trim() }) -join ', ') }
}
function Read-MyData($main, [int]$procId, [string]$start = '', $have = @()) {
  $to = (Get-Date).Date; $from = Start-Day $to $start; $script:opened = @(); $w = $null
  try {
    $e = Load-Entered $main $procId
    $suppliers = @($e.Sup | ForEach-Object { @{ Code = "$($_['Κωδικός'])".Trim(); Afm = "$($_['ΑΦΜ'])".Trim() } })
    $entered = @($e.Ent | ForEach-Object { @{ Number = "$($_['Παραστατικό'])"; Date = To-Date "$($_['Ημερομηνία'])"; Code = "$($_['Κωδικός'])".Trim(); Net = Num "$($_['Σύνολο αξίας'])"; Mark = "$($_['ΜΑΡΚ'])".Trim() } })
    $w = Open-MyData $main $procId
    $fresh = $to.AddDays(-10); if ($from -gt $fresh) { $fresh = $from }; $null = Get-Fresh-MyData $w $procId $fresh $to
    $docs = @((Search $w $from $to 'Mark') | ForEach-Object { $c = $_.Cells
      @{ Cells = $c; El = $_.El; Mark = "$($c['Mark'])".Trim(); Afm = "$($c['ΑΦΜ'])".Trim(); Number = "$($c['αριθμός'])".Trim(); Date = To-Date "$($c['Ημερομηνία'])"; Type = "$($c['InvoiceType'])".Trim(); Net = Num "$($c['καθ. αξία'])"; Lines = @() } })
    if (-not $docs.Count) { throw 'Δεν διάβασα κανένα παραστατικό στο myDATA.' }
    Log "Παραστατικά myDATA από $($from.ToString('dd/MM/yyyy')): $($docs.Count)"
    foreach ($d in $docs) { $f = Find-Entered $d $entered $suppliers; $d.State = $f.State; $d.Why = $f.Why }
    $old = @($docs | Where-Object { $_.State -in 'ΛΕΙΠΕΙ', 'ΓΙΑ ΕΛΕΓΧΟ' -and $_.Mark -and @($have) -contains $_.Mark }).Count; if ($old) { Log "Έχουν ήδη διαβαστεί με τα είδη τους: $old. Δεν τα ξανανοίγω." }
    $empty = 0; $blank = 0; $seen = @{}; $script:docWhere = ''
    $past = Past-Docs $docs $have; $learned = 0; if ($past.Count) { Log "Θα ανοίξω και $($past.Count) περασμένα, για να μάθω τους κωδικούς των προμηθευτών" }
    foreach ($d in (@($docs | Where-Object { $_.State -in 'ΛΕΙΠΕΙ', 'ΓΙΑ ΕΛΕΓΧΟ' -and -not ($_.Mark -and @($have) -contains $_.Mark) } | Sort-Object { $_.Date } -Descending) + @($past))) {
      try {
        # Ό,τι είναι ήδη ανοιχτό ανήκει σε άλλο τιμολόγιο: το σημειώνει πριν πατήσει
        $null = Doc-Lines $w $d.El $seen
        for ($try = 0; $try -lt 2 -and -not $d.Lines.Count; $try++) {
          if (-not (Doc-Click $w $procId $d.El)) { throw 'δεν μπόρεσα να πατήσω τον φακό' }
          for ($i = 0; $i -lt 5 -and -not $d.Lines.Count; $i++) { Start-Sleep -Milliseconds 500; $d.Lines = Doc-Lines $w $d.El $seen }
        }
        if ($d.Lines.Count) { Start-Sleep -Milliseconds 300; $more = Doc-Lines $w $d.El $seen; $d.Lines = @($d.Lines) + $more; $null = Doc-Click $w $procId $d.El }
        if (@($d.Lines | Where-Object { "$($_['ονομασία'])".Trim() }).Count -and -not (Lines-Fit $d.Lines $d.Net)) { $d.Lines = @(); $d.Why = "$($d.Why) οι γραμμές δεν βγάζουν την αξία του".Trim() }
      } catch { Log "Δεν άνοιξαν οι γραμμές: $($_.Exception.Message)" 'Yellow' }
      # Χωρίς καμία γραμμή δεν το διάβασα. Με γραμμή αλλά χωρίς όνομα, ο προμηθευτής έστειλε μόνο το ποσό.
      $named = @($d.Lines | Where-Object { "$($_['ονομασία'])".Trim() }).Count
      if ($d.State -eq 'ΠΕΡΑΣΜΕΝΟ') { if ($named) { $learned++ } elseif ($d.Lines.Count) { $d.Why = "$($d.Why) χωρίς ονόματα ειδών".Trim() }; continue }
      if (-not $d.Lines.Count) { $empty++ } elseif (-not $named) { $blank++; $d.Why = "$($d.Why) χωρίς ονόματα ειδών".Trim() }
      Log "$($d.State): $($d.Cells['Προμηθευτής']) $($d.Number) ($($d.Cells['Ημερομηνία'])), $($d.Cells['σύνολο']) €, είδη $($d.Lines.Count) $($d.Why)" 'Yellow'
    }
    $all = New-Object Collections.ArrayList; foreach ($d in $docs) { foreach ($r in (My-Rows $d)) { $null = $all.Add($r) } }
    Log "myDATA: $(@($docs | Where-Object { $_.State -eq 'ΠΕΡΑΣΜΕΝΟ' }).Count) περασμένα, $(@($docs | Where-Object { $_.State -eq 'ΛΕΙΠΕΙ' }).Count) λείπουν, $blank με ποσό χωρίς ονόματα ειδών, $empty που δεν άνοιξαν οι γραμμές τους, κωδικοί από $learned περασμένα" 'Green'
    return @{ Cols = $MyCols; Rows = $all }
  } finally {
    if ($w) { [IpWin2]::Shut($w) }; foreach ($h in @($script:opened)) { [IpWin2]::Shut($h) }; $script:opened = @(); Start-Sleep -Seconds 1
  }
}

# Κάρτες: ανοίγει τον Τιμοκατάλογο και διαβάζει τη μεγαλύτερη λίστα που δείχνει. Αν δεν βγει λίστα, γράφει στην αναφορά τι έχει το παράθυρο.
function Open-Catalog($main, [int]$procId) {
  $before = Mine $procId; $name = 'Τιμοκατάλογος'
  $b = @([IpWin2]::Kids($main) | Where-Object { $_.Text.Trim() -eq $name -and $_.On })
  if (-not [IpWin2]::Front($main)) { throw 'Δεν ήρθε μπροστά το Kiosk Manager.' }
  if ($b.Count -eq 1) { if (-not [IpWin2]::ClickPid([uint32]$procId, [int](($b[0].L + $b[0].R) / 2), [int](($b[0].T + $b[0].B) / 2))) { throw "Κάτι είναι πάνω από το «$name»." } }
  else {
    $u = @($AE::FromHandle($main).FindAll($TS::Descendants, (Cond ($AE::NameProperty) $name)))
    if ($u.Count -ne 1) { throw "Δεν βρήκα το κουμπί «$name» (βρήκα $($b.Count) και $($u.Count))." }
    Click-Element $main $u[0]
  }
  $new = @(); for ($i = 0; $i -lt 40 -and -not $new.Count; $i++) { Start-Sleep -Milliseconds 500; $new = Fresh $procId $before }
  if ($new.Count -ne 1) { foreach ($x in $new) { Describe $x }; throw "Δεν άνοιξε ο «$name» (παράθυρα: $($new.Count))." }
  Start-Sleep -Seconds 2; return $new[0]
}
function Read-Items($main, [int]$procId) {
  $name = 'Τιμοκατάλογος'; $w = Open-Catalog $main $procId
  try {
    # Ανοίγει άδειος. Η «Ανανέωση» φέρνει τη λίστα· αν χωρίς περιγραφή δεν φέρει τίποτα, ψάχνει γράμμα γράμμα.
    $list = [ordered]@{}; $cols = New-Object Collections.ArrayList
    $n = Load-List $w $procId ''; if ($PriceWin) { Back-Out $PriceWin }
    if ($n -lt 2) {
      Log '   Χωρίς περιγραφή δεν έφερε λίστα, ψάχνω με γράμματα' 'Yellow'
      foreach ($x in 'Α', 'Ε', 'Ι', 'Ο', 'Υ', 'Η', 'A', 'E', 'I', 'O', 'U', '0', '1', '2') { $n = Load-List $w $procId $x; if ($PriceWin) { Back-Out $PriceWin }; if ($n -gt 1) { Take-List $w $list $cols }; Log "   «$($x)»: $n γραμμές, σύνολο $($list.Count)" }
    } else { Take-List $w $list $cols }
    if ($list.Count -lt 2) { Describe $w; throw "Ο «$name» δεν έδειξε λίστα ειδών. Έγραψα τι έχει το παράθυρο." }
    $names = @($cols | Sort-Object | Select-Object -First 60); $all = New-Object Collections.ArrayList
    foreach ($c in $list.Values) { $null = $all.Add(@($names | ForEach-Object { "$($c[$_])".Trim() })) }
    Log "ΕΙΔΗ: $($all.Count) κάρτες. Στήλες: $($names -join ' | ')" 'Green'
    return @{ Cols = $names; Rows = $all }
  } finally { Close-Catalog $procId }
}
function Big-List($w) {
  $best = $null; $max = 0
  foreach ($t in $AE::FromHandle($w).FindAll($TS::Descendants, $IsTree)) { $k = $t.FindAll($TS::Children, $IsItem).Count; if ($k -gt $max) { $max = $k; $best = $t } }
  return @{ El = $best; Count = $max }
}
# Γράφει την περιγραφή, πατά «Ανανέωση» και περιμένει τη λίστα να σταθεροποιηθεί. Επιστρέφει πόσες γραμμές έχει.
# Όταν η αναζήτηση βρίσκει ένα μόνο είδος, το Kiosk Manager ανοίγει μόνο του το παράθυρο της τιμής του.
# Ένα παράθυρο που φεύγει μόνο του (π.χ. «περιμένετε») το αφήνει να τελειώσει. Σε οτιδήποτε άλλο σταματά.
function Is-PriceWin($d) { return @([IpWin2]::Kids($d) | Where-Object { $_.Text.Trim() -like 'Αλλαγή τιμής Λιανικής*' }).Count -ge 1 }
function Price-Opened([int]$procId, $before) {
  for ($k = 0; $k -lt 20; $k++) {
    $new = Fresh $procId $before; if (-not $new.Count) { return $false }
    if ($new.Count -eq 1 -and (Is-PriceWin $new[0])) { $script:PriceWin = $new[0]; return $true }
    Start-Sleep -Milliseconds 600
  }
  foreach ($x in $new) { Describe $x }; throw 'Ο Τιμοκατάλογος ρώτησε κάτι. Δεν απάντησα.'
}
function Load-List($w, [int]$procId, [string]$text) {
  if (-not [IpWin2]::Front($w)) { throw 'Δεν ήρθε μπροστά ο Τιμοκατάλογος.' }
  $before = Mine $procId; $kids = [IpWin2]::Kids($w); $fld = Field $kids 'Περιγραφή:'; $script:PriceWin = $null
  if ($fld.Text -ne $text) { Type-In $w $fld $text '{TAB}'; if (Price-Opened $procId $before) { return 1 } }
  # Ο φακός: το πιο δεξί κουμπί χωρίς κείμενο στο ύψος της περιγραφής. Αν δεν βρεθεί, η «Ανανέωση».
  $all = [IpWin2]::Kids($w); $box = [IpWin2]::Get($w); $mid = ($fld.T + $fld.B) / 2
  $go = @($all | Where-Object { $_.Cls -like '*.BUTTON.*' -and $_.On -and -not $_.Text.Trim() -and $_.L -gt ($box.L + 0.85 * ($box.R - $box.L)) -and [Math]::Abs(($_.T + $_.B) / 2 - $mid) -le 45 } | Sort-Object R -Descending)
  if (-not $go.Count) { $go = @($all | Where-Object { $_.Cls -like '*.BUTTON.*' -and $_.On -and $_.Text.Trim() -eq 'Ανανέωση' }) }
  if (-not $go.Count) { throw 'Δεν βρήκα την αναζήτηση στον Τιμοκατάλογο.' }
  Safe-Press $go[0]; $last = -1; $n = 0
  for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Milliseconds 1500
    if (Price-Opened $procId $before) { return 1 }
    $n = (Big-List $w).Count
    if ($n -gt 1 -and $n -eq $last) { break }
    if ($n -le 1 -and $i -ge 12) { break }
    $last = $n
  }
  return $n
}
function Take-List($w, $list, $cols) {
  foreach ($row in (Big-List $w).El.FindAll($TS::Children, $IsItem)) {
    if ($row.Current.AutomationId -eq '-1') { continue }
    $c = Cells $row; if ($c.Count -lt 2) { continue }
    $key = (@($c.Keys | Sort-Object | ForEach-Object { "$_=$($c[$_])" }) -join '|'); if ($list.Contains($key)) { continue }
    foreach ($k in $c.Keys) { if ($k -and $cols -notcontains $k) { $null = $cols.Add($k) } }
    $list[$key] = $c
  }
}
# Δικό της γράψιμο JSON: το ConvertTo-Json των Windows αργεί πολύ σε χιλιάδες γραμμές
function Json-Text([string]$t) {
  $o = New-Object Text.StringBuilder; $null = $o.Append('"')
  foreach ($ch in $t.ToCharArray()) {
    $n = [int]$ch
    if ($n -eq 34 -or $n -eq 92) { $null = $o.Append('\').Append($ch) } elseif ($n -lt 32 -or ($n -ge 0xD800 -and $n -le 0xDFFF)) { $null = $o.Append('\u').Append($n.ToString('x4')) } else { $null = $o.Append($ch) }
  }
  return $o.Append('"').ToString()
}
function Json-Row($cells) { return '[' + (@($cells | ForEach-Object { $t = [string]$_; if ($t.Length -gt 390) { $t = $t.Substring(0, 390) }; Json-Text $t }) -join ',') + ']' }
function Write-Read([string]$path, [bool]$ok, [string]$log, $sets) {
  $w = New-Object IO.StreamWriter ($path, $false, (New-Object Text.UTF8Encoding $false))
  try {
    $w.Write('{"ok":' + $ok.ToString().ToLowerInvariant() + ',"log":' + (Json-Text $log) + ',"data":{'); $first = $true
    foreach ($k in $sets.Keys) {
      if (-not $first) { $w.Write(',') }; $first = $false; $w.Write((Json-Text $k) + ':{"cols":' + (Json-Row $sets[$k].Cols) + ',"rows":['); $f2 = $true
      foreach ($r in $sets[$k].Rows) { if (-not $f2) { $w.Write(',') }; $f2 = $false; $w.Write((Json-Row $r)) }
      $w.Write(']}')
    }
    $w.Write('}}')
  } finally { $w.Close() }
}
function Do-Read($ask) {
  Write-Host 'InvoicePass: διαβάζω από το Kiosk Manager. Δεν αλλάζω τίποτα.' -ForegroundColor Cyan
  Write-Host 'Μην αγγίξεις ποντίκι και πληκτρολόγιο μέχρι να κλείσει αυτό το παράθυρο.'
  $sw = [Diagnostics.Stopwatch]::StartNew(); $sets = [ordered]@{}; $bad = 0
  try {
    $main = @((Owned '*| *BackOffice*| *Kiosk Manager') | Where-Object { ((([IpWin2]::Text($_)) -split '\|')[0]).Trim() -match $ask.StoreRegex })
    if ($main.Count -ne 1) { throw "Περίμενα ένα ανοιχτό Kiosk Manager του καταστήματος και βρήκα $($main.Count)." }
    $main = $main[0]; $StoreName = ((([IpWin2]::Text($main)) -split '\|')[0]).Trim(); $procId = [int][IpWin2]::Pid($main); Close-Catalog $procId
    $other = @([IpWin2]::Tops() | Where-Object { [IpWin2]::Pid($_) -eq $procId -and $_ -ne $main -and [IpWin2]::Text($_) -and [IpWin2]::Get($_).Cls -notlike '*tooltips*' })
    if ($other.Count) { throw "Είναι ανοιχτό κι άλλο παράθυρο: «$([IpWin2]::Text($other[0]))». Κλείσε το και ξαναδοκίμασε." }
    if (-not [IpWin2]::Front($main)) { throw 'Δεν ήρθε μπροστά το Kiosk Manager.' }
    foreach ($k in ([string]$ask.What -split ',')) {
      try { if ($k -eq 'history') { $sets[$k] = Read-History $main $procId } elseif ($k -eq 'items') { $sets[$k] = Read-Items $main $procId } elseif ($k -eq 'mydata') { $sets[$k] = Read-MyData $main $procId ([string]$ask.From) @($ask.Have) } else { throw 'Δεν ξέρω να το διαβάσω. Θέλει νεότερη έκδοση.' } }
      catch { $bad++; Log "ΔΕΝ ΔΙΑΒΑΣΤΗΚΕ ($k): $($_.Exception.Message) (γραμμή $($_.InvocationInfo.ScriptLineNumber))" 'Red' }
    }
  } catch { $bad++; Log "ΣΤΑΜΑΤΗΣΕ: $($_.Exception.Message)" 'Red' }
  Log "Χρόνος: $([int]$sw.Elapsed.TotalSeconds) δευτερόλεπτα"
  Write-Read (Join-Path $Base "stoixeia-$($ask.Id).json") ($bad -eq 0) ([IO.File]::ReadAllText($OutFile)) $sets
}

# --- Αλλαγή λιανικής (-Prices): μόνο όσα τίκαρε ο χρήστης στο παράθυρο του InvoicePass, με την τιμή που έγραψε ---
$SaleCol = 'Πώληση (με ΦΠΑ)'
function Find-Item($w, [int]$procId, [string]$name) {
  $null = Load-List $w $procId $name; if ($PriceWin) { return $null }
  for ($i = 0; $i -lt 8; $i++) {
    $big = Big-List $w; $hit = @()
    if ($big.El) {
      foreach ($row in $big.El.FindAll($TS::Children, $IsItem)) {
        if ($row.Current.AutomationId -eq '-1') { continue }
        $c = Cells $row; if ((Plain "$($c['Περιγραφή'])") -eq (Plain $name)) { $hit += @{ El = $row; Cells = $c } }
      }
    }
    if ($hit.Count) { break }; Start-Sleep -Milliseconds 800
  }
  if ($hit.Count -ne 1) { throw "ΑΚΡΗ: Βρήκα $($hit.Count) είδη με αυτό το όνομα στον Τιμοκατάλογο." }
  if (-not $hit[0].Cells.ContainsKey($SaleCol)) { throw "Δεν βρήκα τη στήλη «$SaleCol». Στήλες: $((@($hit[0].Cells.Keys) | Sort-Object) -join ' | ')" }
  return $hit[0]
}
function Back-Out($d) {
  $b = @([IpWin2]::Kids($d) | Where-Object { $_.Cls -like '*.BUTTON.*' -and $_.On -and $_.Text.Trim() -eq 'Επιστροφή' })
  if ($b.Count -ne 1) { throw 'Δεν βρήκα την «Επιστροφή» στο παράθυρο της τιμής.' }
  Safe-Press $b[0]; for ($i = 0; $i -lt 12 -and [IpWin2]::IsWindowVisible($d); $i++) { Start-Sleep -Milliseconds 400 }
  if ([IpWin2]::IsWindowVisible($d)) { throw 'Το παράθυρο της τιμής δεν έκλεισε.' }
}
# Ανοίγει το παράθυρο της τιμής του είδους και ελέγχει ότι είναι το σωστό είδος
function Open-Price($w, [int]$procId, [string]$name) {
  $hit = Find-Item $w $procId $name; $win = @()
  if ($PriceWin) { $win = @($PriceWin) } else {
    $p = $null; if ($hit.El.TryGetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern, [ref]$p)) { try { $p.ScrollIntoView() } catch { }; Start-Sleep -Milliseconds 400 }
    $cell = @($hit.El.FindAll($TS::Children, (Cond ($AE::NameProperty) $SaleCol)))[0]; $r = $cell.Current.BoundingRectangle
    if ($r.IsEmpty -or $r.Height -lt 8) { throw 'Δεν φαίνεται το κελί της τιμής.' }
    if (-not [IpWin2]::Front($w)) { throw 'Δεν ήρθε μπροστά ο Τιμοκατάλογος.' }
    # Το μολυβάκι είναι στην αριστερή άκρη του κελιού
    $before = Mine $procId
    if (-not [IpWin2]::ClickPid([uint32]$procId, [int]($r.Left + $r.Height / 2), [int]($r.Top + $r.Height / 2))) { throw 'Κάτι είναι πάνω από το μολυβάκι της τιμής.' }
    for ($i = 0; $i -lt 14 -and -not $win.Count; $i++) { Start-Sleep -Milliseconds 500; $win = Fresh $procId $before }
    if (-not $win.Count) {
      $names = @($hit.El.FindAll($TS::Children, [Windows.Automation.Condition]::TrueCondition) | ForEach-Object { $q = $_.Current.BoundingRectangle; "$($_.Current.Name) $([int]$q.Left)-$([int]$q.Right)" }) -join ' | '
      throw "Δεν άνοιξε το παράθυρο της τιμής. Κελιά: $names"
    }
  }
  $d = $win[0]; Start-Sleep -Milliseconds 700
  if ($win.Count -ne 1 -or -not (Is-PriceWin $d)) { foreach ($x in $win) { Describe $x }; throw 'Άνοιξε άλλο παράθυρο από αυτό που ξέρω. Δεν απάντησα.' }
  if (-not @([IpWin2]::Kids($d) | Where-Object { (Plain $_.Text) -eq (Plain $name) }).Count) { Describe $d; Back-Out $d; throw 'ΑΚΡΗ: Άνοιξε η τιμή άλλου είδους. Δεν αποθήκευσα.' }
  return $d
}
# Αν άλλαξε γυρίζει κανονικά, αλλιώς σταματά με τον λόγο. Ό,τι δεν ξέρει, δεν το αποθηκεύει.
function Set-Price($w, [int]$procId, $it) {
  $old = [Math]::Round([decimal]$it.Sale, 2); $new = [Math]::Round([decimal]$it.NewSale, 2); $name = [string]$it.Name
  $d = Open-Price $w $procId $name; $kids = [IpWin2]::Kids($d)
  $f = Field $kids 'Νέα Λιανική:'
  if (Same (Num $f.Text) $new) { Back-Out $d; return '' }
  if (-not (Same (Num $f.Text) $old)) { Back-Out $d; throw "ΑΚΡΗ: Η λιανική στο Kiosk Manager είναι $($f.Text) € και όχι $(Dec $old) €. Δεν την άλλαξα." }
  $whole = (Field $kids 'Χονδρική:').Text
  if (-not [IpWin2]::Front($d) -or -not [IpWin2]::Click($f.H, [int](($f.L + $f.R) / 2), [int](($f.T + $f.B) / 2)) -or [IpWin2]::Focus($d) -ne $f.H) { Back-Out $d; throw 'Ο κέρσορας δεν μπήκε στη «Νέα Λιανική». Δεν αποθήκευσα.' }
  # Το πεδίο κρατά τα παλιά ψηφία αν δεν σβηστούν ένα ένα
  [Windows.Forms.SendKeys]::SendWait('{END}{BACKSPACE 12}'); Start-Sleep -Milliseconds 300
  [Windows.Forms.SendKeys]::SendWait($new.ToString('0.00', [Globalization.CultureInfo]::InvariantCulture).Replace('.', ',')); Start-Sleep -Milliseconds 300
  [Windows.Forms.SendKeys]::SendWait('{TAB}'); Start-Sleep -Milliseconds 700
  $kids = [IpWin2]::Kids($d); $got = (Field $kids 'Νέα Λιανική:').Text
  if (-not (Same (Num $got) $new) -or (Field $kids 'Χονδρική:').Text -ne $whole) { Back-Out $d; throw "Έγραψα $(Dec $new) και διάβασα «$got». Δεν αποθήκευσα." }
  $save = @($kids | Where-Object { $_.Cls -like '*.BUTTON.*' -and $_.On -and $_.Text.Trim() -eq 'Καταχώρηση' })
  if ($save.Count -ne 1) { Back-Out $d; throw 'Δεν βρήκα το κουμπί «Καταχώρηση».' }
  $before = Mine $procId; Safe-Press $save[0]
  for ($i = 0; $i -lt 20 -and [IpWin2]::IsWindowVisible($d); $i++) {
    Start-Sleep -Milliseconds 500; $q = Fresh $procId $before
    if ($q.Count) { foreach ($x in $q) { Describe $x }; throw 'Το Kiosk Manager ρώτησε κάτι για την τιμή. Δεν απάντησα.' }
  }
  if ([IpWin2]::IsWindowVisible($d)) { throw 'Το παράθυρο της τιμής δεν έκλεισε μετά την «Καταχώρηση».' }
  Start-Sleep -Seconds 1
  $d = Open-Price $w $procId $name; $after = Num (Field ([IpWin2]::Kids($d)) 'Νέα Λιανική:').Text; Back-Out $d
  if (-not (Same $after $new)) { throw "Μετά την αλλαγή το Kiosk Manager δείχνει $(Dec $after) € αντί για $(Dec $new) €." }
  return ''
}
function Do-Prices($ask) {
  Write-Host 'InvoicePass: αλλάζω τις λιανικές που διάλεξες.' -ForegroundColor Cyan
  Write-Host 'Μην αγγίξεις ποντίκι και πληκτρολόγιο μέχρι να κλείσει αυτό το παράθυρο.'
  $res = @(); $procId = 0; $stop = ''
  try {
    $main = @((Owned '*| *BackOffice*| *Kiosk Manager') | Where-Object { ((([IpWin2]::Text($_)) -split '\|')[0]).Trim() -match $ask.StoreRegex })
    if ($main.Count -ne 1) { throw "Περίμενα ένα ανοιχτό Kiosk Manager του καταστήματος και βρήκα $($main.Count)." }
    $main = $main[0]; $procId = [int][IpWin2]::Pid($main); Close-Catalog $procId
    $other = @([IpWin2]::Tops() | Where-Object { [IpWin2]::Pid($_) -eq $procId -and $_ -ne $main -and [IpWin2]::Text($_) -and [IpWin2]::Get($_).Cls -notlike '*tooltips*' })
    if ($other.Count) { throw "Είναι ανοιχτό κι άλλο παράθυρο: «$([IpWin2]::Text($other[0]))». Κλείσε το και ξαναδοκίμασε." }
    if (-not [IpWin2]::Front($main)) { throw 'Δεν ήρθε μπροστά το Kiosk Manager.' }
    $w = Open-Catalog $main $procId
    foreach ($it in @($ask.Items)) {
      try {
        $null = Set-Price $w $procId $it
        Log "ΑΛΛΑΞΕ: $($it.Name): $(Dec ([decimal]$it.Sale)) -> $(Dec ([decimal]$it.NewSale)) €" 'Green'; $res += @{ Name = [string]$it.Name; Ok = $true; Why = '' }
      } catch {
        $why = $_.Exception.Message -replace '^ΑΚΡΗ: ', ''; Log "ΔΕΝ ΑΛΛΑΞΕ: $($it.Name): $why" 'Yellow'; $res += @{ Name = [string]$it.Name; Ok = $false; Why = $why }
        # Μόνο όσα ξέρει ότι έμειναν ανέγγιχτα τα προσπερνά. Σε οτιδήποτε άλλο σταματά.
        if ($_.Exception.Message -notlike 'ΑΚΡΗ:*') { throw 'Σταμάτησα εδώ, τα υπόλοιπα δεν τα άγγιξα.' }
      }
    }
    Close-Catalog $procId
  } catch { $stop = $_.Exception.Message; Log "ΣΤΑΜΑΤΗΣΕ: $stop" 'Red' }
  Log "ΑΛΛΑΞΑΝ: $(@($res | Where-Object { $_.Ok }).Count) από $(@($ask.Items).Count)"
  [IO.File]::WriteAllText($SumFile, (@{ items = @($res); stop = $stop; log = [IO.File]::ReadAllText($OutFile) } | ConvertTo-Json -Depth 4), (New-Object Text.UTF8Encoding $false))
}

# --- Νέο είδος (-Create): μόνο όσα ενέκρινε ο χρήστης, με τα στοιχεία που είδε. Ό,τι δεν μπει ακριβώς όπως πρέπει, βγαίνει με «Επιστροφή» χωρίς να αποθηκευτεί. ---
# Η λίστα δεξιά από μια ετικέτα
function Combo($kids, [string]$label) {
  $lab = @($kids | Where-Object { $_.Text.Trim() -eq $label -and ($_.Cls -like '*STATIC*' -or $_.Cls -like '*.BUTTON.*') }); if ($lab.Count -ne 1) { throw "ΑΚΥΡΟ: Δεν βρήκα την ετικέτα «$label» (βρήκα $($lab.Count))." }
  $mid = ($lab[0].T + $lab[0].B) / 2
  $c = @($kids | Where-Object { $_.Cls -like '*COMBOBOX*' -and $_.T -le $mid -and $_.B -ge $mid -and $_.L -ge ($lab[0].R - 12) } | Sort-Object L); if (-not $c.Count) { throw "ΑΚΥΡΟ: Δεν βρήκα λίστα δεξιά από το «$label»." }
  return $c[0]
}
# Ποια επιλογή της λίστας είναι αυτή που θέλω. -1 αν δεν υπάρχει ή αν ταιριάζουν δύο.
function Option-Index($options, [string]$want) {
  $hit = @(); for ($i = 0; $i -lt @($options).Count; $i++) { if ((Plain ([string]@($options)[$i])) -eq (Plain $want)) { $hit += $i } }
  if ($hit.Count -eq 1) { return $hit[0] }; return -1
}
# Το τμήμα ΦΠΑ με αυτόν τον συντελεστή: ακριβώς ο αριθμός, όχι κομμάτι άλλου
function Vat-Index($options, [decimal]$rate) {
  $hit = @(); for ($i = 0; $i -lt @($options).Count; $i++) {
    $nums = @([regex]::Matches([string]@($options)[$i], '\d+(?:[.,]\d+)?') | ForEach-Object { [decimal]::Parse($_.Value.Replace(',', '.'), [Globalization.CultureInfo]::InvariantCulture) })
    $pct = @([regex]::Matches([string]@($options)[$i], '(\d+(?:[.,]\d+)?)\s*%') | ForEach-Object { [decimal]::Parse($_.Groups[1].Value.Replace(',', '.'), [Globalization.CultureInfo]::InvariantCulture) })
    if ($pct.Count) { $nums = $pct }; if ($nums -contains $rate) { $hit += $i }
  }
  if ($hit.Count -eq 1) { return $hit[0] }; return -1
}
# Διαλέγει με το πληκτρολόγιο, όπως ο χρήστης, και ελέγχει ότι γράφει αυτό που ήθελε
function Pick-Option($win, [string]$label, [scriptblock]$which, [string]$what) {
  $c = Combo ([IpWin2]::Kids($win)) $label; $opt = @([IpWin2]::Options($c.H)); $n = & $which $opt
  if ($n -lt 0) { throw "ΑΚΥΡΟ: Στο «$label» δεν βρήκα μία επιλογή για «$what». Έχει $($opt.Count): $((@($opt | Select-Object -First 40)) -join ' | ')" }
  if ([IpWin2]::Chosen($c.H) -eq $n) { return [string]$opt[$n] }
  if (-not [IpWin2]::Front($win)) { throw 'ΑΚΥΡΟ: Δεν ήρθε μπροστά το «Νέο είδος».' }
  if (-not [IpWin2]::ClickPid([IpWin2]::Pid($win), [int]($c.R - 8), [int](($c.T + $c.B) / 2))) { throw "ΑΚΥΡΟ: Κάτι είναι πάνω από το «$label»." }
  Start-Sleep -Milliseconds 400
  [Windows.Forms.SendKeys]::SendWait('{HOME}'); Start-Sleep -Milliseconds 120
  for ($left = $n - [Math]::Max(0, [IpWin2]::Chosen($c.H)); $left -gt 0; $left -= 20) { [Windows.Forms.SendKeys]::SendWait("{DOWN $([Math]::Min(20, $left))}"); Start-Sleep -Milliseconds 80 }
  if ([IpWin2]::Dropped($c.H)) { [Windows.Forms.SendKeys]::SendWait('{ENTER}') }; Start-Sleep -Milliseconds 700
  if ([IpWin2]::Chosen($c.H) -ne $n) { throw "ΑΚΥΡΟ: Στο «$label» διάλεξα «$what» και έμεινε «$([IpWin2]::Text($c.H))»." }
  return [string]$opt[$n]
}
# Το κουμπί με τα δύο βελάκια, που φτιάχνει barcode του Kiosk Manager: το πιο φαρδύ κουμπί χωρίς κείμενο δεξιά από το Barcode
function Shuffle-Button($kids) {
  $f = Field $kids 'Barcode:'; $mid = ($f.T + $f.B) / 2
  $b = @($kids | Where-Object { $_.Cls -like '*.BUTTON.*' -and $_.On -and -not $_.Text.Trim() -and $_.L -ge ($f.R - 4) -and $_.T -le $mid -and $_.B -ge $mid } | Sort-Object { $_.R - $_.L } -Descending)
  if (-not $b.Count -or ($b.Count -gt 1 -and ($b[0].R - $b[0].L) -lt 1.25 * ($b[1].R - $b[1].L))) { return $null }
  return $b[0]
}
function Type-Money($win, [string]$label, [decimal]$v) {
  $f = Field ([IpWin2]::Kids($win)) $label; $t = Dec $v
  if (-not [IpWin2]::Front($win) -or -not [IpWin2]::Click($f.H, [int](($f.L + $f.R) / 2), [int](($f.T + $f.B) / 2)) -or [IpWin2]::Focus($win) -ne $f.H) { throw "ΑΚΥΡΟ: Ο κέρσορας δεν μπήκε στο «$label»." }
  [Windows.Forms.SendKeys]::SendWait('{END}{BACKSPACE 14}'); Start-Sleep -Milliseconds 250; [Windows.Forms.SendKeys]::SendWait($t); Start-Sleep -Milliseconds 300; [Windows.Forms.SendKeys]::SendWait('{TAB}'); Start-Sleep -Milliseconds 600
  Check-Money $win $label $v
}
function Check-Money($win, [string]$label, [decimal]$v) {
  $got = (Field ([IpWin2]::Kids($win)) $label).Text; $n = Num $got
  if ($null -eq $n -or [Math]::Abs($n - $v) -ge [decimal]0.006) { throw "ΑΚΥΡΟ: Στο «$label» έγραψα $(Dec $v) και διάβασα «$got»." }
}
function New-ItemWindow($main, [int]$procId) {
  $b = @([IpWin2]::Kids($main) | Where-Object { $_.Text.Trim() -eq 'Νέο είδος' -and $_.On }); if (-not [IpWin2]::Front($main)) { throw 'Δεν ήρθε μπροστά το Kiosk Manager.' }
  if ($b.Count -eq 1) { if (-not [IpWin2]::ClickPid([uint32]$procId, [int](($b[0].L + $b[0].R) / 2), [int](($b[0].T + $b[0].B) / 2))) { throw 'Κάτι είναι πάνω από το «Νέο είδος».' } }
  else {
    $u = @($AE::FromHandle($main).FindAll($TS::Descendants, (Cond ($AE::NameProperty) 'Νέο είδος'))); if ($u.Count -ne 1) { throw "Δεν βρήκα το κουμπί «Νέο είδος» (βρήκα $($b.Count) και $($u.Count))." }
    Click-Element $main $u[0]
  }
  $w = Wait-Window "$StoreName*| *Νέο είδος" $procId; if (-not [IpWin2]::Front($w)) { throw 'Δεν ήρθε μπροστά το «Νέο είδος».' }; return $w
}
# Βγαίνει χωρίς να αποθηκεύσει. Αν ρωτήσει κάτι, το γράφει στην αναφορά και σταματά.
function Leave-New($w, [int]$procId) {
  if (-not [IpWin2]::IsWindowVisible($w)) { return }
  if ([IpWin2]::GetForegroundWindow() -ne $w) { $null = [IpWin2]::Front($w) }
  $b = @([IpWin2]::Kids($w) | Where-Object { $_.Cls -like '*.BUTTON.*' -and $_.On -and $_.Text.Trim() -eq 'Επιστροφή' }); if ($b.Count -ne 1) { throw 'Δεν βρήκα την «Επιστροφή» στο «Νέο είδος».' }
  $before = Mine $procId; Safe-Press $b[0]
  for ($i = 0; $i -lt 14 -and [IpWin2]::IsWindowVisible($w); $i++) { Start-Sleep -Milliseconds 400; $q = Fresh $procId $before; if ($q.Count) { foreach ($x in $q) { Describe $x }; throw 'Το «Νέο είδος» ρώτησε κάτι καθώς έκλεινε. Δεν απάντησα.' } }
  if ([IpWin2]::IsWindowVisible($w)) { throw 'Το «Νέο είδος» δεν έκλεισε.' }
}
# Πόσες κάρτες έχουν ακριβώς αυτό το όνομα στον Τιμοκατάλογο, και με ποια λιανική
function Named($w, [int]$procId, [string]$name) {
  $null = Load-List $w $procId $name; $out = @()
  if ($PriceWin) { $k = [IpWin2]::Kids($PriceWin); if (@($k | Where-Object { (Plain $_.Text) -eq (Plain $name) }).Count) { $out += (Num (Field $k 'Νέα Λιανική:').Text) }; Back-Out $PriceWin; return , $out }
  $big = Big-List $w
  if ($big.El) { foreach ($row in $big.El.FindAll($TS::Children, $IsItem)) { if ($row.Current.AutomationId -eq '-1') { continue }; $c = Cells $row; if ((Plain "$($c['Περιγραφή'])") -eq (Plain $name)) { $out += (Num "$($c[$SaleCol])") } } }
  return , $out
}
function Add-Item($main, [int]$procId, $it) {
  $w = New-ItemWindow $main $procId; $saved = $false
  try {
    $kids = [IpWin2]::Kids($w)
    if (-not @($kids | Where-Object { $_.Text -like '*Καταχώρηση νέου είδους*' }).Count) { throw 'ΑΚΥΡΟ: Δεν είναι το παράθυρο που ξέρω.' }
    if ((Field $kids 'Περιγραφή:').Text.Trim()) { throw 'ΑΚΥΡΟ: Το «Νέο είδος» δεν άνοιξε άδειο.' }
    # Barcode: αυτό που έδωσε ο χρήστης, αλλιώς το φτιάχνει το Kiosk Manager
    if ($it.Barcode) { Type-In $w (Field $kids 'Barcode:') ([string]$it.Barcode) '{TAB}' }
    else {
      $sh = Shuffle-Button $kids; if (-not $sh) { throw 'ΑΚΥΡΟ: Δεν είμαι σίγουρος ποιο κουμπί φτιάχνει barcode.' }; $before = Mine $procId; Safe-Press $sh
      for ($i = 0; $i -lt 16 -and -not (Field ([IpWin2]::Kids($w)) 'Barcode:').Text.Trim(); $i++) { Start-Sleep -Milliseconds 400; $q = Fresh $procId $before; if ($q.Count) { foreach ($x in $q) { Describe $x }; throw 'Το κουμπί του barcode ρώτησε κάτι. Δεν απάντησα.' } }
    }
    $bar = (Field ([IpWin2]::Kids($w)) 'Barcode:').Text.Trim(); if ($bar -notmatch '^[0-9A-Za-z-]{3,40}$' -or ($it.Barcode -and $bar -ne [string]$it.Barcode)) { throw "ΑΚΥΡΟ: Το barcode έμεινε «$bar»." }
    Type-In $w (Field ([IpWin2]::Kids($w)) 'Περιγραφή:') ([string]$it.Name) '{TAB}'
    $cat = [string]$it.Category; $sub = [string]$it.Sub; $rate = [decimal]$it.Vat
    $null = Pick-Option $w 'Κατηγορία:' { param($o) Option-Index $o $cat } $cat
    $null = Pick-Option $w 'Υποκατηγορία:' { param($o) Option-Index $o $sub } $sub
    $vt = Pick-Option $w 'Τμήμα ΦΠΑ:' { param($o) Vat-Index $o $rate } "$(Dec $rate)%"
    # Ο προμηθευτής βοηθά, αλλά δεν σταματά το είδος αν δεν βρεθεί με σιγουριά
    $sup = [string]$it.Supplier; $supDone = 'κενός'
    if ($sup) { try { $supDone = Pick-Option $w 'Προμηθευτής:' { param($o) Option-Index $o $sup } $sup } catch { Log "   Προμηθευτής: $($_.Exception.Message -replace '^ΑΚΥΡΟ: ', '')" 'Yellow' } }
    if ($it.Code) { Type-In $w (Field ([IpWin2]::Kids($w)) 'ΚΩΔ. τιμολογίου:') ([string]$it.Code) '{TAB}' }
    Type-Money $w 'Τιμή αγοράς:' ([Math]::Round([decimal]$it.Cost, 4)); Type-Money $w 'Τιμή λιανικής:' ([decimal]$it.Sale); if ($it.Staff) { Type-Money $w 'τιμή προσωπικού:' ([decimal]$it.Staff) }
    # Τελευταίος έλεγχος όλων μαζί: το Kiosk Manager αλλάζει μόνο του πεδία όσο γράφεις
    $kids = [IpWin2]::Kids($w)
    if ((Field $kids 'Περιγραφή:').Text.Trim() -ne ([string]$it.Name).Trim() -or (Field $kids 'Barcode:').Text.Trim() -ne $bar) { throw 'ΑΚΥΡΟ: Άλλαξε η περιγραφή ή το barcode.' }
    foreach ($p in @(@('Κατηγορία:', $cat), @('Υποκατηγορία:', $sub), @('Τμήμα ΦΠΑ:', $vt))) { $c = Combo $kids $p[0]; $o = @([IpWin2]::Options($c.H)); $n = [IpWin2]::Chosen($c.H); if ($n -lt 0 -or (Plain ([string]$o[$n])) -ne (Plain $p[1])) { throw "ΑΚΥΡΟ: Άλλαξε το «$($p[0])»." } }
    Check-Money $w 'Τιμή αγοράς:' ([Math]::Round([decimal]$it.Cost, 4)); Check-Money $w 'Τιμή λιανικής:' ([decimal]$it.Sale); if ($it.Staff) { Check-Money $w 'τιμή προσωπικού:' ([decimal]$it.Staff) }
    $save = @($kids | Where-Object { $_.Cls -like '*.BUTTON.*' -and $_.On -and $_.Text.Trim() -eq 'Καταχώρηση' }); if ($save.Count -ne 1) { throw 'ΑΚΥΡΟ: Δεν βρήκα το κουμπί «Καταχώρηση».' }
    $before = Mine $procId; $saved = $true; Safe-Press $save[0]
    for ($i = 0; $i -lt 24; $i++) {
      Start-Sleep -Milliseconds 500; if (-not [IpWin2]::IsWindowVisible($w)) { break }
      $q = Fresh $procId $before
      if ($q.Count) {
        $k = [IpWin2]::Kids($q[0]); $txt = (@($k | ForEach-Object { $_.Text }) -join ' ') -replace '\s+', ' '; $okb = @($k | Where-Object { $_.Cls -like '*BUTTON*' -and $_.Text.Trim() })
        foreach ($x in $q) { Describe $x }
        # Μήνυμα με ένα μόνο κουμπί: το κλείνει. Αν ζητά επιλογή, σταματά.
        if ($q.Count -eq 1 -and $okb.Count -eq 1) { Safe-Press $okb[0]; Start-Sleep -Milliseconds 900; if ($txt -notmatch '(επιτυχ|ολοκληρώθηκε|καταχωρήθηκε|αποθηκεύτηκε)' -or $txt -match '\bδεν\b') { $saved = $false; throw "ΑΚΥΡΟ: Το Kiosk Manager είπε: $($txt.Trim())" } } else { throw 'Η «Καταχώρηση» ρώτησε κάτι. Δεν απάντησα.' }
      } elseif ($i -ge 6 -and -not (Field ([IpWin2]::Kids($w)) 'Περιγραφή:').Text.Trim()) { break }
    }
    Leave-New $w $procId
    return @{ Barcode = $bar; Supplier = $supDone }
  } catch {
    $why = $_.Exception.Message
    # Δεν πατήθηκε «Καταχώρηση» και δεν περιμένει ερώτηση: βγαίνει χωρίς αποθήκευση και πάει στο επόμενο
    if (-not $saved -and $why -notlike '*ρώτησε κάτι*') { Describe $w; Leave-New $w $procId; throw "ΑΚΥΡΟ: $($why -replace '^ΑΚΥΡΟ: ', '')" }
    throw $why
  }
}
function Do-Create($ask) {
  Write-Host 'InvoicePass: ανοίγω τα νέα είδη που ενέκρινες.' -ForegroundColor Cyan
  Write-Host 'Μην αγγίξεις ποντίκι και πληκτρολόγιο μέχρι να κλείσει αυτό το παράθυρο.'
  $res = @(); $procId = 0; $stop = ''
  try {
    $main = @((Owned '*| *BackOffice*| *Kiosk Manager') | Where-Object { ((([IpWin2]::Text($_)) -split '\|')[0]).Trim() -match $ask.StoreRegex })
    if ($main.Count -ne 1) { throw "Περίμενα ένα ανοιχτό Kiosk Manager του καταστήματος και βρήκα $($main.Count)." }
    $main = $main[0]; $StoreName = ((([IpWin2]::Text($main)) -split '\|')[0]).Trim(); $procId = [int][IpWin2]::Pid($main); Close-Catalog $procId
    $other = @([IpWin2]::Tops() | Where-Object { [IpWin2]::Pid($_) -eq $procId -and $_ -ne $main -and [IpWin2]::Text($_) -and [IpWin2]::Get($_).Cls -notlike '*tooltips*' })
    if ($other.Count) { throw "Είναι ανοιχτό κι άλλο παράθυρο: «$([IpWin2]::Text($other[0]))». Κλείσε το και ξαναδοκίμασε." }
    foreach ($it in @($ask.Items)) {
      $name = [string]$it.Name
      try {
        $w = Open-Catalog $main $procId; $have = Named $w $procId $name; Close-Catalog $procId
        if ($have.Count) { throw "ΑΚΥΡΟ: Υπάρχει ήδη κάρτα με αυτό το όνομα." }
        $r = Add-Item $main $procId $it
        # Επιβεβαίωση: η κάρτα υπάρχει, μία φορά, με τη λιανική που ζητήθηκε
        $w = Open-Catalog $main $procId; $have = Named $w $procId $name; Close-Catalog $procId
        if ($have.Count -ne 1) { throw "Μετά την «Καταχώρηση» βρήκα $($have.Count) κάρτες με αυτό το όνομα." }
        $note = ''; if (-not (Same $have[0] ([decimal]$it.Sale))) { $note = "η λιανική δείχνει $($have[0]) αντί για $(Dec ([decimal]$it.Sale))"; Log "   ΠΡΟΣΟΧΗ: $note" 'Yellow' }
        Log "ΑΝΟΙΞΕ: $name | barcode $($r.Barcode) | $($it.Category) / $($it.Sub) | λιανική $(Dec ([decimal]$it.Sale)) € | προμηθευτής $($r.Supplier)" 'Green'; $res += @{ Name = $name; Ok = $true; Barcode = [string]$r.Barcode; Why = $note }
      } catch {
        $why = $_.Exception.Message -replace '^ΑΚΥΡΟ: ', ''; Log "ΔΕΝ ΑΝΟΙΞΕ: $($name): $why" 'Yellow'; $res += @{ Name = $name; Ok = $false; Barcode = ''; Why = $why }
        if ($_.Exception.Message -notlike 'ΑΚΥΡΟ:*') { throw 'Σταμάτησα εδώ, τα υπόλοιπα δεν τα άγγιξα.' }
      }
    }
  } catch { $stop = $_.Exception.Message; Log "ΣΤΑΜΑΤΗΣΕ: $stop" 'Red' }
  Log "ΑΝΟΙΞΑΝ: $(@($res | Where-Object { $_.Ok }).Count) από $(@($ask.Items).Count)"
  [IO.File]::WriteAllText($SumFile, (@{ items = @($res); stop = $stop; log = [IO.File]::ReadAllText($OutFile) } | ConvertTo-Json -Depth 4), (New-Object Text.UTF8Encoding $false))
}

if ($env:IP_FUNCTIONS_ONLY) { return }
if ($Create) {
  [IO.File]::WriteAllText($OutFile, "InvoicePass, νέα είδη, $(Get-Date -Format 'dd/MM/yyyy HH:mm')`r`n", (New-Object Text.UTF8Encoding $true))
  Do-Create ([IO.File]::ReadAllText((Join-Path $Base $File)) | ConvertFrom-Json)
  return
}
if ($Prices) {
  [IO.File]::WriteAllText($OutFile, "InvoicePass, αλλαγή τιμών, $(Get-Date -Format 'dd/MM/yyyy HH:mm')`r`n", (New-Object Text.UTF8Encoding $true))
  Do-Prices ([IO.File]::ReadAllText((Join-Path $Base $File)) | ConvertFrom-Json)
  return
}
if ($ReadOnly) {
  [IO.File]::WriteAllText($OutFile, "InvoicePass, διάβασμα, $(Get-Date -Format 'dd/MM/yyyy HH:mm')`r`n", (New-Object Text.UTF8Encoding $true))
  Do-Read ([IO.File]::ReadAllText((Join-Path $Base $File)) | ConvertFrom-Json)
  return
}
$Batch = [IO.File]::ReadAllText((Join-Path $Base $File)) | ConvertFrom-Json
$Invoices = @($Batch.Invoices)
[IO.File]::WriteAllText($OutFile, "InvoicePass, $($Batch.Store), $(Get-Date -Format 'dd/MM/yyyy HH:mm')`r`n", (New-Object Text.UTF8Encoding $true))
Write-Host ''
Write-Host "InvoicePass, $($Batch.Store). Θα περαστούν $($Invoices.Count) τιμολόγια, ΧΩΡΙΣ πληρωμή:" -ForegroundColor Cyan
foreach ($v in $Invoices) { Write-Host "   $($v.Label) $($v.Number) ($($v.Date)): $(@($v.Lines).Count) είδη, $(Dec ([decimal]$v.Gross)) €" }
Write-Host 'Μην αγγίξεις ποντίκι και πληκτρολόγιο μέχρι να γράψει «Τέλος».'
if (-not $Auto) { $null = Read-Host 'Να περαστούν; Πάτα Enter για Ναι. Αλλιώς κλείσε αυτό το παράθυρο' }
$sw = [Diagnostics.Stopwatch]::StartNew(); $opened = @(); $done = @(); $resumed = $null; $aside = @(); $warn = @(); $twins = @(); $rises = [ordered]@{}; $dearer = [ordered]@{}; $wrote = @(); $vats = @(); $vatGap = [decimal]0; $already = 0
try {
  $all = Owned '*| *BackOffice*| *Kiosk Manager'
  $main = @($all | Where-Object { ((([IpWin2]::Text($_)) -split '\|')[0]).Trim() -match $Batch.StoreRegex })
  if ($main.Count -ne 1) { throw "Περίμενα ένα ανοιχτό Kiosk Manager για το κατάστημα «$($Batch.Store)» και βρήκα $($main.Count)." }
  $main = $main[0]; $StoreName = ((([IpWin2]::Text($main)) -split '\|')[0]).Trim(); $procId = [int][IpWin2]::Pid($main); Close-Catalog $procId
  $other = @([IpWin2]::Tops() | Where-Object { [IpWin2]::Pid($_) -eq $procId -and $_ -ne $main -and [IpWin2]::Text($_) -and [IpWin2]::Get($_).Cls -notlike '*tooltips*' })
  # Οι Παραγγελίες που άνοιξε για να συνεχίσει ένα πρόχειρο: αν είναι μόνες τους κλείνουν, αλλιώς κλείνουν μαζί με το πρόχειρο
  $ord = @(Owned "$StoreName*| *Αγορές" $procId | ForEach-Object { $_ })
  if ($ord.Count -and $other.Count -eq $ord.Count) { Close-Orders $procId; $other = @() } else { $other = @($other | Where-Object { $ord -notcontains $_ }) }
  # Αν έμεινε ανοιχτή η γνωστή ερώτηση για την τιμή, απαντά «Ναι» (η γραμμή δεν αποθηκεύεται με αυτό)
  $pq = @($other | Where-Object { Price-Question ([IpWin2]::Kids($_)) })
  if ($pq.Count -eq 1 -and $other.Count -eq 2) { Yes-Price $pq[0]; Start-Sleep -Seconds 1; $other = @($other | Where-Object { $_ -ne $pq[0] }) }
  # Αν έμεινε ανοιχτό και το παράθυρο τιμολόγησης, συνεχίζει από εκεί (ξαναελέγχει προμηθευτή, αριθμό, ημερομηνία, ποσά, πληρωμή)
  $dl = Get-Dialog $procId
  if ($dl.Count -eq 1 -and $other.Count -eq 2) { $other = @($other | Where-Object { $_ -ne $dl[0] }) }
  # Πρόχειρο που έμεινε ανοιχτό από προηγούμενη φορά: αν είναι τιμολόγιο αυτής της λίστας, το τελειώνει πρώτα
  if ($other.Count -eq 1) {
    $all1 = @([IpWin2]::Kids($other[0]) | ForEach-Object { $_.Text })
    $ot = @($all1 | Where-Object { $_ -like '*αριθμό τιμολογίου*' })
    $kmName = Form-Supplier $all1
    $v = @($Invoices | Where-Object { $n = $_.Number; $kmName -and @($ot | Where-Object { $_ -match "αριθμό τιμολογίου $n(?!\d)" }).Count -and (Name-Fits $kmName $_.Label) })
    if ($v.Count -eq 1) {
      $v = $v[0]; $InvoiceNo = $v.Number; $InvoiceDate = $v.Date; $Lines = @($v.Lines); $Supplier = $kmName
      $Net = [decimal]$v.Net; $Vat = [decimal]$v.Vat; $Gross = [decimal]$v.Gross
      Log "== $Supplier $InvoiceNo ($InvoiceDate), $(Dec $Gross) €" 'Cyan'
      $resumed = $v; $resumedOk = $true
      try { Enter-Invoice $main $procId @{ Code = ''; Name = $Supplier } }
      catch { if ($_.Exception.Message -notlike 'ΑΚΡΗ:*') { throw }; $resumedOk = $false; Set-Aside $main $procId $_.Exception.Message }
      $other = @()
    }
  }
  # Άδεια νέα φόρμα που έμεινε από διακοπή (χωρίς αριθμό τιμολογίου, δεν έχει ανοίξει πρόχειρο): την κλείνει με «Επιστροφή»
  if ($other.Count -eq 1 -and (Empty-Form $other[0])) {
    $b = @([IpWin2]::Kids($other[0]) | Where-Object { $_.Cls -like '*.BUTTON.*' -and $_.On -and $_.Text.Trim() -eq 'Επιστροφή' })
    if ($b.Count -eq 1) { Log 'Κλείνω την άδεια φόρμα που είχε μείνει.'; Safe-Press $b[0]; Start-Sleep -Seconds 3; if (-not [IpWin2]::IsWindowVisible($other[0])) { $other = @() } }
  }
  if ($other.Count) { throw "Είναι ανοιχτό κι άλλο παράθυρο του καταστήματος: «$([IpWin2]::Text($other[0]))». Κλείσε το και ξανατρέξε με." }
  # Αν είναι ελαχιστοποιημένο, το ανοίγει και περιμένει να εμφανιστούν τα κουμπιά
  if (-not [IpWin2]::Front($main)) { throw 'Δεν ήρθε μπροστά το Kiosk Manager του καταστήματος.' }
  for ($i = 0; $i -lt 20; $i++) {
    if (@($AE::FromHandle($main).FindAll($TS::Descendants, (Cond ($AE::NameProperty) 'Προμηθευτές')) | Where-Object { $_.Current.AutomationId -like '*UltraToolbar1*' }).Count) { break }
    Start-Sleep -Milliseconds 500
  }
  $state = Load-State $main $procId
  if ($resumed -and $resumedOk) { $done += @{ Number = $resumed.Number; Code = (Find-Supplier $state $resumed).Code } }
  foreach ($v in $Invoices) {
    if ($resumed -and $v.Number -eq $resumed.Number -and $v.Afm -eq $resumed.Afm) { continue }
    $InvoiceNo = $v.Number; $InvoiceDate = $v.Date; $Lines = @($v.Lines); $Mark = [string]$v.Mark
    $Net = [decimal]$v.Net; $Vat = [decimal]$v.Vat; $Gross = [decimal]$v.Gross
    try { $s1 = Find-Supplier $state $v } catch { $aside += "$($v.Label) $($v.Number) ($($v.Date)): $($_.Exception.Message -replace '^ΑΚΡΗ: ', '')"; Log "ΣΤΗΝ ΑΚΡΗ: $($aside[-1])" 'Yellow'; continue }
    $Supplier = $s1.Name
    Log ''; Log "== $Supplier $InvoiceNo ($InvoiceDate), $(Dec $Gross) €" 'Cyan'
    $dup = Check-Duplicate $state $s1
    $s1.Draft = ($dup -eq 'σε πρόχειρο')
    if ($dup -and -not $s1.Draft) { Log "ΥΠΑΡΧΕΙ ΗΔΗ $dup. Δεν το ξαναπερνάω." 'Yellow'; $already++; continue }
    try { Enter-Invoice $main $procId $s1 }
    catch {
      if ($_.Exception.Message -notlike 'ΑΚΡΗ:*') { throw }
      Set-Aside $main $procId $_.Exception.Message
      continue
    }
    Log "ΟΚ $($done.Count + 1): $Supplier $InvoiceNo" 'Green'
    $done += @{ Number = $InvoiceNo; Code = $s1.Code }
  }
} catch {
  Log "ΣΤΑΜΑΤΗΣΕ: $($_.Exception.Message) (γραμμή $($_.InvocationInfo.ScriptLineNumber))" 'Red'
  Log 'Δεν συνέχισα στα επόμενα. Άφησε το Kiosk Manager όπως είναι.' 'Yellow'
  foreach ($h in $opened) { [IpWin2]::Shut($h) }
}
if ($done.Count) {
  $busy = @([IpWin2]::Tops() | Where-Object { [IpWin2]::Pid($_) -eq $procId -and $_ -ne $main -and [IpWin2]::Text($_) -and [IpWin2]::Get($_).Cls -notlike '*tooltips*' })
  if (-not $busy.Count) { try { Verify $main $procId $done } catch { Log "Ο τελικός έλεγχος δεν έγινε: $($_.Exception.Message)" 'Yellow' } }
}
$warn = @($warn | Select-Object -Unique)
if ($wrote.Count) { Log ''; Log "ΚΩΔΙΚΟΙ ΠΡΟΜΗΘΕΥΤΗ ΠΟΥ ΕΓΡΑΨΑ: $($wrote.Count)" 'Green'; foreach ($x in $wrote) { Log "   $x" } }
$twins = @($twins | Select-Object -Unique); if ($twins.Count) { Log ''; Log "ΔΙΠΛΕΣ ΚΑΡΤΕΣ ΜΕ ΙΔΙΟ BARCODE: $($twins.Count)" 'Yellow'; foreach ($x in $twins) { Log "   $x" } }
if ($warn.Count) { Log ''; Log "ΚΩΔΙΚΟΙ ΠΡΟΜΗΘΕΥΤΗ ΠΟΥ ΔΕΝ ΓΡΑΦΤΗΚΑΝ: $($warn.Count)" 'Yellow'; foreach ($x in $warn) { Log "   $x" } }
if ($rises.Count) { Log ''; Log "ΑΚΡΙΒΥΝΑΝ, ΕΛΕΓΞΕ ΤΗ ΛΙΑΝΙΚΗ: $($rises.Count)" 'Yellow'; foreach ($x in $rises.Values) { Log "   $x" } }
if ($vats.Count) { Log ''; Log "ΑΛΛΟΣ ΦΠΑ ΣΤΗΝ ΚΑΡΤΑ: $($vats.Count)" 'Yellow'; foreach ($x in $vats) { Log "   $x" } }
if ($aside.Count) { Log ''; Log "ΣΤΗΝ ΑΚΡΗ: $($aside.Count)" 'Yellow'; foreach ($x in $aside) { Log "   $x" } }
Log ''; Log "ΠΕΡΑΣΤΗΚΑΝ: $($done.Count) από $($Invoices.Count). Χρόνος: $([int]$sw.Elapsed.TotalSeconds) δευτερόλεπτα"
if ($Auto) {
  [IO.File]::WriteAllText($SumFile, (@{ done = $done.Count + $already; entered = $done.Count; total = $Invoices.Count; rises = @($rises.Values); prices = @($dearer.Values); aside = @($aside); vats = @($vats) } | ConvertTo-Json -Depth 4), (New-Object Text.UTF8Encoding $false))
  Start-Sleep -Seconds 2
  return
}
if ($rises.Count) {
  $msg = (@($rises.Values | Select-Object -First 15) -join "`r`n`r`n"); if ($rises.Count -gt 15) { $msg += "`r`n`r`nκαι άλλα $($rises.Count - 15). Όλα είναι στο αρχείο $([IO.Path]::GetFileName($OutFile))." }
  $top = New-Object Windows.Forms.Form; $top.TopMost = $true; $top.ShowInTaskbar = $false; $top.FormBorderStyle = 'None'; $top.StartPosition = 'CenterScreen'; $top.Size = New-Object Drawing.Size 1, 1
  $top.Show(); $top.Activate(); $null = [IpWin2]::Front($top.Handle)
  $null = [Windows.Forms.MessageBox]::Show($top, $msg, "Ακρίβυναν $($rises.Count) είδη. Έλεγξε τη λιανική", 'OK', 'Warning')
  $top.Close()
}
Write-Host 'Τέλος. Γράψε «τέλος» στη συνομιλία.' -ForegroundColor Cyan
$null = Read-Host 'Πάτα Enter για κλείσιμο'
