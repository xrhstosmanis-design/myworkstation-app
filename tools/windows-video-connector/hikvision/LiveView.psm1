# Live pictures of the cameras that see movement, only for a browser on this PC.
# Listens on 127.0.0.1, reads snapshots from the recorder, keeps the last one in memory, writes nothing to disk.
Set-StrictMode -Version 2
# Without -Force: a forced import here would take the recorder functions away from the camera program.
Import-Module (Join-Path $PSScriptRoot 'HikvisionRecorder.psm1')
$script:ShowSeconds=15
$script:MaxCameras=9
$script:FrameMilliseconds=250
$script:ViewerSeconds=5

function New-LiveState([int]$Port=17862,[string]$Origin='https://myworkstation-app.onrender.com') {
  $table={[hashtable]::Synchronized(@{})}
  return [hashtable]::Synchronized(@{Port=$Port;Origin=$Origin;Key='';State='STARTING';Cameras=@();Names=(& $table);Active=(& $table);Frames=(& $table);Busy=(& $table);Failed=(& $table);ViewerAt=[DateTime]::MinValue;PausedUntil=[DateTime]::MinValue;LoginOk=$false;PictureMs=0;Stop=$false})
}
function Get-LiveCameras([hashtable]$Live) {
  # Cameras with movement in the last seconds. The order is fixed, so that the pictures do not change place.
  $now=[DateTime]::UtcNow; $recent=@()
  foreach ($key in @($Live.Cameras)) {
    $at=$Live.Active[[string]$key]
    if ($at -and ($now-$at).TotalSeconds -le $script:ShowSeconds) { $recent+=[PSCustomObject]@{Key=[string]$key;At=$at} }
  }
  return @($recent|Sort-Object At -Descending|Select-Object -First $script:MaxCameras|Sort-Object {[int]$_.Key}|ForEach-Object{$_.Key})
}
function Select-LiveCamera([hashtable]$Live) {
  # Gives one worker the camera with the oldest picture and keeps the others away from it.
  [Threading.Monitor]::Enter($Live.Busy.SyncRoot)
  try {
    $now=[DateTime]::UtcNow; $best=$null; $bestAt=[DateTime]::MaxValue
    foreach ($key in @(Get-LiveCameras $Live)) {
      if ($Live.Busy[$key]) { continue }
      $failed=$Live.Failed[$key]; if ($failed -and ($now-$failed).TotalSeconds -lt 3) { continue }
      $frame=$Live.Frames[$key]; $at=if ($frame) { $frame.Started } else { [DateTime]::MinValue }
      if (($now-$at).TotalMilliseconds -ge $script:FrameMilliseconds -and $at -lt $bestAt) { $best=$key; $bestAt=$at }
    }
    if ($best) { $Live.Busy[$best]=$true }
    return $best
  } finally { [Threading.Monitor]::Exit($Live.Busy.SyncRoot) }
}
function Invoke-LiveWorker([hashtable]$Context,[hashtable]$Live,[int]$Index) {
  while (!$Live.Stop) {
    $now=[DateTime]::UtcNow
    # Without an open screen the recorder is not asked for anything.
    if ($now -lt $Live.PausedUntil -or ($now-$Live.ViewerAt).TotalSeconds -gt $script:ViewerSeconds) { Start-Sleep -Milliseconds 250; continue }
    # The first worker proves the login. A wrong password must not be tried by all of them.
    if ($Index -gt 0 -and !$Live.LoginOk) { Start-Sleep -Milliseconds 100; continue }
    $key=Select-LiveCamera $Live
    if (!$key) { Start-Sleep -Milliseconds 50; continue }
    try {
      $watch=[Diagnostics.Stopwatch]::StartNew()
      $bytes=Get-HikvisionSnapshot $Context ([int]$key)
      if ($bytes.Length -gt 4MB) { throw 'PICTURE_TOO_LARGE' }
      $previous=$Live.Frames[$key]
      $Live.Frames[$key]=@{Bytes=$bytes;Started=$now;At=[DateTime]::UtcNow;Number=$(if ($previous) { $previous.Number+1 } else { 1 })}
      $Live.LoginOk=$true; $Live.PictureMs=[int]$watch.ElapsedMilliseconds; $Live.Failed.Remove($key)
    } catch {
      $Live.Failed[$key]=[DateTime]::UtcNow
      if ($_.Exception.Message -match 'AUTH') { $Live.LoginOk=$false; $Live.PausedUntil=[DateTime]::UtcNow.AddMinutes(35) }
    } finally { $Live.Busy.Remove($key) }
  }
}
function Write-LiveAnswer($Response,[int]$Status,[string]$Type='',[byte[]]$Bytes=$null) {
  $Response.StatusCode=$Status
  if ($Bytes) { $Response.ContentType=$Type; $Response.ContentLength64=$Bytes.Length; $Response.OutputStream.Write($Bytes,0,$Bytes.Length) }
  $Response.Close()
}
function Invoke-LiveRequest($Request,$Response,[hashtable]$Live) {
  $Response.Headers['Cache-Control']='no-store'; $Response.Headers['X-Content-Type-Options']='nosniff'
  # Exact Host and Origin prevent DNS rebinding and other web pages.
  if ($Request.Headers['Host'] -cne ('127.0.0.1:'+$Live.Port) -or $Request.Headers['Origin'] -cne $Live.Origin) { return Write-LiveAnswer $Response 403 }
  $Response.Headers['Access-Control-Allow-Origin']=$Live.Origin; $Response.Headers['Vary']='Origin'; $Response.Headers['Access-Control-Expose-Headers']='X-Frame'
  if ($Request.HttpMethod -ceq 'OPTIONS') {
    $Response.Headers['Access-Control-Allow-Methods']='GET'; $Response.Headers['Access-Control-Allow-Headers']='X-MWS-Live'
    $Response.Headers['Access-Control-Allow-Private-Network']='true'; $Response.Headers['Access-Control-Max-Age']='600'
    return Write-LiveAnswer $Response 204
  }
  if ($Request.HttpMethod -cne 'GET') { return Write-LiveAnswer $Response 405 }
  # The key comes from MyWorkStation, only for an operator who may see the cameras.
  if (!$Live.Key -or $Request.Headers['X-MWS-Live'] -cne $Live.Key) { return Write-LiveAnswer $Response 401 }
  $Live.ViewerAt=[DateTime]::UtcNow
  $cameras=@(Get-LiveCameras $Live)
  if ($Request.Url.AbsolutePath -ceq '/live') {
    $list=@($cameras|ForEach-Object{@{key=$_;name=[string]$Live.Names[$_]}})
    $paused=[DateTime]::UtcNow -lt $Live.PausedUntil
    return Write-LiveAnswer $Response 200 'application/json; charset=utf-8' ([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject @{cameras=$list;paused=$paused} -Depth 4 -Compress)))
  }
  if ($Request.Url.AbsolutePath -ceq '/frame') {
    $key=[string]$Request.QueryString['camera']; $after=0; [void][int]::TryParse([string]$Request.QueryString['after'],[ref]$after)
    if ($cameras -cnotcontains $key) { return Write-LiveAnswer $Response 404 }
    $frame=$Live.Frames[$key]
    # A picture left from an older visit is never shown as live.
    if (!$frame -or $frame.Number -eq $after -or ([DateTime]::UtcNow-$frame.At).TotalSeconds -gt 5) { return Write-LiveAnswer $Response 204 }
    $Response.Headers['X-Frame']=[string]$frame.Number
    return Write-LiveAnswer $Response 200 'image/jpeg' $frame.Bytes
  }
  Write-LiveAnswer $Response 404
}
function Invoke-LiveServer([hashtable]$Live) {
  while (!$Live.Stop) {
    $listener=New-Object Net.HttpListener
    try {
      $listener.Prefixes.Add('http://127.0.0.1:{0}/' -f $Live.Port); $listener.IgnoreWriteExceptions=$true; $listener.Start(); $Live.State='ON'
      while (!$Live.Stop) {
        $waiting=$listener.BeginGetContext($null,$null)
        while (!$waiting.AsyncWaitHandle.WaitOne(500)) { if ($Live.Stop) { return } }
        $call=$listener.EndGetContext($waiting)
        try { Invoke-LiveRequest $call.Request $call.Response $Live } catch { try { $call.Response.Abort() } catch {} }
      }
    } catch { $Live.State='PORT_UNAVAILABLE' } finally { try { $listener.Close() } catch {} }
    for ($i=0;$i -lt 60 -and !$Live.Stop;$i++) { Start-Sleep -Milliseconds 500 }
  }
}
function Start-LiveView([string]$Root,[string]$Endpoint,[string]$Username,[string]$Password,[hashtable]$Live,[int]$Workers=4) {
  # .NET allows two connections per recorder by default, and the zone messages already hold one.
  if ([Net.ServicePointManager]::DefaultConnectionLimit -lt 16) { [Net.ServicePointManager]::DefaultConnectionLimit=16 }
  $shells=@()
  foreach ($index in -1..($Workers-1)) {
    $shell=[PowerShell]::Create()
    [void]$shell.AddScript({
      param($Root,$Endpoint,$Username,$Password,$Live,$Index)
      Add-Type -AssemblyName System.Net.Http
      Import-Module (Join-Path $Root 'LiveView.psm1') -Force
      if ($Index -lt 0) { Invoke-LiveServer $Live; return }
      Import-Module (Join-Path $Root 'HikvisionRecorder.psm1') -Force
      Invoke-LiveWorker (New-HikvisionContext $Endpoint $Username $Password '' $Root) $Live $Index
    }.ToString()).AddArgument($Root).AddArgument($Endpoint).AddArgument($Username).AddArgument($Password).AddArgument($Live).AddArgument($index)
    $shells+=@{Shell=$shell;Handle=$shell.BeginInvoke()}
  }
  return ,$shells
}
function Stop-LiveView([hashtable]$Live,[object[]]$Shells) {
  $Live.Stop=$true
  foreach ($item in @($Shells)) { [void]$item.Handle.AsyncWaitHandle.WaitOne(3000); try { $item.Shell.Stop(); $item.Shell.Dispose() } catch {} }
}
Export-ModuleMember -Function New-LiveState,Get-LiveCameras,Invoke-LiveWorker,Invoke-LiveServer,Start-LiveView,Stop-LiveView
