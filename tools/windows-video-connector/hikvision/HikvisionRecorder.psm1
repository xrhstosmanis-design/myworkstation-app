# Read-only Hikvision ISAPI client for the MyWorkStation Video Connector.
# Only device info, clock, snapshot, recording search and recording download are used.
Set-StrictMode -Version 2
Import-Module (Join-Path $PSScriptRoot 'HikvisionPreflight.psm1') -Force
# Some recorders ignore the requested range and send the whole recording file.
$script:DownloadBytesPerSecond=1572864
$script:AuthPauseMinutes=35

function New-HikvisionContext([string]$Endpoint,[string]$Username,[string]$Password,[string]$FfmpegPath,[string]$TempPath) {
  $base=Get-HikvisionEndpoint $Endpoint
  $cache=New-Object Net.CredentialCache
  # Digest only: a Basic challenge must never receive the recorder password.
  $cache.Add([Uri]($base+'/'),'Digest',(New-Object Net.NetworkCredential($Username,$Password)))
  $handler=New-Object Net.Http.HttpClientHandler
  $handler.Credentials=$cache; $handler.PreAuthenticate=$false; $handler.AllowAutoRedirect=$false; $handler.UseProxy=$false
  $client=New-Object Net.Http.HttpClient($handler); $client.Timeout=[TimeSpan]::FromSeconds(20)
  return @{Base=$base;Username=$Username;Password=$Password;Client=$client;Ffmpeg=$FfmpegPath;Temp=$TempPath;AuthPausedUntil=$null;Offset=$null;TimeLabel=$null;TrackElement=$null;ClipMethod=$null;Trace=@();RtspPort=554}
}
function Assert-HikvisionAuthOpen([hashtable]$Context) {
  # The recorder locks the user after a few wrong logins. One refusal pauses every request.
  if ($Context.AuthPausedUntil -and [DateTimeOffset]::UtcNow -lt $Context.AuthPausedUntil) { throw 'HIKVISION_AUTH_FAILED' }
}
function Assert-HikvisionStatus([hashtable]$Context,[int]$Status,[string]$Stage) {
  if ($Status -ge 200 -and $Status -lt 300) { $Context.AuthPausedUntil=$null; return }
  if ($Status -eq 401) { $Context.AuthPausedUntil=[DateTimeOffset]::UtcNow.AddMinutes($script:AuthPauseMinutes); throw 'HIKVISION_AUTH_FAILED' }
  if ($Status -eq 403) { throw ('HIKVISION_PERMISSION_DENIED_'+$Stage) }
  throw ('HIKVISION_HTTP_{0}_{1}' -f $Status,$Stage)
}
function Invoke-HikvisionBytes([hashtable]$Context,[string]$Path,[string]$Stage,[string]$Body='') {
  Assert-HikvisionAuthOpen $Context
  $response=$null; $content=$null
  try {
    try {
      if ($Body) { $content=New-Object Net.Http.StringContent($Body,[Text.Encoding]::UTF8,'application/xml'); $response=$Context.Client.PostAsync($Context.Base+$Path,$content).GetAwaiter().GetResult() }
      else { $response=$Context.Client.GetAsync($Context.Base+$Path).GetAwaiter().GetResult() }
    } catch { throw ('HIKVISION_UNREACHABLE_'+$Stage) }
    Assert-HikvisionStatus $Context ([int]$response.StatusCode) $Stage
    return ,$response.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
  } finally { if ($response) { $response.Dispose() }; if ($content) { $content.Dispose() } }
}
function Invoke-HikvisionXml([hashtable]$Context,[string]$Path,[string]$Stage,[string]$Body='') {
  $bytes=Invoke-HikvisionBytes $Context $Path $Stage $Body
  try { return ,(Convert-HikvisionXml ([Text.Encoding]::UTF8.GetString($bytes).TrimStart([char]0xFEFF))) } catch { throw ('HIKVISION_INVALID_XML_'+$Stage) }
}
function Get-AthensOffset([DateTime]$Wall) {
  foreach ($id in @('GTB Standard Time','Europe/Athens')) { try { return [TimeZoneInfo]::FindSystemTimeZoneById($id).GetUtcOffset($Wall) } catch {} }
  throw 'ATHENS_TIMEZONE_MISSING'
}
function Get-HikvisionState([hashtable]$Context) {
  $culture=[Globalization.CultureInfo]::InvariantCulture
  $info=Invoke-HikvisionXml $Context '/ISAPI/System/deviceInfo' 'DEVICE'
  $watch=[Diagnostics.Stopwatch]::StartNew()
  $clock=Invoke-HikvisionXml $Context '/ISAPI/System/time' 'TIME'
  $watch.Stop(); $now=[DateTimeOffset]::UtcNow
  $value=[string](Get-HikvisionValue $clock 'localTime')
  if ($value -notmatch '^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})?$') { throw 'HIKVISION_INVALID_TIME' }
  $wall=[DateTime]::ParseExact($Matches[1],'yyyy-MM-ddTHH:mm:ss',$culture)
  $offset=if ($Matches[2] -and $Matches[2] -ne 'Z') { $sign=if ($Matches[2][0] -eq '-') { -1 } else { 1 }; [TimeSpan]::FromMinutes($sign*([int]$Matches[2].Substring(1,2)*60+[int]$Matches[2].Substring(4,2))) } else { Get-AthensOffset $wall }
  $Context.Offset=$offset
  return @{latencyMs=[int]$watch.ElapsedMilliseconds;nvrTime=(New-Object DateTimeOffset($wall,$offset)).ToString('o');systemTime=$now.ToString('o');deviceInfo=@{deviceType=(Get-HikvisionValue $info 'model');softwareVersion=(Get-HikvisionValue $info 'firmwareVersion')}}
}
function Get-HikvisionTrack([int]$Channel) {
  # 4 means camera 4, main stream (401). Values from 101 up are already track ids.
  if ($Channel -ge 101 -and $Channel -le 25699) { return $Channel }
  if ($Channel -ge 1 -and $Channel -le 100) { return $Channel*100+1 }
  throw 'HIKVISION_CHANNEL_REQUIRED'
}
function Get-HikvisionSnapshot([hashtable]$Context,[int]$Channel) {
  $bytes=Invoke-HikvisionBytes $Context ('/ISAPI/Streaming/channels/{0}/picture' -f (Get-HikvisionTrack $Channel)) 'SNAPSHOT'
  if ($bytes.Length -lt 4 -or $bytes[0] -ne 255 -or $bytes[1] -ne 216) { throw 'HIKVISION_INVALID_JPEG' }
  return ,$bytes
}
function Get-LabelledTime([hashtable]$Context,[DateTimeOffset]$At,[string]$Label) {
  if ($Label -eq 'LOCAL') { return $At.ToOffset($Context.Offset).DateTime }
  return $At.UtcDateTime
}
function Find-HikvisionSegments([hashtable]$Context,[int]$Track,[DateTimeOffset]$StartAt,[DateTimeOffset]$EndAt,[string]$Label) {
  $culture=[Globalization.CultureInfo]::InvariantCulture
  if (!$Context.TrackElement) { $Context.TrackElement='trackList' }
  $from=(Get-LabelledTime $Context $StartAt $Label).ToString('yyyy-MM-ddTHH:mm:ss',$culture)+'Z'
  $to=(Get-LabelledTime $Context $EndAt $Label).ToString('yyyy-MM-ddTHH:mm:ss',$culture)+'Z'
  $body='<?xml version="1.0" encoding="utf-8"?><CMSearchDescription><searchID>'+[Guid]::NewGuid().ToString().ToUpperInvariant()+'</searchID><{0}><trackID>'+$Track+'</trackID></{0}><timeSpanList><timeSpan><startTime>'+$from+'</startTime><endTime>'+$to+'</endTime></timeSpan></timeSpanList><maxResults>40</maxResults><searchResultPostion>0</searchResultPostion><metadataList><metadataDescriptor>//recordType.meta.std-cgi.com</metadataDescriptor></metadataList></CMSearchDescription>'
  try { $xml=Invoke-HikvisionXml $Context '/ISAPI/ContentMgmt/search' 'SEARCH' $body.Replace('{0}',$Context.TrackElement) } catch {
    if ($_.Exception.Message -ne 'HIKVISION_HTTP_400_SEARCH' -or $Context.TrackElement -eq 'trackIDList') { throw }
    $xml=Invoke-HikvisionXml $Context '/ISAPI/ContentMgmt/search' 'SEARCH' $body.Replace('{0}','trackIDList')
    $Context.TrackElement='trackIDList'
  }
  $styles=[Globalization.DateTimeStyles]::None
  $found=@()
  foreach ($item in $xml.SelectNodes("//*[local-name()='searchMatchItem']")) {
    $itemTrack=Get-HikvisionValue $item 'trackID'; if ($itemTrack -and $itemTrack -ne [string]$Track) { continue }
    $uri=Get-HikvisionValue $item 'playbackURI'; $begin=[string](Get-HikvisionValue $item 'startTime'); $finish=[string](Get-HikvisionValue $item 'endTime')
    $a=[DateTime]::MinValue; $b=[DateTime]::MinValue
    if ($uri -and [DateTime]::TryParseExact($begin.TrimEnd('Z'),'yyyy-MM-ddTHH:mm:ss',$culture,$styles,[ref]$a) -and [DateTime]::TryParseExact($finish.TrimEnd('Z'),'yyyy-MM-ddTHH:mm:ss',$culture,$styles,[ref]$b) -and $b -gt $a) { $found+=[PSCustomObject]@{Start=$a;End=$b;Uri=$uri} }
  }
  return @($found|Sort-Object Start)
}
function Resolve-HikvisionTimeLabel([hashtable]$Context,[int]$Track) {
  # Hikvision marks times with Z, but many recorders mean their own local clock.
  # A LOCAL window ending now lies in the future for a recorder that really uses UTC.
  if ($Context.TimeLabel) { return $Context.TimeLabel }
  $now=[DateTimeOffset]::UtcNow
  if (@(Find-HikvisionSegments $Context $Track $now.AddMinutes(-60) $now 'LOCAL').Count) { $Context.TimeLabel='LOCAL'; return 'LOCAL' }
  $edge=$now.UtcDateTime.AddMinutes(-3)
  if (@(Find-HikvisionSegments $Context $Track $now.AddMinutes(-60) $now 'UTC'|Where-Object { $_.End -ge $edge }).Count) { $Context.TimeLabel='UTC'; return 'UTC' }
  return $null
}
function Set-PlaybackRange([string]$Uri,[DateTime]$From,[DateTime]$To) {
  $culture=[Globalization.CultureInfo]::InvariantCulture
  $format=if ($Uri -match 'starttime=\d{4}-') { 'yyyy-MM-ddTHH:mm:ss' } else { 'yyyyMMddTHHmmss' }
  $pattern='[0-9T:\-]+Z?'
  if ($Uri -notmatch ('starttime='+$pattern) -or $Uri -notmatch ('endtime='+$pattern)) { throw 'HIKVISION_PLAYBACK_URI_UNSUPPORTED' }
  $Uri=[Regex]::Replace($Uri,'starttime='+$pattern,'starttime='+$From.ToString($format,$culture)+'Z')
  return [Regex]::Replace($Uri,'endtime='+$pattern,'endtime='+$To.ToString($format,$culture)+'Z')
}
function Test-RecordingFile([string]$Path) {
  if (!(Test-Path -LiteralPath $Path -PathType Leaf)) { return $false }
  $stream=[IO.File]::OpenRead($Path)
  try { return ($stream.Length -gt 1024 -and $stream.ReadByte() -ne 60) } finally { $stream.Dispose() }
}
function Save-HikvisionRecording([hashtable]$Context,[string]$PlaybackUri,[string]$Path,[int]$Seconds) {
  $limit=[long]($Seconds+60)*$script:DownloadBytesPerSecond
  Assert-HikvisionAuthOpen $Context
  $body='<?xml version="1.0" encoding="utf-8"?><downloadRequest version="1.0" xmlns="http://www.isapi.org/ver20/XMLSchema"><playbackURI>'+[Security.SecurityElement]::Escape($PlaybackUri)+'</playbackURI></downloadRequest>'
  $request=New-Object Net.Http.HttpRequestMessage([Net.Http.HttpMethod]::Post,($Context.Base+'/ISAPI/ContentMgmt/download'))
  $request.Content=New-Object Net.Http.StringContent($body,[Text.Encoding]::UTF8,'application/xml')
  $response=$null; $status=0
  try {
    try { $response=$Context.Client.SendAsync($request,[Net.Http.HttpCompletionOption]::ResponseHeadersRead).GetAwaiter().GetResult() } catch { throw 'HIKVISION_UNREACHABLE_DOWNLOAD' }
    $status=[int]$response.StatusCode
    if ($status -eq 401) { Assert-HikvisionStatus $Context $status 'DOWNLOAD' }
    if ($status -ge 200 -and $status -lt 300) {
      $announced=$response.Content.Headers.ContentLength
      if ($null -ne $announced -and $announced -gt $limit) { throw 'HIKVISION_DOWNLOAD_TOO_LARGE' }
      $deadline=[Diagnostics.Stopwatch]::StartNew(); $total=[long]0; $buffer=New-Object byte[] 262144
      $source=$response.Content.ReadAsStreamAsync().GetAwaiter().GetResult(); $target=[IO.File]::Create($Path)
      try {
        while ($true) {
          $task=$source.ReadAsync($buffer,0,$buffer.Length)
          if (!$task.Wait(20000) -or $deadline.Elapsed.TotalSeconds -gt 240) { throw 'HIKVISION_DOWNLOAD_TIMEOUT' }
          if ($task.Result -le 0) { break }
          $total+=$task.Result
          if ($total -gt $limit) { throw 'HIKVISION_DOWNLOAD_TOO_LARGE' }
          $target.Write($buffer,0,$task.Result)
        }
      } finally { $target.Dispose(); $source.Dispose() }
      if (Test-RecordingFile $Path) { return }
    }
  } finally { if ($response) { $response.Dispose() }; $request.Dispose() }
  # Some firmware accepts this request only as GET with a body, which .NET Framework cannot send.
  Save-HikvisionRecordingWithCurl $Context $body $Path $status $limit
}
function Save-HikvisionRecordingWithCurl([hashtable]$Context,[string]$Body,[string]$Path,[int]$PostStatus,[long]$Limit) {
  $curl=Get-Command curl.exe -CommandType Application -ErrorAction SilentlyContinue|Select-Object -First 1
  if (!$curl -and [IO.Path]::DirectorySeparatorChar -eq '/') { $curl=Get-Command curl -CommandType Application -ErrorAction SilentlyContinue|Select-Object -First 1 }
  if (!$curl) { throw ('HIKVISION_HTTP_{0}_DOWNLOAD' -f $PostStatus) }
  $bodyPath=$Path+'.xml'
  [IO.File]::WriteAllText($bodyPath,$Body,(New-Object Text.UTF8Encoding($false)))
  try {
    $login=($Context.Username+':'+$Context.Password).Replace('\','\\').Replace('"','\"')
    $arguments='-q -sS --noproxy "*" --digest -K - -X GET -H "Content-Type: application/xml" --data-binary "@{0}" --connect-timeout 10 --max-time 240 --max-filesize {1} -o "{2}" -w "%{{http_code}}" "{3}/ISAPI/ContentMgmt/download"' -f $bodyPath,$Limit,$Path,$Context.Base
    # The password goes through standard input, never through the process command line.
    $result=Invoke-HiddenProcess $curl.Source $arguments 250000 ('user = "'+$login+'"')
    $code=0; [void][int]::TryParse($result.Output.Trim(),[ref]$code)
    if ($result.ExitCode -eq 63) { throw 'HIKVISION_DOWNLOAD_TOO_LARGE' }
    if ($result.ExitCode -ne 0) { Write-Verbose $result.Errors; throw ('HIKVISION_DOWNLOAD_FAILED_'+$result.ExitCode) }
    Assert-HikvisionStatus $Context $code 'DOWNLOAD'
    if (!(Test-RecordingFile $Path)) { throw 'HIKVISION_DOWNLOAD_REFUSED' }
  } finally { Remove-Item -LiteralPath $bodyPath -Force -ErrorAction SilentlyContinue }
}
function Start-HiddenProcess([string]$File,[string]$Arguments,[string]$InputText='') {
  $info=New-Object Diagnostics.ProcessStartInfo
  $info.FileName=$File; $info.Arguments=$Arguments; $info.UseShellExecute=$false; $info.CreateNoWindow=$true
  $info.RedirectStandardOutput=$true; $info.RedirectStandardError=$true; $info.RedirectStandardInput=$true
  # .NET Framework writes a byte order mark to the new process when the console is UTF-8; curl rejects it.
  $encoding=$null
  if ($InputText) { try { $encoding=[Console]::InputEncoding; [Console]::InputEncoding=New-Object Text.UTF8Encoding($false) } catch { $encoding=$null } }
  try { $process=[Diagnostics.Process]::Start($info) } finally { if ($encoding) { try { [Console]::InputEncoding=$encoding } catch {} } }
  try { $process.PriorityClass=[Diagnostics.ProcessPriorityClass]::BelowNormal } catch {}
  $running=@{Process=$process;Out=$process.StandardOutput.ReadToEndAsync();Err=$process.StandardError.ReadToEndAsync()}
  try {
    if ($InputText) {
      $bytes=(New-Object Text.UTF8Encoding($false)).GetBytes($InputText+"`n")
      $process.StandardInput.BaseStream.Write($bytes,0,$bytes.Length); $process.StandardInput.BaseStream.Flush()
    }
    $process.StandardInput.BaseStream.Close()
  } catch {}
  return $running
}
function Stop-HiddenProcess([hashtable]$Running) {
  try { if (!$Running.Process.HasExited) { $Running.Process.Kill(); [void]$Running.Process.WaitForExit(5000) } } catch {}
  $Running.Process.Dispose()
}
function Wait-HiddenProcess([hashtable]$Running,[int]$TimeoutMs) {
  if (!$Running.Process.WaitForExit([Math]::Max(1,$TimeoutMs))) { throw 'PROCESS_TIMEOUT' }
  return @{ExitCode=$Running.Process.ExitCode;Output=$Running.Out.GetAwaiter().GetResult();Errors=$Running.Err.GetAwaiter().GetResult()}
}
function Invoke-HiddenProcess([string]$File,[string]$Arguments,[int]$TimeoutMs,[string]$InputText='') {
  $running=Start-HiddenProcess $File $Arguments $InputText
  try { return Wait-HiddenProcess $running $TimeoutMs } finally { Stop-HiddenProcess $running }
}
function Get-RecordingSeconds([hashtable]$Context,[string]$Path) {
  $probe=Invoke-HiddenProcess $Context.Ffmpeg ('-nostdin -hide_banner -i "{0}"' -f $Path) 20000
  if ($probe.Errors -match 'Duration: (\d+):(\d+):(\d+)') { return [int]$Matches[1]*3600+[int]$Matches[2]*60+[int]$Matches[3] }
  return $null
}
# "1080P Lite" channels store half the width (960x1080). They are stretched back to 16:9.
function Get-VideoFilter { return '-vf "scale=w=if(lt(iw/ih\,1.2)\,min(1280\,trunc(ih*8/9)*2)\,min(1280\,iw)):h=if(lt(iw/ih\,1.2)\,trunc(min(1280\,trunc(ih*8/9)*2)*9/32)*2\,-2),setsar=1,fps=15" -c:v libx264 -preset veryfast -crf 27 -pix_fmt yuv420p -threads 2 -movflags +faststart' }
function Test-ClipFile([string]$Path) { return ((Test-Path -LiteralPath $Path -PathType Leaf) -and (Get-Item -LiteralPath $Path).Length -ge 1024) }
function Save-ClipByDownload([hashtable]$Context,[object]$Segment,[string]$PlaybackUri,[DateTime]$From,[int]$Want,[string]$Mp4) {
  $raw=$Mp4+'.ps'; $culture=[Globalization.CultureInfo]::InvariantCulture
  try {
    Save-HikvisionRecording $Context $PlaybackUri $raw $Want
    $length=Get-RecordingSeconds $Context $raw; $seek=''
    if ($null -ne $length -and $length -gt $Want+15) {
      # The recorder sent the whole file: cut the requested part from it.
      $skip=[int]($From-$Segment.Start).TotalSeconds
      if ($length -lt $skip+[Math]::Min(5,$Want)) { throw 'HIKVISION_CLIP_RANGE_MISMATCH' }
      $seek='-ss '+$skip.ToString($culture)
    }
    $arguments='-y -nostdin -hide_banner -loglevel error -i "{0}" {1} -t {2} -map 0:v:0 -an {3} "{4}"' -f $raw,$seek,$(if($seek){$Want}else{$Want+10}),(Get-VideoFilter),$Mp4
    try { $result=Invoke-HiddenProcess $Context.Ffmpeg $arguments 180000 } catch { throw 'FFMPEG_TIMEOUT' }
    if ($result.ExitCode -ne 0 -or !(Test-ClipFile $Mp4)) { throw 'HIKVISION_CLIP_UNREADABLE' }
  } finally { Remove-Item -LiteralPath $raw -Force -ErrorAction SilentlyContinue }
}
function Save-ClipByPlayback([hashtable]$Context,[string]$PlaybackUri,[DateTime]$From,[int]$Want,[string]$Mp4,[int]$Slice=30) {
  # Plays the exact range over RTSP in real time. Longer clips are played as parallel slices.
  $login=(@($Context.Username,$Context.Password)|ForEach-Object { [Uri]::EscapeDataString($_).Replace("'",'%27') }) -join ':'
  $slices=@(); $offset=0
  while ($offset -lt $Want) { $length=[Math]::Min($Slice,$Want-$offset); if ($slices.Count -and $length -lt 5) { $slices[-1].Seconds+=$length } else { $slices+=@{Offset=$offset;Seconds=$length;File=($Mp4+'.'+$slices.Count+'.mp4')} }; $offset+=$length }
  $longest=($slices|ForEach-Object { $_.Seconds }|Measure-Object -Maximum).Maximum
  $running=@()
  try {
    foreach ($item in $slices) {
      $begin=$From.AddSeconds($item.Offset)
      # Ask for a little more than needed, so that ffmpeg stops by itself instead of waiting for more data.
      $uri=Set-PlaybackRange $PlaybackUri $begin $begin.AddSeconds($item.Seconds+10)
      if ($uri -notmatch '^rtsp://[^/]+(/[^\s''"\\]+)$') { throw 'HIKVISION_PLAYBACK_URI_UNSUPPORTED' }
      $address='rtsp://{0}@{1}:{2}{3}' -f $login,([Uri]$Context.Base).Host,$Context.RtspPort,$Matches[1]
      # The address holds the password, so it goes through standard input and never into a log or the command line.
      $list="ffconcat version 1.0`nfile '"+$address+"'`noption rtsp_transport tcp`noption timeout 8000000`noption analyzeduration 1000000"
      $arguments='-y -hide_banner -loglevel error -f concat -safe 0 -protocol_whitelist pipe,rtsp,rtp,tcp,udp,crypto,data -i pipe:0 -t {0} -map 0:v:0 -an {1} "{2}"' -f $item.Seconds,(Get-VideoFilter),$item.File
      $running+=Start-HiddenProcess $Context.Ffmpeg $arguments $list
    }
    $clock=[Diagnostics.Stopwatch]::StartNew(); $limit=($longest*2+30)*1000
    for ($index=0;$index -lt $slices.Count;$index++) {
      try { $result=Wait-HiddenProcess $running[$index] ([int]($limit-$clock.ElapsedMilliseconds)) } catch { throw 'HIKVISION_PLAYBACK_TIMEOUT' }
      if ($result.Errors -match '401 Unauthorized') { throw 'HIKVISION_PLAYBACK_UNAUTHORIZED' }
      if (!(Test-ClipFile $slices[$index].File)) { throw ('HIKVISION_PLAYBACK_FAILED_'+[Math]::Abs([long]$result.ExitCode)) }
      $length=Get-RecordingSeconds $Context $slices[$index].File
      if ($null -eq $length -or $length -lt [Math]::Floor($slices[$index].Seconds/2)) { throw 'HIKVISION_PLAYBACK_INCOMPLETE' }
    }
    Join-ClipFiles $Context @($slices|ForEach-Object { $_.File }) $Mp4
  } finally {
    foreach ($item in $running) { Stop-HiddenProcess $item }
    foreach ($item in $slices) { Remove-Item -LiteralPath $item.File -Force -ErrorAction SilentlyContinue }
  }
}
function Join-ClipFiles([hashtable]$Context,[string[]]$Files,[string]$OutputPath) {
  if ($Files.Count -eq 1) { Move-Item -LiteralPath $Files[0] -Destination $OutputPath -Force; return }
  $list=$OutputPath+'.txt'
  try {
    [IO.File]::WriteAllLines($list,[string[]]@($Files|ForEach-Object { "file '"+[IO.Path]::GetFileName($_)+"'" }),[Text.Encoding]::ASCII)
    foreach ($file in $Files) { if ([IO.Path]::GetDirectoryName($file) -ne [IO.Path]::GetDirectoryName($list)) { throw 'FFMPEG_TRANSCODE_FAILED' } }
    $joined=Invoke-HiddenProcess $Context.Ffmpeg ('-y -nostdin -hide_banner -loglevel error -f concat -safe 1 -i "{0}" -c copy -an -movflags +faststart "{1}"' -f $list,$OutputPath) 60000
    if ($joined.ExitCode -ne 0) { throw 'FFMPEG_TRANSCODE_FAILED' }
  } finally { Remove-Item -LiteralPath $list -Force -ErrorAction SilentlyContinue }
}
function Save-HikvisionPart([hashtable]$Context,[object]$Segment,[DateTime]$From,[DateTime]$To,[string]$Mp4) {
  $want=[int][Math]::Ceiling(($To-$From).TotalSeconds)
  $exact=Set-PlaybackRange $Segment.Uri $From $To
  $short=[Regex]::Replace($exact,'&(name|size)=[^&]*','')
  $methods=@('RANGE','SHORT','PLAYBACK'); if ($Context.ClipMethod) { $methods=@($Context.ClipMethod)+@($methods|Where-Object { $_ -ne $Context.ClipMethod }) }
  $last='HIKVISION_CLIP_FAILED'
  foreach ($method in $methods) {
    $watch=[Diagnostics.Stopwatch]::StartNew(); $outcome='OK'
    try {
      if ($method -eq 'RANGE') { Save-ClipByDownload $Context $Segment $exact $From $want $Mp4 }
      elseif ($method -eq 'SHORT') { Save-ClipByDownload $Context $Segment $short $From $want $Mp4 }
      else {
        try { Save-ClipByPlayback $Context $short $From $want $Mp4 } catch {
          # A busy recorder may refuse parallel playback. Try once more as a single stream.
          if ($want -le 30 -or $_.Exception.Message -match 'UNAUTHORIZED|UNSUPPORTED') { throw }
          $Context.Trace+=('PARALLEL '+$_.Exception.Message); Save-ClipByPlayback $Context $short $From $want $Mp4 600
        }
      }
      $Context.ClipMethod=$method; return
    } catch {
      $last=[string]$_.Exception.Message; if ($last -notmatch '^[A-Z0-9_]+$') { $last='HIKVISION_CLIP_FAILED' }; $outcome=$last
      Remove-Item -LiteralPath $Mp4 -Force -ErrorAction SilentlyContinue
      if ($last -eq 'HIKVISION_AUTH_FAILED') { throw $last }
    } finally { $Context.Trace+=('{0} {1} {2}s' -f $method,$outcome,[int]$watch.Elapsed.TotalSeconds) }
  }
  throw $last
}
function Save-HikvisionClip {
  [CmdletBinding()]param([hashtable]$Context,[int]$Channel,[DateTimeOffset]$StartAt,[DateTimeOffset]$EndAt,[string]$OutputPath)
  $seconds=($EndAt-$StartAt).TotalSeconds
  if ($seconds -le 0 -or $seconds -gt 600) { throw 'HIKVISION_INVALID_WINDOW' }
  if (!$Context.Ffmpeg -or !(Test-Path -LiteralPath $Context.Ffmpeg -PathType Leaf)) { throw 'FFMPEG_REQUIRED_FOR_BROWSER_PREVIEW' }
  if ($null -eq $Context.Offset) { [void](Get-HikvisionState $Context) }
  $track=Get-HikvisionTrack $Channel
  $label=Resolve-HikvisionTimeLabel $Context $track
  if (!$label) { throw 'HIKVISION_NO_RECENT_RECORDING' }
  $from=Get-LabelledTime $Context $StartAt $label; $to=Get-LabelledTime $Context $EndAt $label
  $segments=@(Find-HikvisionSegments $Context $track $StartAt $EndAt $label|Where-Object { $_.End -gt $from -and $_.Start -lt $to })
  if (!$segments.Count) { throw 'HIKVISION_RECORDING_NOT_FOUND' }
  if ($segments.Count -gt 6) { throw 'HIKVISION_TOO_MANY_SEGMENTS' }
  $Context.Trace=@()
  $work=Join-Path $Context.Temp ('hik-'+[Guid]::NewGuid().ToString('N')); New-Item -ItemType Directory -Path $work|Out-Null
  try {
    $parts=@()
    foreach ($segment in $segments) {
      $a=if ($segment.Start -gt $from) { $segment.Start } else { $from }; $b=if ($segment.End -lt $to) { $segment.End } else { $to }
      if (($b-$a).TotalSeconds -lt 1) { continue }
      $mp4=Join-Path $work ('part{0}.mp4' -f $parts.Count)
      Save-HikvisionPart $Context $segment $a $b $mp4
      $parts+=$mp4
    }
    if (!$parts.Count) { throw 'HIKVISION_RECORDING_NOT_FOUND' }
    $joinedPath=Join-Path $work 'joined.mp4'; Join-ClipFiles $Context $parts $joinedPath
    Move-Item -LiteralPath $joinedPath -Destination $OutputPath -Force
  } finally { Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue }
}
function Read-HikvisionZoneAlerts([string]$Text) {
  # Returns the zone detections of a stream fragment. Pictures and other events are ignored.
  $alerts=@()
  foreach ($match in [Regex]::Matches($Text,'<EventNotificationAlert[\s\S]*?</EventNotificationAlert>')) {
    try { $xml=Convert-HikvisionXml $match.Value } catch { continue }
    $type=[string](Get-HikvisionValue $xml 'eventType'); $kind=@{fielddetection='INTRUSION';linedetection='LINE';regionentrance='ENTRANCE';vmd='MOTION'}[$type.ToLowerInvariant()]
    if (!$kind -or (Get-HikvisionValue $xml 'eventState') -ne 'active') { continue }
    if (('{0} {1}' -f (Get-HikvisionValue $xml 'detectionTarget'),(Get-HikvisionValue $xml 'targetType')) -match 'vehicle' -and $match.Value -notmatch '>[^<]*human') { continue }
    $channel=0; $value=Get-HikvisionValue $xml 'channelID'; if (!$value) { $value=Get-HikvisionValue $xml 'dynChannelID' }
    if (![int]::TryParse([string]$value,[ref]$channel) -or $channel -lt 1 -or $channel -gt 256) { continue }
    $alerts+=[PSCustomObject]@{Channel=$channel;Type=$kind}
  }
  return $alerts
}
function Watch-HikvisionZones([hashtable]$Context,[scriptblock]$OnZone,[hashtable]$Status,[int]$StopAfterSeconds=0) {
  # Listens to the recorder's own detections. It never analyses video and never changes a rule.
  $clock=[Diagnostics.Stopwatch]::StartNew(); $seen=@{}
  while (!$StopAfterSeconds -or $clock.Elapsed.TotalSeconds -lt $StopAfterSeconds) {
    $response=$null; $source=$null; $pause=5
    try {
      Assert-HikvisionAuthOpen $Context
      $response=$Context.Client.GetAsync($Context.Base+'/ISAPI/Event/notification/alertStream',[Net.Http.HttpCompletionOption]::ResponseHeadersRead).GetAwaiter().GetResult()
      Assert-HikvisionStatus $Context ([int]$response.StatusCode) 'ALERTS'
      $source=$response.Content.ReadAsStreamAsync().GetAwaiter().GetResult(); $Status.State='ON'
      $buffer=New-Object byte[] 65536; $text=''; $task=$null; $silence=[Diagnostics.Stopwatch]::StartNew()
      while (!$StopAfterSeconds -or $clock.Elapsed.TotalSeconds -lt $StopAfterSeconds) {
        if (!$task) { $task=$source.ReadAsync($buffer,0,$buffer.Length) }
        if (!$task.Wait(1000)) { if ($silence.Elapsed.TotalSeconds -gt 90) { break }; continue }
        $count=$task.Result; $task=$null; $silence.Restart()
        if ($count -le 0) { break }
        $text+=[Text.Encoding]::GetEncoding(28591).GetString($buffer,0,$count)
        $end=$text.LastIndexOf('</EventNotificationAlert>')
        if ($end -ge 0) {
          foreach ($alert in @(Read-HikvisionZoneAlerts $text)) {
            # Every camera reports motion. Only the cameras chosen in MyWorkStation count.
            if (@($Status.Cameras) -notcontains [string]$alert.Channel) { continue }
            if ($Status.ContainsKey('Active')) { $Status.Active[[string]$alert.Channel]=[DateTime]::UtcNow }
            $now=$clock.Elapsed.TotalSeconds; $last=$seen[$alert.Channel]
            # The recorder repeats an active detection. One visit gives one message.
            $fresh=!$last -or (($now-$last.Active) -gt 20 -and ($now-$last.Sent) -gt 45)
            $seen[$alert.Channel]=@{Active=$now;Sent=$(if($fresh){$now}else{$last.Sent})}
            if ($fresh) { try { & $OnZone $alert } catch {} }
          }
          $text=$text.Substring($end+25)
        } elseif ($text.Length -gt 2097152) { $text=$text.Substring($text.Length-65536) }
      }
    } catch { $Status.State=if ($_.Exception.Message -match '^HIKVISION_[A-Z0-9_]+$') { $_.Exception.Message } else { 'RECONNECTING' }; if ($Status.State -match 'AUTH|PERMISSION|HTTP_4') { $pause=300 } }
    finally { if ($source) { try { $source.Dispose() } catch {} }; if ($response) { $response.Dispose() } }
    if (!$StopAfterSeconds) { Start-Sleep -Seconds $pause } else { Start-Sleep -Milliseconds 300 }
  }
}
Export-ModuleMember -Function Read-HikvisionZoneAlerts,Watch-HikvisionZones,New-HikvisionContext,Get-HikvisionState,Get-HikvisionTrack,Get-HikvisionSnapshot,Save-HikvisionClip
