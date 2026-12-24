# Runs the connector module against a local test double. No recorder or network is contacted.
param([string]$Ffmpeg='',[string]$Node='node',[int]$RtspPort=0)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Net.Http
Import-Module (Join-Path $PSScriptRoot 'HikvisionRecorder.psm1') -Force
$module=Get-Module HikvisionRecorder
function Assert($Value,$Message){if(!$Value){throw $Message}}
function Get-Failure([scriptblock]$Action){try{& $Action|Out-Null}catch{return $_.Exception.Message};return 'NO_FAILURE'}
$work=Join-Path ([IO.Path]::GetTempPath()) ('hik-test-'+[Guid]::NewGuid().ToString('N'));New-Item -ItemType Directory -Path $work|Out-Null
if(!$Ffmpeg){$found=Get-Command ffmpeg -CommandType Application -ErrorAction SilentlyContinue|Select-Object -First 1;if($found){$Ffmpeg=$found.Source}}
$withVideo=[bool]$Ffmpeg
$clip=Join-Path $work 'range.ps';$full=Join-Path $work 'full.ps'
if($withVideo){
  foreach($item in @(@($clip,30),@($full,600))){
    & $Ffmpeg -y -loglevel error -f lavfi -i ("testsrc=size=640x360:rate=5:duration={0}" -f $item[1]) -f lavfi -i ("sine=duration={0}" -f $item[1]) -c:v libx264 -preset ultrafast -g 10 -c:a mp2 -f vob $item[0]
    if($LASTEXITCODE -ne 0){throw 'Fixture recording failed'}
  }
}else{[IO.File]::WriteAllBytes($clip,(New-Object byte[] 4096))}
$servers=@()
function Start-Mock([hashtable]$Options,[string]$Recording=$clip){
  $info=New-Object Diagnostics.ProcessStartInfo;$info.FileName=$Node;$info.UseShellExecute=$false;$info.RedirectStandardOutput=$true
  $info.Arguments=('"{0}" "{1}" "{2}"' -f (Join-Path $PSScriptRoot 'mock-hikvision.mjs'),$Recording,($Options|ConvertTo-Json -Compress).Replace('"','\"'))
  $process=[Diagnostics.Process]::Start($info);$script:servers+=$process
  return 'http://127.0.0.1:'+$process.StandardOutput.ReadLine()
}
function New-TestContext([string]$Base,[string]$Password='mock-pass'){
  # Production accepts private LAN addresses only, so the loopback address is set after construction.
  $context=New-HikvisionContext 'http://192.168.1.100' 'viewer' $Password $Ffmpeg $work
  $context.Client.Dispose();$cache=New-Object Net.CredentialCache;$cache.Add([Uri]($Base+'/'),'Digest',(New-Object Net.NetworkCredential('viewer',$Password)))
  $handler=New-Object Net.Http.HttpClientHandler;$handler.Credentials=$cache;$handler.UseProxy=$false;$handler.AllowAutoRedirect=$false
  $context.Client=New-Object Net.Http.HttpClient($handler);$context.Base=$Base;return $context
}
function Get-MockState([string]$Base){return Invoke-RestMethod -Uri ($Base+'/__state')}
function Get-Streams([string]$Path){return (& $module {param($f,$p) Invoke-HiddenProcess $f ('-hide_banner -i "{0}"' -f $p) 20000} $Ffmpeg $Path).Errors}
try{
  Assert ((Get-Failure {New-HikvisionContext 'http://8.8.8.8' 'a' 'b' '' $work}) -eq 'PRIVATE_IPV4_REQUIRED') 'Public address accepted'
  Assert ((Get-HikvisionTrack 4) -eq 401 -and (Get-HikvisionTrack 16) -eq 1601 -and (Get-HikvisionTrack 402) -eq 402) 'Track mapping'
  Assert ((Get-Failure {Get-HikvisionTrack 0}) -eq 'HIKVISION_CHANNEL_REQUIRED') 'Channel zero accepted'

  $base=Start-Mock @{};$context=New-TestContext $base
  $state=Get-HikvisionState $context
  Assert ($state.deviceInfo.deviceType -eq 'iDS-7116HQHI-M1/T' -and !$state.deviceInfo.ContainsKey('serialNumber')) 'Device info'
  Assert ([Math]::Abs(([DateTimeOffset]::Parse($state.nvrTime)-[DateTimeOffset]::UtcNow).TotalSeconds) -lt 5) 'Recorder clock'
  Assert ((Get-HikvisionSnapshot $context 4).Length -eq 6) 'Snapshot'

  $bad=New-TestContext $base 'wrong'
  Assert ((Get-Failure {Get-HikvisionState $bad}) -eq 'HIKVISION_AUTH_FAILED') 'Wrong password'
  $tries=(Get-MockState $base).unauthorized
  1..5|ForEach-Object{Assert ((Get-Failure {Get-HikvisionState $bad}) -eq 'HIKVISION_AUTH_FAILED') 'Auth pause'}
  Assert ((Get-MockState $base).unauthorized -eq $tries) 'Repeated wrong logins would lock the recorder user'

  foreach($drop in @($false,$true)){
    $zoneBase=Start-Mock @{dropStream=$drop};$zones=New-TestContext $zoneBase;$status=@{State='';Cameras=@('10','3','7','12')};$heard=New-Object Collections.ArrayList
    Watch-HikvisionZones $zones {param($Alert) [void]$heard.Add([string]$Alert.Channel+' '+$Alert.Type)}.GetNewClosure() $status 7
    Assert (($heard -join ',') -eq '12 MOTION,10 INTRUSION,3 LINE') ('Zone messages: '+($heard -join ','))
    Assert ($status.State -eq 'ON') ('Zone watch state '+$status.State)
  }
  $badZones=New-TestContext $zoneBase 'wrong';$status=@{State='';Cameras=@('10')};Watch-HikvisionZones $badZones {} $status 2
  Assert ($status.State -eq 'HIKVISION_AUTH_FAILED' -and (Get-MockState $zoneBase).unauthorized -le 2) 'Zone watch must not repeat a wrong login'
  Write-Host 'PASS zone messages'

  $deniedBase=Start-Mock @{denied=$true};$denied=New-TestContext $deniedBase
  $emptyBase=Start-Mock @{recording=$false};$empty=New-TestContext $emptyBase
  if($withVideo){
    $now=[DateTimeOffset]::UtcNow;$from=$now.AddSeconds(-150);$to=$now.AddSeconds(-120);$out=Join-Path $work 'out.mp4'
    Assert ((Get-Failure {Save-HikvisionClip $denied 4 $from $to $out}) -eq 'HIKVISION_PERMISSION_DENIED_SEARCH') 'Permission'
    Assert ((Get-Failure {Save-HikvisionClip $empty 4 $from $to $out}) -eq 'HIKVISION_NO_RECENT_RECORDING') 'No recording'
    $athens=& $module {Get-AthensOffset ([DateTime]::UtcNow)}
    foreach($case in @(
      @{Name='local clock';Options=@{};Label='LOCAL';Shift=2;File=$clip},
      @{Name='utc clock';Options=@{label='UTC'};Label='UTC';Shift=0;File=$clip},
      @{Name='no offset in clock';Options=@{noOffset=$true;offsetMinutes=[int]$athens.TotalMinutes};Label='LOCAL';Shift=$athens.TotalHours;File=$clip},
      @{Name='official track element';Options=@{element='trackIDList'};Label='LOCAL';Shift=2;File=$clip},
      @{Name='range ignored';Options=@{};Label='LOCAL';Shift=2;File=$full},
      @{Name='GET download';Options=@{method='GET'};Label='LOCAL';Shift=2;File=$clip}
    )){
      $base=Start-Mock $case.Options $case.File;$context=New-TestContext $base
      Save-HikvisionClip $context 4 $from $to $out -Verbose
      $seen=Get-MockState $base;$text=Get-Streams $out
      Assert ($context.TimeLabel -eq $case.Label) ($case.Name+': time label '+$context.TimeLabel)
      Assert ($seen.download[-1][0] -eq $from.UtcDateTime.AddHours($case.Shift).ToString('yyyyMMddTHHmmss')+'Z') ($case.Name+': requested start '+$seen.download[-1][0])
      Assert ($text -match 'Duration: 00:00:(29|30|31)') ($case.Name+': duration '+$text)
      Assert ($text -match 'h264' -and $text -notmatch 'Audio:') ($case.Name+': codec or audio')
      Write-Host ('PASS '+$case.Name);Remove-Item $out
    }
    $base=Start-Mock @{split=135};$context=New-TestContext $base
    Save-HikvisionClip $context 4 $from $to $out
    Assert ((Get-MockState $base).download.Count -eq 2) 'Two files expected';Assert ((Get-Streams $out) -match 'h264') 'Joined clip unreadable'
    $base=Start-Mock @{whole='named'};$context=New-TestContext $base
    Save-HikvisionClip $context 4 $from $to $out
    Assert ($context.ClipMethod -eq 'SHORT' -and $context.Trace[0] -match '^RANGE HIKVISION_DOWNLOAD_TOO_LARGE') ('Whole file with name: '+($context.Trace -join ' | '))
    Assert ((Get-MockState $base).wholeMegabytes -lt 300) 'Whole recording was downloaded'
    Remove-Item $out;Save-HikvisionClip $context 4 $from $to $out
    Assert ($context.Trace.Count -eq 1) 'The working method must be tried first';Write-Host 'PASS whole file, short address';Remove-Item $out
    $base=Start-Mock @{whole='always';slash=$false};$context=New-TestContext $base
    if($RtspPort){
      $context.RtspPort=$RtspPort;Save-HikvisionClip $context 4 $from $to $out
      Assert ($context.ClipMethod -eq 'PLAYBACK') ('Playback: '+($context.Trace -join ' | '));$text=Get-Streams $out
      Assert ($text -match 'Duration: 00:00:(29|30|31)' -and $text -match 'h264' -and $text -notmatch 'Audio:') ('Playback clip '+$text)
      Remove-Item $out;$watch=[Diagnostics.Stopwatch]::StartNew();Save-HikvisionClip $context 4 $now.AddSeconds(-150) $now.AddSeconds(-60) $out;$text=Get-Streams $out
      Assert ($text -match 'Duration: 00:01:(29|30|31)' -and $watch.Elapsed.TotalSeconds -lt 60) ('Parallel playback '+$watch.Elapsed.TotalSeconds+' '+$text+($context.Trace -join ' | '))
      Write-Host ('PASS 90 seconds in '+[int]$watch.Elapsed.TotalSeconds)
      Write-Host ('PASS playback '+($context.Trace -join ' | '));Remove-Item $out
    }else{
      $context.RtspPort=9;$failure=Get-Failure {Save-HikvisionClip $context 4 $from $to $out}
      $direct=Get-Failure {& $module {param($c,$o) Save-ClipByPlayback $c 'rtsp://192.168.1.100/Streaming/tracks/401?starttime=20261224T061400Z&endtime=20261224T061410Z' ([DateTime]'2026-12-24T06:14:00') 10 $o} $context $out}
      Assert ($failure -match '^HIKVISION_PLAYBACK_') ('Closed playback port: '+$failure+' / '+$direct+' / '+($context.Trace -join ' | '))
      Assert ($context.Trace.Count -eq 3 -and ($context.Trace -join ' ') -notmatch 'mock-pass|rtsp:') 'Trace is incomplete or shows the login'
    }
    $lite=Join-Path $work 'lite.ps';& $Ffmpeg -y -loglevel error -f lavfi -i 'testsrc=size=960x1080:rate=5:duration=30' -c:v libx264 -preset ultrafast -f vob $lite
    $base=Start-Mock @{} $lite;$context=New-TestContext $base;Save-HikvisionClip $context 4 $from $to $out;$text=Get-Streams $out
    Assert ($text -match '1280x720') ('Half-width recording must become 16:9: '+$text);Write-Host 'PASS 1080P Lite as 16:9';Remove-Item $out
    $noise=Join-Path $work 'noise.ps';$junk=New-Object byte[] 200000;(New-Object Random 7).NextBytes($junk);[IO.File]::WriteAllBytes($noise,$junk)
    $base=Start-Mock @{} $noise;$context=New-TestContext $base
    $context.RtspPort=9;Assert ((Get-Failure {Save-HikvisionClip $context 4 $from $to $out}) -ne 'NO_FAILURE' -and $context.Trace[0] -match 'HIKVISION_CLIP_UNREADABLE') 'Unreadable recording'
    Assert (!(Get-ChildItem $work -Filter 'hik-*')) 'Temporary video left behind'
  }else{Write-Host 'SKIP video cases: ffmpeg not available'}
  Write-Host 'Hikvision recorder tests PASS'
}finally{foreach($process in $servers){try{$process.Kill()}catch{}};Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue}
