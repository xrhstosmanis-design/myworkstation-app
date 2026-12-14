param([switch]$Once)
$ErrorActionPreference="Stop"
Add-Type -AssemblyName System.Security
Add-Type -AssemblyName System.Net.Http
$Version="1.0.0"
$Root=Split-Path -Parent $MyInvocation.MyCommand.Path
$ConfigPath=Join-Path $Root "video-connector.config.json"
$LogPath=Join-Path $Root "video-connector.log"
$TempPath=Join-Path $Root "temp"

function Write-SafeLog([string]$Message){
  $safe=[string]$Message
  Add-Content -LiteralPath $LogPath -Value (("{0:yyyy-MM-dd HH:mm:ss} Europe/Athens {1}" -f ([TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([DateTimeOffset]::UtcNow,"GTB Standard Time")),$safe).Substring(0,[Math]::Min(900,("{0:yyyy-MM-dd HH:mm:ss} Europe/Athens {1}" -f ([TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([DateTimeOffset]::UtcNow,"GTB Standard Time")),$safe).Length))) -Encoding UTF8
  $lines=Get-Content -LiteralPath $LogPath -ErrorAction SilentlyContinue;if($lines.Count -gt 1200){$lines[-600..-1]|Set-Content -LiteralPath $LogPath -Encoding UTF8}
}
function Unprotect([string]$Cipher){$bytes=[Convert]::FromBase64String($Cipher);$plain=[Security.Cryptography.ProtectedData]::Unprotect($bytes,$null,[Security.Cryptography.DataProtectionScope]::LocalMachine);return [Text.Encoding]::UTF8.GetString($plain)}
function Invoke-Backend([string]$Path,[object]$Body){
  try{return Invoke-RestMethod -Uri ($script:Config.apiBase.TrimEnd("/")+$Path) -Method Post -Headers @{Authorization="Bearer $script:Token"} -ContentType "application/json; charset=utf-8" -Body ($Body|ConvertTo-Json -Depth 10 -Compress) -TimeoutSec 90}
  catch{
    $detail=$_.Exception.Message
    try{if($_.ErrorDetails.Message){$detail=$_.ErrorDetails.Message}}catch{}
    throw ("BACKEND_REQUEST_FAILED {0}: {1}" -f $Path,$detail)
  }
}
function New-NvrClient(){
  $handler=New-Object Net.Http.HttpClientHandler;$handler.Credentials=New-Object Net.NetworkCredential($script:NvrCredential.username,$script:NvrCredential.password);$handler.PreAuthenticate=$false;$handler.AllowAutoRedirect=$false
  $client=New-Object Net.Http.HttpClient($handler);$client.Timeout=[TimeSpan]::FromSeconds(20);return $client
}
function Xml-Escape([string]$Value){return [Security.SecurityElement]::Escape($Value)}
function New-OnvifEnvelope([string]$Body){$created=[DateTime]::UtcNow.ToString("yyyy-MM-ddTHH:mm:ss.fffZ");$nonce=New-Object byte[] 20;[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($nonce);$createdBytes=[Text.Encoding]::UTF8.GetBytes($created);$passwordBytes=[Text.Encoding]::UTF8.GetBytes([string]$script:NvrCredential.password);$digestInput=New-Object byte[] ($nonce.Length+$createdBytes.Length+$passwordBytes.Length);[Array]::Copy($nonce,0,$digestInput,0,$nonce.Length);[Array]::Copy($createdBytes,0,$digestInput,$nonce.Length,$createdBytes.Length);[Array]::Copy($passwordBytes,0,$digestInput,$nonce.Length+$createdBytes.Length,$passwordBytes.Length);$digest=[Convert]::ToBase64String([Security.Cryptography.SHA1]::Create().ComputeHash($digestInput));$security='<wsse:Security s:mustUnderstand="1"><wsse:UsernameToken><wsse:Username>'+$(Xml-Escape $script:NvrCredential.username)+'</wsse:Username><wsse:Password Type="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordDigest">'+$digest+'</wsse:Password><wsse:Nonce EncodingType="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary">'+[Convert]::ToBase64String($nonce)+'</wsse:Nonce><wsu:Created>'+$created+'</wsu:Created></wsse:UsernameToken></wsse:Security>';return '<?xml version="1.0" encoding="UTF-8"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:tds="http://www.onvif.org/ver10/device/wsdl" xmlns:trt="http://www.onvif.org/ver10/media/wsdl" xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd" xmlns:wsu="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd"><s:Header>'+$security+'</s:Header><s:Body>'+$Body+'</s:Body></s:Envelope>'}
function Invoke-Onvif([string]$Path,[string]$Body){$content=New-Object Net.Http.StringContent((New-OnvifEnvelope $Body),[Text.Encoding]::UTF8,"application/soap+xml");try{$response=$script:NvrClient.PostAsync(($script:Config.nvrEndpoint.TrimEnd("/")+$Path),$content).GetAwaiter().GetResult();$xml=$response.Content.ReadAsStringAsync().GetAwaiter().GetResult();if(!$response.IsSuccessStatusCode){throw "ONVIF_$([int]$response.StatusCode)"};return $xml}finally{$content.Dispose()}}
function Onvif-Value([string]$Xml,[string]$Name){try{[xml]$doc=$Xml;$nodes=$doc.SelectNodes("//*[local-name()='$Name']");if($nodes -and $nodes.Count -gt 0){return [Net.WebUtility]::HtmlDecode($nodes[0].InnerText.Trim())}}catch{};return $null}
function Invoke-NvrBytes([string]$Path){
  $uri=$script:Config.nvrEndpoint.TrimEnd("/")+$Path;$response=$script:NvrClient.GetAsync($uri).GetAwaiter().GetResult()
  if(!$response.IsSuccessStatusCode){$stage="NVR_REQUEST";if($Path.Contains("action=findFile")){$stage="FIND_FILE"}elseif($Path.Contains("action=findNextFile")){$stage="FIND_NEXT"}elseif($Path.Contains("loadfile.cgi")){$stage="LOAD_FILE"}elseif($Path.Contains("factory.create")){$stage="CREATE_SEARCH"};throw ("NVR_HTTP_{0}_{1}" -f [int]$response.StatusCode,$stage)}
  return $response.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
}
function Invoke-NvrAbsoluteBytes([string]$Uri){$response=$script:NvrClient.GetAsync($Uri).GetAwaiter().GetResult();if(!$response.IsSuccessStatusCode){throw "NVR_HTTP_$([int]$response.StatusCode)"};return $response.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()}
function Invoke-NvrText([string]$Path){return [Text.Encoding]::UTF8.GetString((Invoke-NvrBytes $Path))}
function Parse-Dahua([string]$Text){$result=@{};foreach($line in ($Text -split [Environment]::NewLine)){$pos=$line.IndexOf("=");if($pos -gt 0){$result[$line.Substring(0,$pos).Trim()]=$line.Substring($pos+1).Trim()}};return $result}
function Get-NvrState(){
  $watch=[Diagnostics.Stopwatch]::StartNew();if($script:Config.protocol -eq "ONVIF"){$deviceXml=Invoke-Onvif "/onvif/device_service" "<tds:GetDeviceInformation/>";$timeXml=Invoke-Onvif "/onvif/device_service" "<tds:GetSystemDateAndTime/>";$utcBlock=$timeXml;$rawTime=("{0:D4}-{1:D2}-{2:D2} {3:D2}:{4:D2}:{5:D2}" -f [int](Onvif-Value $utcBlock "Year"),[int](Onvif-Value $utcBlock "Month"),[int](Onvif-Value $utcBlock "Day"),[int](Onvif-Value $utcBlock "Hour"),[int](Onvif-Value $utcBlock "Minute"),[int](Onvif-Value $utcBlock "Second"));$info=@{deviceType=(Onvif-Value $deviceXml "Model");serialNumber=(Onvif-Value $deviceXml "SerialNumber");softwareVersion=(Onvif-Value $deviceXml "FirmwareVersion")};$watch.Stop();$nvrTime=[DateTimeOffset]::ParseExact(($rawTime+" +00:00"),"yyyy-MM-dd HH:mm:ss zzz",[Globalization.CultureInfo]::InvariantCulture)}else{$info=Parse-Dahua (Invoke-NvrText "/cgi-bin/magicBox.cgi?action=getSystemInfo");$timeData=Parse-Dahua (Invoke-NvrText "/cgi-bin/global.cgi?action=getCurrentTime");$watch.Stop();$rawTime=$timeData.time;if(!$rawTime){$rawTime=$timeData.'result.time'};if(!$rawTime){$rawTime=$timeData.result};if(!$rawTime){throw "NVR_TIME_UNAVAILABLE"};$local=[DateTime]::ParseExact([string]$rawTime,"yyyy-MM-dd HH:mm:ss",[Globalization.CultureInfo]::InvariantCulture);try{$zone=[TimeZoneInfo]::FindSystemTimeZoneById("GTB Standard Time")}catch{$zone=[TimeZoneInfo]::Local};$offset=$zone.GetUtcOffset($local);$nvrTime=New-Object DateTimeOffset($local,$offset)}
  return @{latencyMs=[int]$watch.ElapsedMilliseconds;nvrTime=$nvrTime.ToString("o");systemTime=[DateTimeOffset]::UtcNow.ToString("o");deviceInfo=@{deviceType=$info.deviceType;serialNumber=$info.serialNumber;softwareVersion=$info.softwareVersion}}
}
function Get-SnapshotBytes([int]$Channel){if($script:Config.protocol -ne "ONVIF"){return Invoke-NvrBytes ("/cgi-bin/snapshot.cgi?channel={0}" -f $Channel)};$profiles=Invoke-Onvif "/onvif/media_service" "<trt:GetProfiles/>";$tokens=@([Regex]::Matches($profiles,'<(?:\w+:)?Profiles\b[^>]*token="([^"]+)"')|ForEach-Object{$_.Groups[1].Value});if(!$tokens.Count){throw "ONVIF_PROFILE_MISSING"};$token=$tokens[[Math]::Min($Channel,$tokens.Count-1)];$snapshot=Invoke-Onvif "/onvif/media_service" ("<trt:GetSnapshotUri><trt:ProfileToken>{0}</trt:ProfileToken></trt:GetSnapshotUri>" -f (Xml-Escape $token));$uri=Onvif-Value $snapshot "Uri";if(!$uri){throw "ONVIF_SNAPSHOT_URI_MISSING"};return Invoke-NvrAbsoluteBytes $uri}
function Get-Channel([object]$Command){$value=$Command.cameraKey;$number=0;$streamRef=[string]$Command.payload.streamReference;if($streamRef -and [int]::TryParse($streamRef,[ref]$number)){$value=$streamRef};$number=0;if([int]::TryParse([string]$value,[ref]$number)){return [Math]::Max(0,$number)};return 0}
function Upload-Artifact([object]$Command,[string]$Path,[string]$Kind,[string]$MimeType){
  $bytes=[IO.File]::ReadAllBytes($Path);if($bytes.Length -gt 75MB){throw "ARTIFACT_TOO_LARGE"};$sha=[BitConverter]::ToString(([Security.Cryptography.SHA256]::Create().ComputeHash($bytes))).Replace("-","").ToLowerInvariant();$chunkSize=4MB;$count=[Math]::Ceiling($bytes.Length/$chunkSize)
  for($index=0;$index -lt $count;$index++){$length=[Math]::Min($chunkSize,$bytes.Length-($index*$chunkSize));$chunk=New-Object byte[] $length;[Array]::Copy($bytes,$index*$chunkSize,$chunk,0,$length);$final=$index -eq ($count-1);Invoke-Backend ("/api/cloud/v1/device/video/commands/{0}/chunks" -f $Command.id) @{kind=$Kind;cameraKey=$Command.cameraKey;mimeType=$MimeType;filename=[IO.Path]::GetFileName($Path);chunkIndex=$index;chunkBase64=[Convert]::ToBase64String($chunk);final=$final;sha256=$(if($final){$sha}else{$null});totalBytes=$(if($final){$bytes.Length}else{$null})}|Out-Null}
}
function Complete-Command([object]$Command,[hashtable]$Result){Invoke-Backend ("/api/cloud/v1/device/video/commands/{0}/complete" -f $Command.id) @{result=$Result}|Out-Null}
function Fail-Command([object]$Command,[string]$Code){try{$safeCode=[string]$Code;if([string]::IsNullOrWhiteSpace($safeCode)){$safeCode="COMMAND_FAILED"};if($safeCode.Length -gt 120){$safeCode=$safeCode.Substring(0,120)};Invoke-Backend ("/api/cloud/v1/device/video/commands/{0}/fail" -f $Command.id) @{errorCode=$safeCode}|Out-Null}catch{Write-SafeLog "COMMAND failure report deferred"}}
# Opt-in on a dedicated LAB connector. Limit ffmpeg.exe outbound traffic to
# the approved camera: the RTSP demuxer can follow server redirects.
function Save-LabRtspSnapshot([object]$Settings,[string]$Path) {
  $cameraIp=[string]$Settings.cameraIp
  $ip=$null
  if(![Net.IPAddress]::TryParse($cameraIp,[ref]$ip) -or
      $ip.AddressFamily -ne [Net.Sockets.AddressFamily]::InterNetwork -or
      $ip.ToString() -cne $cameraIp) {
    throw "LAB_RTSP_INVALID_IPV4"
  }
  $octets=$ip.GetAddressBytes()
  if(!($octets[0] -eq 10 -or
      ($octets[0] -eq 172 -and $octets[1] -ge 16 -and $octets[1] -le 31) -or
      ($octets[0] -eq 192 -and $octets[1] -eq 168))) {
    throw "LAB_RTSP_PRIVATE_IPV4_REQUIRED"
  }
  if(!$script:Config.ffmpegPath -or !(Test-Path -LiteralPath $script:Config.ffmpegPath -PathType Leaf)) {
    throw "FFMPEG_REQUIRED_FOR_BROWSER_PREVIEW"
  }

  $endpoint="rtsp://${cameraIp}:554/"
  $arguments=@("-y","-nostdin","-hide_banner","-loglevel","error",
    "-protocol_whitelist","tcp","-rtsp_transport","tcp","-allowed_media_types","video",
    "-i",$endpoint,"-map","0:v:0","-frames:v","1","-vf","scale=320:180",
    "-threads","1","-c:v","mjpeg","-f","image2","-update","1",('"{0}"' -f $Path))
  $ffmpeg=Start-Process -FilePath $script:Config.ffmpegPath -ArgumentList $arguments -PassThru -WindowStyle Hidden
  try {
    if(!$ffmpeg.WaitForExit(8000)) {
      $ffmpeg.Kill()
      [void]$ffmpeg.WaitForExit(2000)
      throw "LAB_RTSP_FRAME_TIMEOUT"
    }
    if($ffmpeg.ExitCode -ne 0 -or !(Test-Path -LiteralPath $Path -PathType Leaf)) {
      throw "LAB_RTSP_FRAME_UNAVAILABLE"
    }
    $size=(Get-Item -LiteralPath $Path).Length
    if($size -lt 4 -or $size -gt 128KB) {
      throw "LAB_RTSP_INVALID_JPEG"
    }
    $bytes=[IO.File]::ReadAllBytes($Path)
    if($bytes[0] -ne 255 -or $bytes[1] -ne 216 -or
        $bytes[$size-2] -ne 255 -or $bytes[$size-1] -ne 217) {
      throw "LAB_RTSP_INVALID_JPEG"
    }
  } finally {
    $ffmpeg.Dispose()
  }
}
function Start-JumboBuffer {
  if($script:JumboBuffer -and !$script:JumboBuffer.HasExited){return}
  if($script:JumboBuffer){$script:JumboBuffer.Dispose()}
  if($script:JumboBufferPath){Remove-Item -LiteralPath $script:JumboBufferPath -Recurse -Force}
  $script:JumboBufferPath=Join-Path $TempPath ("jumbo-buffer-"+[Guid]::NewGuid().ToString("N"))
  New-Item -ItemType Directory -Path $script:JumboBufferPath | Out-Null
  $arguments=@("-nostdin","-hide_banner","-loglevel","error","-protocol_whitelist","tcp",
    "-rtsp_transport","tcp","-allowed_media_types","video","-timeout","5000000",
    "-i","rtsp://192.168.1.46:554/","-map","0:v:0","-vf","scale=640:-2,fps=12",
    "-c:v","libx264","-preset","veryfast","-pix_fmt","yuv420p","-g","24","-sc_threshold","0",
    "-an","-f","hls","-hls_time","2","-hls_list_size","30","-hls_delete_threshold","4",
    "-hls_flags","delete_segments+program_date_time+temp_file","index.m3u8")
  $script:JumboBuffer=Start-Process -FilePath $script:Config.ffmpegPath -ArgumentList $arguments -WorkingDirectory $script:JumboBufferPath -WindowStyle Hidden -PassThru
}
function Get-JumboBufferSegments {
  if(!$script:JumboBufferPath){return}
  $playlist=Join-Path $script:JumboBufferPath "index.m3u8"
  if(!(Test-Path -LiteralPath $playlist -PathType Leaf)){return}
  $duration=0
  $start=$null
  foreach($line in (Get-Content -LiteralPath $playlist -ErrorAction SilentlyContinue)){
    if($line -match '^#EXTINF:([0-9.]+),'){
      $duration=[double]::Parse($Matches[1],[Globalization.CultureInfo]::InvariantCulture)
    }elseif($line -match '^#EXT-X-PROGRAM-DATE-TIME:(.+)
  try{
    if($script:JumboMode -and $Command.commandType -eq "CLIP"){
      if($Command.payload.jumboLabStoreId -cne $script:Config.storeId -or
          $Command.cameraKey -cne $script:Config.labRtspSnapshot.cameraKey -or !$Command.videoEventId){
        throw "LAB_RTSP_CAMERA_NOT_APPROVED"
      }
      if(!$Command.payload.eventAt -or ($Command.payload.bufferedClip -ne $true -and ([DateTimeOffset]::UtcNow - [DateTimeOffset]::Parse($Command.payload.eventAt)).TotalSeconds -ge 5)){throw "LAB_RTSP_EVENT_EXPIRED"}
      $path=Join-Path $TempPath (([Guid]::NewGuid().ToString("N"))+".mp4")
      if($Command.payload.bufferedClip -eq $true){
        try{
          Save-JumboBufferedClip ([DateTimeOffset]::Parse($Command.payload.eventAt)) $path
          Upload-Artifact $Command $path "CLIP" "video/mp4"
        }finally{Remove-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue}
        return
      }
      $arguments=@("-n","-nostdin","-hide_banner","-loglevel","error",
        "-protocol_whitelist","tcp","-rtsp_transport","tcp","-allowed_media_types","video","-timeout","5000000",
        "-i","rtsp://192.168.1.46:554/","-t","10","-map","0:v:0","-vf","scale=640:-2",
        "-c:v","libx264","-preset","veryfast","-pix_fmt","yuv420p","-an","-movflags","+faststart",('"{0}"' -f $path))
      try {
        $process=Start-Process -FilePath $script:Config.ffmpegPath -ArgumentList $arguments -PassThru -WindowStyle Hidden
        try {
          if(!$process.WaitForExit(22000)){
            $process.Kill()
            [void]$process.WaitForExit(2000)
            throw "LAB_RTSP_CLIP_TIMEOUT"
          }
          if($process.ExitCode -ne 0 -or !(Test-Path -LiteralPath $path -PathType Leaf)){throw "LAB_RTSP_CLIP_FAILED"}
          if((Get-Item -LiteralPath $path).Length -gt 4MB){throw "LAB_RTSP_CLIP_TOO_LARGE"}
          Upload-Artifact $Command $path "CLIP" "video/mp4"
        } finally {$process.Dispose()}
      } finally {Remove-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue}
      return
    }
    if($script:JumboMode -and $Command.commandType -ne "SNAPSHOT"){throw "LAB_RTSP_COMMAND_NOT_SUPPORTED"}
    if($Command.commandType -eq "HEALTH"){$state=Get-NvrState;Complete-Command $Command @{nvrOnline=$true;latencyMs=$state.latencyMs;deviceInfo=$state.deviceInfo};return}
    $channel=Get-Channel $Command
    if($Command.commandType -eq "SNAPSHOT"){
      $labSnapshot=$script:Config.labRtspSnapshot
      if($script:JumboMode -or $Command.payload.jumboLabStoreId) {
        if(!$script:JumboMode -or !$labSnapshot.cameraKey -or
            $Command.cameraKey -cne $labSnapshot.cameraKey) {throw "LAB_RTSP_CAMERA_NOT_APPROVED"}
        $apiUri=[uri]$script:Config.apiBase
        if($apiUri.GetLeftPart([UriPartial]::Authority) -cne "https://myworkstation-app.onrender.com" -or
            $apiUri.GetLeftPart([UriPartial]::Authority) -cne $labSnapshot.apiOrigin -or
            $Command.payload.jumboLabStoreId -cne "cmtpopbgo000trhb5ng9ytiru") {
          throw "LAB_RTSP_BACKEND_NOT_APPROVED"
        }
        $path=Join-Path $TempPath (([Guid]::NewGuid().ToString("N"))+".jpg")
        try {
          Save-LabRtspSnapshot $labSnapshot $path
          Upload-Artifact $Command $path "SNAPSHOT" "image/jpeg"
        } finally {
          Remove-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue
        }
        return
      }
      $path=Join-Path $TempPath ($Command.id+".jpg")
      [IO.File]::WriteAllBytes($path,(Get-SnapshotBytes $channel))
      Upload-Artifact $Command $path "SNAPSHOT" "image/jpeg"
      Remove-Item -LiteralPath $path -Force
      return
    }
    if($Command.commandType -eq "CLIP"){
      try{$athens=[TimeZoneInfo]::FindSystemTimeZoneById("GTB Standard Time")}catch{$athens=[TimeZoneInfo]::Local}
      $start=[TimeZoneInfo]::ConvertTime([DateTimeOffset]::Parse($Command.payload.startAt),$athens).ToString("yyyy-MM-dd HH:mm:ss")
      $end=[TimeZoneInfo]::ConvertTime([DateTimeOffset]::Parse($Command.payload.endAt),$athens).ToString("yyyy-MM-dd HH:mm:ss")
      $searchObject=(Parse-Dahua (Invoke-NvrText "/cgi-bin/mediaFileFind.cgi?action=factory.create")).result
      if(!$searchObject){throw "DAHUA_MEDIA_SEARCH_CREATE_FAILED"}
      try{
        $findPath="/cgi-bin/mediaFileFind.cgi?action=findFile&object={0}&condition.Channel={1}&condition.StartTime={2}&condition.EndTime={3}&condition.Types[0]=dav" -f $searchObject,$channel,$start.Replace(" ","%20"),$end.Replace(" ","%20")
        $findResponse=Invoke-NvrText $findPath
        if(([string]$findResponse).Trim() -ne "OK"){throw "DAHUA_MEDIA_SEARCH_FAILED"}
        $nextResponse=Invoke-NvrText ("/cgi-bin/mediaFileFind.cgi?action=findNextFile&object={0}&count=10" -f $searchObject)
        $found=0
        foreach($line in ([string]$nextResponse -split [Environment]::NewLine)){if($line.StartsWith("found=")){[int]::TryParse($line.Substring(6).Trim(),[ref]$found)|Out-Null;break}}
        if($found -lt 1){throw "DAHUA_RECORDING_NOT_FOUND"}
      }finally{
        if($searchObject){
          try{Invoke-NvrText ("/cgi-bin/mediaFileFind.cgi?action=close&object={0}" -f $searchObject)|Out-Null}catch{}
          try{Invoke-NvrText ("/cgi-bin/mediaFileFind.cgi?action=destroy&object={0}" -f $searchObject)|Out-Null}catch{}
        }
      }
      $dav=Join-Path $TempPath ($Command.id+".dav")
      [IO.File]::WriteAllBytes($dav,(Invoke-NvrBytes ("/cgi-bin/loadfile.cgi?action=startLoad&channel={0}&startTime={1}&endTime={2}&subtype=0" -f $channel,[Uri]::EscapeDataString($start),[Uri]::EscapeDataString($end))))
      if(!$script:Config.ffmpegPath -or !(Test-Path -LiteralPath $script:Config.ffmpegPath)){throw "FFMPEG_REQUIRED_FOR_BROWSER_PREVIEW"}
      $mp4=Join-Path $TempPath ($Command.id+".mp4")
      $ffmpegArgs=@("-y","-nostdin","-i",$dav,"-c:v","libx264","-preset","veryfast","-an","-movflags","+faststart",$mp4)
      $ffmpeg=Start-Process -FilePath $script:Config.ffmpegPath -ArgumentList $ffmpegArgs -PassThru -WindowStyle Hidden
      if(!$ffmpeg.WaitForExit(60000)){try{$ffmpeg.Kill()}catch{};try{$ffmpeg.WaitForExit(5000)}catch{};throw "FFMPEG_TIMEOUT"}
      if($ffmpeg.ExitCode -ne 0 -or !(Test-Path -LiteralPath $mp4)){throw "FFMPEG_TRANSCODE_FAILED"}
      Upload-Artifact $Command $mp4 "CLIP" "video/mp4"
      Remove-Item -LiteralPath $dav -Force -ErrorAction SilentlyContinue
      Remove-Item -LiteralPath $mp4 -Force -ErrorAction SilentlyContinue
      return
    }
    throw "UNKNOWN_COMMAND"
  }catch{Write-SafeLog ("COMMAND {0} failed: {1}" -f $Command.commandType,$_.Exception.Message);Fail-Command $Command $_.Exception.Message}
}
if(!(Test-Path -LiteralPath $ConfigPath)){throw "Video Connector configuration is missing."}
$script:Config=Get-Content -LiteralPath $ConfigPath -Raw|ConvertFrom-Json
$script:JumboMode=$script:Config.protocol -ceq "JUMBO_RTSP"
if($script:JumboMode -and ($script:Config.apiBase.TrimEnd("/") -cne "https://myworkstation-app.onrender.com" -or
    $script:Config.storeId -cne "cmtpopbgo000trhb5ng9ytiru" -or
    $script:Config.labRtspSnapshot.cameraIp -cne "192.168.1.46" -or
    !$script:Config.labRtspSnapshot.cameraKey -or
    $script:Config.labRtspSnapshot.apiOrigin -cne "https://myworkstation-app.onrender.com")) {
  throw "LAB_RTSP_BACKEND_NOT_APPROVED"
}
$script:Token=Unprotect $script:Config.protectedToken
if(!$script:JumboMode){
  $script:NvrCredential=(Unprotect $script:Config.protectedNvrCredential)|ConvertFrom-Json
  $script:NvrClient=New-NvrClient
}
New-Item -ItemType Directory -Path $TempPath -Force|Out-Null
$deviceName=if($script:JumboMode){"Jumbo LAB Connector - "+$env:COMPUTERNAME}else{"KAT Video Connector - "+$env:COMPUTERNAME}
$cameraKeys=@(if($script:JumboMode){$script:Config.labRtspSnapshot.cameraKey})
try{Invoke-Backend "/api/cloud/v1/device/video/register" @{version=$Version;protocol=$script:Config.protocol;deviceName=$deviceName;cameraKeys=$cameraKeys;capabilities=@{health=$true;time=(!$script:JumboMode);snapshot=$true;clip=$true}}|Out-Null}catch{Write-SafeLog ("REGISTER deferred: "+$_.Exception.Message)}
$bufferedCommands=New-Object "System.Collections.Generic.Queue[object]"
try{
do{
  $state=$null
  $errorCode=$null
  $rtspReady=$false
  if($script:JumboMode){
    $rtspReady=[bool]($script:Config.ffmpegPath -and (Test-Path -LiteralPath $script:Config.ffmpegPath -PathType Leaf))
    if(!$rtspReady){$errorCode="FFMPEG_REQUIRED_FOR_BROWSER_PREVIEW"}
  }else{
    try{$state=Get-NvrState}catch{$errorCode="NVR_HEALTH_FAILED";Write-SafeLog ("NVR health failed: "+$_.Exception.Message)}
  }
  $heartbeatBody=@{version=$Version;processRunning=$true;nvrOnline=($null -ne $state);protocol=$script:Config.protocol;errorCode=$errorCode}
  if($script:JumboMode){
    $heartbeatBody.rtspReady=$rtspReady
    $heartbeatBody.eventClipReady=$rtspReady
    if($rtspReady -and !$Once){
      try{
        Start-JumboBuffer
        $segments=@(Get-JumboBufferSegments)
        $now=[DateTimeOffset]::UtcNow
        $heartbeatBody.bufferedClipReady=$segments.Count -gt 0 -and
          $segments[0].Start -le $now.AddSeconds(-12) -and $segments[-1].End -ge $now.AddSeconds(-6)
      }catch{Write-SafeLog "Jumbo buffer unavailable"}
    }
  }
  if($null -ne $state){$heartbeatBody.latencyMs=$state.latencyMs;$heartbeatBody.nvrTime=$state.nvrTime;$heartbeatBody.systemTime=$state.systemTime;$heartbeatBody.deviceInfo=$state.deviceInfo}
  try{$heartbeat=Invoke-Backend "/api/cloud/v1/device/video/heartbeat" $heartbeatBody;foreach($command in @($heartbeat.commands)){if($script:JumboMode -and $command.payload.bufferedClip -eq $true){$bufferedCommands.Enqueue($command)}else{Invoke-Command $command}};Write-SafeLog ("HEARTBEAT OK nvrOnline={0} commands={1}" -f ($null -ne $state),@($heartbeat.commands).Count)}catch{Write-SafeLog ("HEARTBEAT failed: "+$_.Exception.Message)}
  if($bufferedCommands.Count){
    $nextCommand=$bufferedCommands.Peek()
    $eventAt=[DateTimeOffset]::Parse($nextCommand.payload.eventAt)
    if([DateTimeOffset]::UtcNow -ge $eventAt.AddSeconds(22)){
      Invoke-Command ($bufferedCommands.Dequeue())
    }
  }
  if(!$Once){Start-Sleep -Seconds $(if($script:JumboMode){1}else{30})}
}while(!$Once)
}finally{
  if($script:JumboBuffer){
    if(!$script:JumboBuffer.HasExited){$script:JumboBuffer.Kill();[void]$script:JumboBuffer.WaitForExit(2000)}
    $script:JumboBuffer.Dispose()
  }
  if($script:JumboBufferPath){Remove-Item -LiteralPath $script:JumboBufferPath -Recurse -Force -ErrorAction SilentlyContinue}
  if($script:NvrClient){$script:NvrClient.Dispose()}
}
){
      $start=[DateTimeOffset]::Parse($Matches[1],[Globalization.CultureInfo]::InvariantCulture)
    }elseif($line -match '^index[0-9]+\.ts
  try{
    if($script:JumboMode -and $Command.commandType -eq "CLIP"){
      if($Command.payload.jumboLabStoreId -cne $script:Config.storeId -or
          $Command.cameraKey -cne $script:Config.labRtspSnapshot.cameraKey -or !$Command.videoEventId){
        throw "LAB_RTSP_CAMERA_NOT_APPROVED"
      }
      if(!$Command.payload.eventAt -or ([DateTimeOffset]::UtcNow - [DateTimeOffset]::Parse($Command.payload.eventAt)).TotalSeconds -ge 5){throw "LAB_RTSP_EVENT_EXPIRED"}
      $path=Join-Path $TempPath (([Guid]::NewGuid().ToString("N"))+".mp4")
      $arguments=@("-n","-nostdin","-hide_banner","-loglevel","error",
        "-protocol_whitelist","tcp","-rtsp_transport","tcp","-allowed_media_types","video","-timeout","5000000",
        "-i","rtsp://192.168.1.46:554/","-t","10","-map","0:v:0","-vf","scale=640:-2",
        "-c:v","libx264","-preset","veryfast","-pix_fmt","yuv420p","-an","-movflags","+faststart",('"{0}"' -f $path))
      try {
        $process=Start-Process -FilePath $script:Config.ffmpegPath -ArgumentList $arguments -PassThru -WindowStyle Hidden
        try {
          if(!$process.WaitForExit(22000)){
            $process.Kill()
            [void]$process.WaitForExit(2000)
            throw "LAB_RTSP_CLIP_TIMEOUT"
          }
          if($process.ExitCode -ne 0 -or !(Test-Path -LiteralPath $path -PathType Leaf)){throw "LAB_RTSP_CLIP_FAILED"}
          if((Get-Item -LiteralPath $path).Length -gt 4MB){throw "LAB_RTSP_CLIP_TOO_LARGE"}
          Upload-Artifact $Command $path "CLIP" "video/mp4"
        } finally {$process.Dispose()}
      } finally {Remove-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue}
      return
    }
    if($script:JumboMode -and $Command.commandType -ne "SNAPSHOT"){throw "LAB_RTSP_COMMAND_NOT_SUPPORTED"}
    if($Command.commandType -eq "HEALTH"){$state=Get-NvrState;Complete-Command $Command @{nvrOnline=$true;latencyMs=$state.latencyMs;deviceInfo=$state.deviceInfo};return}
    $channel=Get-Channel $Command
    if($Command.commandType -eq "SNAPSHOT"){
      $labSnapshot=$script:Config.labRtspSnapshot
      if($script:JumboMode -or $Command.payload.jumboLabStoreId) {
        if(!$script:JumboMode -or !$labSnapshot.cameraKey -or
            $Command.cameraKey -cne $labSnapshot.cameraKey) {throw "LAB_RTSP_CAMERA_NOT_APPROVED"}
        $apiUri=[uri]$script:Config.apiBase
        if($apiUri.GetLeftPart([UriPartial]::Authority) -cne "https://myworkstation-app.onrender.com" -or
            $apiUri.GetLeftPart([UriPartial]::Authority) -cne $labSnapshot.apiOrigin -or
            $Command.payload.jumboLabStoreId -cne "cmtpopbgo000trhb5ng9ytiru") {
          throw "LAB_RTSP_BACKEND_NOT_APPROVED"
        }
        $path=Join-Path $TempPath (([Guid]::NewGuid().ToString("N"))+".jpg")
        try {
          Save-LabRtspSnapshot $labSnapshot $path
          Upload-Artifact $Command $path "SNAPSHOT" "image/jpeg"
        } finally {
          Remove-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue
        }
        return
      }
      $path=Join-Path $TempPath ($Command.id+".jpg")
      [IO.File]::WriteAllBytes($path,(Get-SnapshotBytes $channel))
      Upload-Artifact $Command $path "SNAPSHOT" "image/jpeg"
      Remove-Item -LiteralPath $path -Force
      return
    }
    if($Command.commandType -eq "CLIP"){
      try{$athens=[TimeZoneInfo]::FindSystemTimeZoneById("GTB Standard Time")}catch{$athens=[TimeZoneInfo]::Local}
      $start=[TimeZoneInfo]::ConvertTime([DateTimeOffset]::Parse($Command.payload.startAt),$athens).ToString("yyyy-MM-dd HH:mm:ss")
      $end=[TimeZoneInfo]::ConvertTime([DateTimeOffset]::Parse($Command.payload.endAt),$athens).ToString("yyyy-MM-dd HH:mm:ss")
      $searchObject=(Parse-Dahua (Invoke-NvrText "/cgi-bin/mediaFileFind.cgi?action=factory.create")).result
      if(!$searchObject){throw "DAHUA_MEDIA_SEARCH_CREATE_FAILED"}
      try{
        $findPath="/cgi-bin/mediaFileFind.cgi?action=findFile&object={0}&condition.Channel={1}&condition.StartTime={2}&condition.EndTime={3}&condition.Types[0]=dav" -f $searchObject,$channel,$start.Replace(" ","%20"),$end.Replace(" ","%20")
        $findResponse=Invoke-NvrText $findPath
        if(([string]$findResponse).Trim() -ne "OK"){throw "DAHUA_MEDIA_SEARCH_FAILED"}
        $nextResponse=Invoke-NvrText ("/cgi-bin/mediaFileFind.cgi?action=findNextFile&object={0}&count=10" -f $searchObject)
        $found=0
        foreach($line in ([string]$nextResponse -split [Environment]::NewLine)){if($line.StartsWith("found=")){[int]::TryParse($line.Substring(6).Trim(),[ref]$found)|Out-Null;break}}
        if($found -lt 1){throw "DAHUA_RECORDING_NOT_FOUND"}
      }finally{
        if($searchObject){
          try{Invoke-NvrText ("/cgi-bin/mediaFileFind.cgi?action=close&object={0}" -f $searchObject)|Out-Null}catch{}
          try{Invoke-NvrText ("/cgi-bin/mediaFileFind.cgi?action=destroy&object={0}" -f $searchObject)|Out-Null}catch{}
        }
      }
      $dav=Join-Path $TempPath ($Command.id+".dav")
      [IO.File]::WriteAllBytes($dav,(Invoke-NvrBytes ("/cgi-bin/loadfile.cgi?action=startLoad&channel={0}&startTime={1}&endTime={2}&subtype=0" -f $channel,[Uri]::EscapeDataString($start),[Uri]::EscapeDataString($end))))
      if(!$script:Config.ffmpegPath -or !(Test-Path -LiteralPath $script:Config.ffmpegPath)){throw "FFMPEG_REQUIRED_FOR_BROWSER_PREVIEW"}
      $mp4=Join-Path $TempPath ($Command.id+".mp4")
      $ffmpegArgs=@("-y","-nostdin","-i",$dav,"-c:v","libx264","-preset","veryfast","-an","-movflags","+faststart",$mp4)
      $ffmpeg=Start-Process -FilePath $script:Config.ffmpegPath -ArgumentList $ffmpegArgs -PassThru -WindowStyle Hidden
      if(!$ffmpeg.WaitForExit(60000)){try{$ffmpeg.Kill()}catch{};try{$ffmpeg.WaitForExit(5000)}catch{};throw "FFMPEG_TIMEOUT"}
      if($ffmpeg.ExitCode -ne 0 -or !(Test-Path -LiteralPath $mp4)){throw "FFMPEG_TRANSCODE_FAILED"}
      Upload-Artifact $Command $mp4 "CLIP" "video/mp4"
      Remove-Item -LiteralPath $dav -Force -ErrorAction SilentlyContinue
      Remove-Item -LiteralPath $mp4 -Force -ErrorAction SilentlyContinue
      return
    }
    throw "UNKNOWN_COMMAND"
  }catch{Write-SafeLog ("COMMAND {0} failed: {1}" -f $Command.commandType,$_.Exception.Message);Fail-Command $Command $_.Exception.Message}
}
if(!(Test-Path -LiteralPath $ConfigPath)){throw "Video Connector configuration is missing."}
$script:Config=Get-Content -LiteralPath $ConfigPath -Raw|ConvertFrom-Json
$script:JumboMode=$script:Config.protocol -ceq "JUMBO_RTSP"
if($script:JumboMode -and ($script:Config.apiBase.TrimEnd("/") -cne "https://myworkstation-app.onrender.com" -or
    $script:Config.storeId -cne "cmtpopbgo000trhb5ng9ytiru" -or
    $script:Config.labRtspSnapshot.cameraIp -cne "192.168.1.46" -or
    !$script:Config.labRtspSnapshot.cameraKey -or
    $script:Config.labRtspSnapshot.apiOrigin -cne "https://myworkstation-app.onrender.com")) {
  throw "LAB_RTSP_BACKEND_NOT_APPROVED"
}
$script:Token=Unprotect $script:Config.protectedToken
if(!$script:JumboMode){
  $script:NvrCredential=(Unprotect $script:Config.protectedNvrCredential)|ConvertFrom-Json
  $script:NvrClient=New-NvrClient
}
New-Item -ItemType Directory -Path $TempPath -Force|Out-Null
$deviceName=if($script:JumboMode){"Jumbo LAB Connector - "+$env:COMPUTERNAME}else{"KAT Video Connector - "+$env:COMPUTERNAME}
$cameraKeys=@(if($script:JumboMode){$script:Config.labRtspSnapshot.cameraKey})
try{Invoke-Backend "/api/cloud/v1/device/video/register" @{version=$Version;protocol=$script:Config.protocol;deviceName=$deviceName;cameraKeys=$cameraKeys;capabilities=@{health=$true;time=(!$script:JumboMode);snapshot=$true;clip=$true}}|Out-Null}catch{Write-SafeLog ("REGISTER deferred: "+$_.Exception.Message)}
do{
  $state=$null
  $errorCode=$null
  $rtspReady=$false
  if($script:JumboMode){
    $rtspReady=[bool]($script:Config.ffmpegPath -and (Test-Path -LiteralPath $script:Config.ffmpegPath -PathType Leaf))
    if(!$rtspReady){$errorCode="FFMPEG_REQUIRED_FOR_BROWSER_PREVIEW"}
  }else{
    try{$state=Get-NvrState}catch{$errorCode="NVR_HEALTH_FAILED";Write-SafeLog ("NVR health failed: "+$_.Exception.Message)}
  }
  $heartbeatBody=@{version=$Version;processRunning=$true;nvrOnline=($null -ne $state);protocol=$script:Config.protocol;errorCode=$errorCode}
  if($script:JumboMode){$heartbeatBody.rtspReady=$rtspReady;$heartbeatBody.eventClipReady=$rtspReady}
  if($null -ne $state){$heartbeatBody.latencyMs=$state.latencyMs;$heartbeatBody.nvrTime=$state.nvrTime;$heartbeatBody.systemTime=$state.systemTime;$heartbeatBody.deviceInfo=$state.deviceInfo}
  try{$heartbeat=Invoke-Backend "/api/cloud/v1/device/video/heartbeat" $heartbeatBody;foreach($command in @($heartbeat.commands)){Invoke-Command $command};Write-SafeLog ("HEARTBEAT OK nvrOnline={0} commands={1}" -f ($null -ne $state),@($heartbeat.commands).Count)}catch{Write-SafeLog ("HEARTBEAT failed: "+$_.Exception.Message)}
  if(!$Once){Start-Sleep -Seconds $(if($script:JumboMode){1}else{30})}
}while(!$Once)
if($script:NvrClient){$script:NvrClient.Dispose()}
 -and $start -and $duration -gt 0){
      [PSCustomObject]@{Start=$start; End=$start.AddSeconds($duration); Name=$line; Duration=$duration}
      $start=$null
      $duration=0
    }
  }
}
function Save-JumboBufferedClip([DateTimeOffset]$EventAt,[string]$Path) {
  $start=$EventAt.AddSeconds(-10)
  $end=$EventAt.AddSeconds(20)
  $deadline=$end.AddSeconds(8)
  do{
    $segments=@(Get-JumboBufferSegments | Where-Object {$_.End -gt $start -and $_.Start -lt $end})
    if($segments.Count -and $segments[0].Start -le $start -and $segments[-1].End -ge $end){break}
    Start-Sleep -Milliseconds 250
  }while([DateTimeOffset]::UtcNow -lt $deadline)
  if(!$segments.Count -or $segments[0].Start -gt $start -or $segments[-1].End -lt $end){
    throw "LAB_RTSP_BUFFER_WINDOW_UNAVAILABLE"
  }
  for($index=1;$index -lt $segments.Count;$index++){
    if([Math]::Abs(($segments[$index].Start-$segments[$index-1].End).TotalSeconds) -gt 0.1){
      throw "LAB_RTSP_BUFFER_GAP"
    }
  }
  $playlist=Join-Path $script:JumboBufferPath (([Guid]::NewGuid().ToString("N"))+".m3u8")
  $culture=[Globalization.CultureInfo]::InvariantCulture
  $lines=@("#EXTM3U","#EXT-X-VERSION:3","#EXT-X-TARGETDURATION:3","#EXT-X-MEDIA-SEQUENCE:0")
  foreach($segment in $segments){
    $lines+=("#EXTINF:"+$segment.Duration.ToString($culture)+",")
    $lines+=$segment.Name
  }
  $lines+="#EXT-X-ENDLIST"
  try{
    [IO.File]::WriteAllLines($playlist,[string[]]$lines,[Text.Encoding]::ASCII)
    $offset=($start-$segments[0].Start).TotalSeconds.ToString("0.000",$culture)
    $arguments=@("-n","-nostdin","-hide_banner","-loglevel","error","-protocol_whitelist","file",
      "-i",('"{0}"' -f $playlist),"-ss",$offset,"-t","30","-map","0:v:0","-c:v","libx264",
      "-preset","veryfast","-pix_fmt","yuv420p","-an","-movflags","+faststart",('"{0}"' -f $Path))
    $process=Start-Process -FilePath $script:Config.ffmpegPath -ArgumentList $arguments -WindowStyle Hidden -PassThru
    try{
      if(!$process.WaitForExit(20000)){
        $process.Kill()
        [void]$process.WaitForExit(2000)
        throw "LAB_RTSP_BUFFER_EXPORT_TIMEOUT"
      }
      if($process.ExitCode -ne 0 -or !(Test-Path -LiteralPath $Path -PathType Leaf)){
        throw "LAB_RTSP_BUFFER_EXPORT_FAILED"
      }
    }finally{$process.Dispose()}
  }finally{Remove-Item -LiteralPath $playlist -Force -ErrorAction SilentlyContinue}
}
function Invoke-Command([object]$Command){
  try{
    if($script:JumboMode -and $Command.commandType -eq "CLIP"){
      if($Command.payload.jumboLabStoreId -cne $script:Config.storeId -or
          $Command.cameraKey -cne $script:Config.labRtspSnapshot.cameraKey -or !$Command.videoEventId){
        throw "LAB_RTSP_CAMERA_NOT_APPROVED"
      }
      if(!$Command.payload.eventAt -or ([DateTimeOffset]::UtcNow - [DateTimeOffset]::Parse($Command.payload.eventAt)).TotalSeconds -ge 5){throw "LAB_RTSP_EVENT_EXPIRED"}
      $path=Join-Path $TempPath (([Guid]::NewGuid().ToString("N"))+".mp4")
      $arguments=@("-n","-nostdin","-hide_banner","-loglevel","error",
        "-protocol_whitelist","tcp","-rtsp_transport","tcp","-allowed_media_types","video","-timeout","5000000",
        "-i","rtsp://192.168.1.46:554/","-t","10","-map","0:v:0","-vf","scale=640:-2",
        "-c:v","libx264","-preset","veryfast","-pix_fmt","yuv420p","-an","-movflags","+faststart",('"{0}"' -f $path))
      try {
        $process=Start-Process -FilePath $script:Config.ffmpegPath -ArgumentList $arguments -PassThru -WindowStyle Hidden
        try {
          if(!$process.WaitForExit(22000)){
            $process.Kill()
            [void]$process.WaitForExit(2000)
            throw "LAB_RTSP_CLIP_TIMEOUT"
          }
          if($process.ExitCode -ne 0 -or !(Test-Path -LiteralPath $path -PathType Leaf)){throw "LAB_RTSP_CLIP_FAILED"}
          if((Get-Item -LiteralPath $path).Length -gt 4MB){throw "LAB_RTSP_CLIP_TOO_LARGE"}
          Upload-Artifact $Command $path "CLIP" "video/mp4"
        } finally {$process.Dispose()}
      } finally {Remove-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue}
      return
    }
    if($script:JumboMode -and $Command.commandType -ne "SNAPSHOT"){throw "LAB_RTSP_COMMAND_NOT_SUPPORTED"}
    if($Command.commandType -eq "HEALTH"){$state=Get-NvrState;Complete-Command $Command @{nvrOnline=$true;latencyMs=$state.latencyMs;deviceInfo=$state.deviceInfo};return}
    $channel=Get-Channel $Command
    if($Command.commandType -eq "SNAPSHOT"){
      $labSnapshot=$script:Config.labRtspSnapshot
      if($script:JumboMode -or $Command.payload.jumboLabStoreId) {
        if(!$script:JumboMode -or !$labSnapshot.cameraKey -or
            $Command.cameraKey -cne $labSnapshot.cameraKey) {throw "LAB_RTSP_CAMERA_NOT_APPROVED"}
        $apiUri=[uri]$script:Config.apiBase
        if($apiUri.GetLeftPart([UriPartial]::Authority) -cne "https://myworkstation-app.onrender.com" -or
            $apiUri.GetLeftPart([UriPartial]::Authority) -cne $labSnapshot.apiOrigin -or
            $Command.payload.jumboLabStoreId -cne "cmtpopbgo000trhb5ng9ytiru") {
          throw "LAB_RTSP_BACKEND_NOT_APPROVED"
        }
        $path=Join-Path $TempPath (([Guid]::NewGuid().ToString("N"))+".jpg")
        try {
          Save-LabRtspSnapshot $labSnapshot $path
          Upload-Artifact $Command $path "SNAPSHOT" "image/jpeg"
        } finally {
          Remove-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue
        }
        return
      }
      $path=Join-Path $TempPath ($Command.id+".jpg")
      [IO.File]::WriteAllBytes($path,(Get-SnapshotBytes $channel))
      Upload-Artifact $Command $path "SNAPSHOT" "image/jpeg"
      Remove-Item -LiteralPath $path -Force
      return
    }
    if($Command.commandType -eq "CLIP"){
      try{$athens=[TimeZoneInfo]::FindSystemTimeZoneById("GTB Standard Time")}catch{$athens=[TimeZoneInfo]::Local}
      $start=[TimeZoneInfo]::ConvertTime([DateTimeOffset]::Parse($Command.payload.startAt),$athens).ToString("yyyy-MM-dd HH:mm:ss")
      $end=[TimeZoneInfo]::ConvertTime([DateTimeOffset]::Parse($Command.payload.endAt),$athens).ToString("yyyy-MM-dd HH:mm:ss")
      $searchObject=(Parse-Dahua (Invoke-NvrText "/cgi-bin/mediaFileFind.cgi?action=factory.create")).result
      if(!$searchObject){throw "DAHUA_MEDIA_SEARCH_CREATE_FAILED"}
      try{
        $findPath="/cgi-bin/mediaFileFind.cgi?action=findFile&object={0}&condition.Channel={1}&condition.StartTime={2}&condition.EndTime={3}&condition.Types[0]=dav" -f $searchObject,$channel,$start.Replace(" ","%20"),$end.Replace(" ","%20")
        $findResponse=Invoke-NvrText $findPath
        if(([string]$findResponse).Trim() -ne "OK"){throw "DAHUA_MEDIA_SEARCH_FAILED"}
        $nextResponse=Invoke-NvrText ("/cgi-bin/mediaFileFind.cgi?action=findNextFile&object={0}&count=10" -f $searchObject)
        $found=0
        foreach($line in ([string]$nextResponse -split [Environment]::NewLine)){if($line.StartsWith("found=")){[int]::TryParse($line.Substring(6).Trim(),[ref]$found)|Out-Null;break}}
        if($found -lt 1){throw "DAHUA_RECORDING_NOT_FOUND"}
      }finally{
        if($searchObject){
          try{Invoke-NvrText ("/cgi-bin/mediaFileFind.cgi?action=close&object={0}" -f $searchObject)|Out-Null}catch{}
          try{Invoke-NvrText ("/cgi-bin/mediaFileFind.cgi?action=destroy&object={0}" -f $searchObject)|Out-Null}catch{}
        }
      }
      $dav=Join-Path $TempPath ($Command.id+".dav")
      [IO.File]::WriteAllBytes($dav,(Invoke-NvrBytes ("/cgi-bin/loadfile.cgi?action=startLoad&channel={0}&startTime={1}&endTime={2}&subtype=0" -f $channel,[Uri]::EscapeDataString($start),[Uri]::EscapeDataString($end))))
      if(!$script:Config.ffmpegPath -or !(Test-Path -LiteralPath $script:Config.ffmpegPath)){throw "FFMPEG_REQUIRED_FOR_BROWSER_PREVIEW"}
      $mp4=Join-Path $TempPath ($Command.id+".mp4")
      $ffmpegArgs=@("-y","-nostdin","-i",$dav,"-c:v","libx264","-preset","veryfast","-an","-movflags","+faststart",$mp4)
      $ffmpeg=Start-Process -FilePath $script:Config.ffmpegPath -ArgumentList $ffmpegArgs -PassThru -WindowStyle Hidden
      if(!$ffmpeg.WaitForExit(60000)){try{$ffmpeg.Kill()}catch{};try{$ffmpeg.WaitForExit(5000)}catch{};throw "FFMPEG_TIMEOUT"}
      if($ffmpeg.ExitCode -ne 0 -or !(Test-Path -LiteralPath $mp4)){throw "FFMPEG_TRANSCODE_FAILED"}
      Upload-Artifact $Command $mp4 "CLIP" "video/mp4"
      Remove-Item -LiteralPath $dav -Force -ErrorAction SilentlyContinue
      Remove-Item -LiteralPath $mp4 -Force -ErrorAction SilentlyContinue
      return
    }
    throw "UNKNOWN_COMMAND"
  }catch{Write-SafeLog ("COMMAND {0} failed: {1}" -f $Command.commandType,$_.Exception.Message);Fail-Command $Command $_.Exception.Message}
}
if(!(Test-Path -LiteralPath $ConfigPath)){throw "Video Connector configuration is missing."}
$script:Config=Get-Content -LiteralPath $ConfigPath -Raw|ConvertFrom-Json
$script:JumboMode=$script:Config.protocol -ceq "JUMBO_RTSP"
if($script:JumboMode -and ($script:Config.apiBase.TrimEnd("/") -cne "https://myworkstation-app.onrender.com" -or
    $script:Config.storeId -cne "cmtpopbgo000trhb5ng9ytiru" -or
    $script:Config.labRtspSnapshot.cameraIp -cne "192.168.1.46" -or
    !$script:Config.labRtspSnapshot.cameraKey -or
    $script:Config.labRtspSnapshot.apiOrigin -cne "https://myworkstation-app.onrender.com")) {
  throw "LAB_RTSP_BACKEND_NOT_APPROVED"
}
$script:Token=Unprotect $script:Config.protectedToken
if(!$script:JumboMode){
  $script:NvrCredential=(Unprotect $script:Config.protectedNvrCredential)|ConvertFrom-Json
  $script:NvrClient=New-NvrClient
}
New-Item -ItemType Directory -Path $TempPath -Force|Out-Null
$deviceName=if($script:JumboMode){"Jumbo LAB Connector - "+$env:COMPUTERNAME}else{"KAT Video Connector - "+$env:COMPUTERNAME}
$cameraKeys=@(if($script:JumboMode){$script:Config.labRtspSnapshot.cameraKey})
try{Invoke-Backend "/api/cloud/v1/device/video/register" @{version=$Version;protocol=$script:Config.protocol;deviceName=$deviceName;cameraKeys=$cameraKeys;capabilities=@{health=$true;time=(!$script:JumboMode);snapshot=$true;clip=$true}}|Out-Null}catch{Write-SafeLog ("REGISTER deferred: "+$_.Exception.Message)}
do{
  $state=$null
  $errorCode=$null
  $rtspReady=$false
  if($script:JumboMode){
    $rtspReady=[bool]($script:Config.ffmpegPath -and (Test-Path -LiteralPath $script:Config.ffmpegPath -PathType Leaf))
    if(!$rtspReady){$errorCode="FFMPEG_REQUIRED_FOR_BROWSER_PREVIEW"}
  }else{
    try{$state=Get-NvrState}catch{$errorCode="NVR_HEALTH_FAILED";Write-SafeLog ("NVR health failed: "+$_.Exception.Message)}
  }
  $heartbeatBody=@{version=$Version;processRunning=$true;nvrOnline=($null -ne $state);protocol=$script:Config.protocol;errorCode=$errorCode}
  if($script:JumboMode){$heartbeatBody.rtspReady=$rtspReady;$heartbeatBody.eventClipReady=$rtspReady}
  if($null -ne $state){$heartbeatBody.latencyMs=$state.latencyMs;$heartbeatBody.nvrTime=$state.nvrTime;$heartbeatBody.systemTime=$state.systemTime;$heartbeatBody.deviceInfo=$state.deviceInfo}
  try{$heartbeat=Invoke-Backend "/api/cloud/v1/device/video/heartbeat" $heartbeatBody;foreach($command in @($heartbeat.commands)){Invoke-Command $command};Write-SafeLog ("HEARTBEAT OK nvrOnline={0} commands={1}" -f ($null -ne $state),@($heartbeat.commands).Count)}catch{Write-SafeLog ("HEARTBEAT failed: "+$_.Exception.Message)}
  if(!$Once){Start-Sleep -Seconds $(if($script:JumboMode){1}else{30})}
}while(!$Once)
if($script:NvrClient){$script:NvrClient.Dispose()}
