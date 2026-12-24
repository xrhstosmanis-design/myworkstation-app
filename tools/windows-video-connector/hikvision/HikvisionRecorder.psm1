# Read-only Hikvision ISAPI client for the MyWorkStation Video Connector.
# Only device info, clock, snapshot, recording search and recording download are used.
Set-StrictMode -Version 2
Import-Module (Join-Path $PSScriptRoot 'HikvisionPreflight.psm1') -Force
$script:MaxDownloadBytes=512MB
$script:AuthPauseMinutes=35

function New-HikvisionContext([string]$Endpoint,[string]$Username,[string]$Password,[string]$FfmpegPath,[string]$TempPath) {
  $base=Get-HikvisionEndpoint $Endpoint
  $cache=New-Object Net.CredentialCache
  # Digest only: a Basic challenge must never receive the recorder password.
  $cache.Add([Uri]($base+'/'),'Digest',(New-Object Net.NetworkCredential($Username,$Password)))
  $handler=New-Object Net.Http.HttpClientHandler
  $handler.Credentials=$cache; $handler.PreAuthenticate=$false; $handler.AllowAutoRedirect=$false; $handler.UseProxy=$false
  $client=New-Object Net.Http.HttpClient($handler); $client.Timeout=[TimeSpan]::FromSeconds(20)
  return @{Base=$base;Username=$Username;Password=$Password;Client=$client;Ffmpeg=$FfmpegPath;Temp=$TempPath;AuthPausedUntil=$null;Offset=$null;TimeLabel=$null;TrackElement=$null}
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
function Save-HikvisionRecording([hashtable]$Context,[string]$PlaybackUri,[string]$Path) {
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
      $deadline=[Diagnostics.Stopwatch]::StartNew(); $total=[long]0; $buffer=New-Object byte[] 262144
      $source=$response.Content.ReadAsStreamAsync().GetAwaiter().GetResult(); $target=[IO.File]::Create($Path)
      try {
        while ($true) {
          $task=$source.ReadAsync($buffer,0,$buffer.Length)
          if (!$task.Wait(20000) -or $deadline.Elapsed.TotalSeconds -gt 240) { throw 'HIKVISION_DOWNLOAD_TIMEOUT' }
          if ($task.Result -le 0) { break }
          $total+=$task.Result
          if ($total -gt $script:MaxDownloadBytes) { throw 'HIKVISION_DOWNLOAD_TOO_LARGE' }
          $target.Write($buffer,0,$task.Result)
        }
      } finally { $target.Dispose(); $source.Dispose() }
      if (Test-RecordingFile $Path) { return }
    }
  } finally { if ($response) { $response.Dispose() }; $request.Dispose() }
  # Some firmware accepts this request only as GET with a body, which .NET Framework cannot send.
  Save-HikvisionRecordingWithCurl $Context $body $Path $status
}
function Save-HikvisionRecordingWithCurl([hashtable]$Context,[string]$Body,[string]$Path,[int]$PostStatus) {
  $curl=Get-Command curl.exe -CommandType Application -ErrorAction SilentlyContinue|Select-Object -First 1
  if (!$curl -and [IO.Path]::DirectorySeparatorChar -eq '/') { $curl=Get-Command curl -CommandType Application -ErrorAction SilentlyContinue|Select-Object -First 1 }
  if (!$curl) { throw ('HIKVISION_HTTP_{0}_DOWNLOAD' -f $PostStatus) }
  $bodyPath=$Path+'.xml'
  [IO.File]::WriteAllText($bodyPath,$Body,(New-Object Text.UTF8Encoding($false)))
  try {
    $login=($Context.Username+':'+$Context.Password).Replace('\','\\').Replace('"','\"')
    $arguments='-q -sS --noproxy "*" --digest -K - -X GET -H "Content-Type: application/xml" --data-binary "@{0}" --connect-timeout 10 --max-time 240 --max-filesize {1} -o "{2}" -w "%{{http_code}}" "{3}/ISAPI/ContentMgmt/download"' -f $bodyPath,$script:MaxDownloadBytes,$Path,$Context.Base
    # The password goes through standard input, never through the process command line.
    $result=Invoke-HiddenProcess $curl.Source $arguments 250000 ('user = "'+$login+'"')
    $code=0; [void][int]::TryParse($result.Output.Trim(),[ref]$code)
    if ($result.ExitCode -ne 0) { Write-Verbose $result.Errors; throw ('HIKVISION_DOWNLOAD_FAILED_'+$result.ExitCode) }
    Assert-HikvisionStatus $Context $code 'DOWNLOAD'
    if (!(Test-RecordingFile $Path)) { throw 'HIKVISION_DOWNLOAD_REFUSED' }
  } finally { Remove-Item -LiteralPath $bodyPath -Force -ErrorAction SilentlyContinue }
}
function Invoke-HiddenProcess([string]$File,[string]$Arguments,[int]$TimeoutMs,[string]$InputText='') {
  $info=New-Object Diagnostics.ProcessStartInfo
  $info.FileName=$File; $info.Arguments=$Arguments; $info.UseShellExecute=$false; $info.CreateNoWindow=$true
  $info.RedirectStandardOutput=$true; $info.RedirectStandardError=$true; $info.RedirectStandardInput=$true
  # .NET Framework writes a byte order mark to the new process when the console is UTF-8; curl rejects it.
  $encoding=$null
  if ($InputText) { try { $encoding=[Console]::InputEncoding; [Console]::InputEncoding=New-Object Text.UTF8Encoding($false) } catch { $encoding=$null } }
  try { $process=[Diagnostics.Process]::Start($info) } finally { if ($encoding) { try { [Console]::InputEncoding=$encoding } catch {} } }
  try {
    try { $process.PriorityClass=[Diagnostics.ProcessPriorityClass]::BelowNormal } catch {}
    $out=$process.StandardOutput.ReadToEndAsync(); $err=$process.StandardError.ReadToEndAsync()
    if ($InputText) {
      $bytes=(New-Object Text.UTF8Encoding($false)).GetBytes($InputText+"`n")
      $process.StandardInput.BaseStream.Write($bytes,0,$bytes.Length); $process.StandardInput.BaseStream.Flush()
    }
    $process.StandardInput.BaseStream.Close()
    if (!$process.WaitForExit($TimeoutMs)) { try { $process.Kill() } catch {}; [void]$process.WaitForExit(5000); throw 'PROCESS_TIMEOUT' }
    return @{ExitCode=$process.ExitCode;Output=$out.GetAwaiter().GetResult();Errors=$err.GetAwaiter().GetResult()}
  } finally { $process.Dispose() }
}
function Get-RecordingSeconds([hashtable]$Context,[string]$Path) {
  $probe=Invoke-HiddenProcess $Context.Ffmpeg ('-nostdin -hide_banner -i "{0}"' -f $Path) 20000
  if ($probe.Errors -match 'Duration: (\d+):(\d+):(\d+)') { return [int]$Matches[1]*3600+[int]$Matches[2]*60+[int]$Matches[3] }
  return $null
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
  $culture=[Globalization.CultureInfo]::InvariantCulture
  $work=Join-Path $Context.Temp ('hik-'+[Guid]::NewGuid().ToString('N')); New-Item -ItemType Directory -Path $work|Out-Null
  try {
    $parts=@()
    foreach ($segment in $segments) {
      $a=if ($segment.Start -gt $from) { $segment.Start } else { $from }; $b=if ($segment.End -lt $to) { $segment.End } else { $to }
      $want=[int][Math]::Ceiling(($b-$a).TotalSeconds); if ($want -lt 1) { continue }
      $raw=Join-Path $work ('part{0}.ps' -f $parts.Count); $mp4=Join-Path $work ('part{0}.mp4' -f $parts.Count)
      Save-HikvisionRecording $Context (Set-PlaybackRange $segment.Uri $a $b) $raw
      $length=Get-RecordingSeconds $Context $raw; $seek=''
      if ($null -ne $length -and $length -gt $want+15) {
        # The recorder ignored the range and sent the whole file: cut the requested part from it.
        $skip=[int]($a-$segment.Start).TotalSeconds
        if ($length -lt $skip+[Math]::Min(5,$want)) { throw 'HIKVISION_CLIP_RANGE_MISMATCH' }
        $seek='-ss '+$skip.ToString($culture)
      }
      $arguments='-y -nostdin -hide_banner -loglevel error -i "{0}" {1} -t {2} -map 0:v:0 -an -vf "scale=w=min(1280\,iw):h=-2,fps=15" -c:v libx264 -preset veryfast -crf 27 -pix_fmt yuv420p -threads 2 -movflags +faststart "{3}"' -f $raw,$seek,$(if($seek){$want}else{$want+10}),$mp4
      try { $result=Invoke-HiddenProcess $Context.Ffmpeg $arguments 180000 } catch { throw 'FFMPEG_TIMEOUT' }
      Remove-Item -LiteralPath $raw -Force -ErrorAction SilentlyContinue
      if ($result.ExitCode -ne 0 -or !(Test-Path -LiteralPath $mp4 -PathType Leaf) -or (Get-Item -LiteralPath $mp4).Length -lt 1024) { throw 'HIKVISION_CLIP_UNREADABLE' }
      $parts+=$mp4
    }
    if (!$parts.Count) { throw 'HIKVISION_RECORDING_NOT_FOUND' }
    if ($parts.Count -eq 1) { Move-Item -LiteralPath $parts[0] -Destination $OutputPath -Force; return }
    $list=Join-Path $work 'parts.txt'
    [IO.File]::WriteAllLines($list,[string[]]@($parts|ForEach-Object { "file '"+[IO.Path]::GetFileName($_)+"'" }),[Text.Encoding]::ASCII)
    $joined=Invoke-HiddenProcess $Context.Ffmpeg ('-y -nostdin -hide_banner -loglevel error -f concat -safe 1 -i "{0}" -c copy -an -movflags +faststart "{1}"' -f $list,$OutputPath) 60000
    if ($joined.ExitCode -ne 0) { throw 'FFMPEG_TRANSCODE_FAILED' }
  } finally { Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue }
}
Export-ModuleMember -Function New-HikvisionContext,Get-HikvisionState,Get-HikvisionTrack,Get-HikvisionSnapshot,Save-HikvisionClip
