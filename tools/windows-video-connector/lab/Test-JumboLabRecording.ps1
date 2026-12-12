param(
  [Parameter(Mandatory=$true)][ValidateSet("Yes","No")][string]$Audio
)

$ErrorActionPreference="Stop"
$root=Join-Path $env:ProgramData "MyWorkStation\JumboLabConnector"
$config=Get-Content -LiteralPath (Join-Path $root "video-connector.config.json") -Raw | ConvertFrom-Json
if($config.storeId -cne "cmtpopbgo000trhb5ng9ytiru" -or $config.protocol -cne "JUMBO_RTSP" -or
   $config.apiBase -cne "https://myworkstation-app.onrender.com" -or
   $config.labRtspSnapshot.cameraIp -cne "192.168.1.46"){
  throw "This recording test is limited to the approved Jumbo camera in LAB."
}

$ffmpeg=Join-Path $root "ffmpeg.exe"
if(!(Test-Path -LiteralPath $ffmpeg -PathType Leaf)){
  throw "The Jumbo LAB FFmpeg installation was not found."
}

# Keep the sample on the PC and publish it only after FFmpeg exits successfully.
$directory=Join-Path $root "recording-tests"
New-Item -ItemType Directory -Path $directory -Force|Out-Null
$stem="Jumbo-"+$Audio+"-"+[Guid]::NewGuid().ToString("N")
$partial=Join-Path $directory ($stem+".partial.mp4")
$output=Join-Path $directory ($stem+".mp4")
$audioArgs=if($Audio -eq "Yes"){@("-map","0:a:0","-c:a","aac")}else{@("-an")}
$arguments=@("-n","-nostdin","-hide_banner","-loglevel","error",
  "-protocol_whitelist","tcp","-rtsp_transport","tcp","-timeout","5000000",
  "-i","rtsp://192.168.1.46:554/","-t","10","-map","0:v:0","-c:v","copy")+
  $audioArgs+@("-movflags","+faststart",('"{0}"' -f $partial))

try{
  $process=New-Object Diagnostics.Process
  $process.StartInfo.FileName=$ffmpeg
  $process.StartInfo.Arguments=$arguments -join " "
  $process.StartInfo.UseShellExecute=$false
  $process.StartInfo.CreateNoWindow=$true
  $process.StartInfo.RedirectStandardError=$true
  try{
    if(!$process.Start()){throw "FFmpeg could not start."}
    $stderr=$process.StandardError.ReadToEndAsync()
    if(!$process.WaitForExit(30000)){
      $process.Kill()
      [void]$process.WaitForExit(2000)
      throw "The Jumbo recording test timed out."
    }
    if($process.ExitCode -ne 0){
      $detail=$stderr.GetAwaiter().GetResult().Trim()
      throw "FFmpeg recording failed (exit code $($process.ExitCode), Audio=$Audio). $detail"
    }
    if(!(Test-Path -LiteralPath $partial -PathType Leaf) -or (Get-Item -LiteralPath $partial).Length -eq 0){
      throw "FFmpeg finished without producing a recording (Audio=$Audio)."
    }
  }finally{$process.Dispose()}
  Move-Item -LiteralPath $partial -Destination $output
  Write-Output $output
}finally{
  Remove-Item -LiteralPath $partial -Force -ErrorAction SilentlyContinue
}
