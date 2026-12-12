param(
  [Parameter(Mandatory=$true)][ValidateNotNullOrEmpty()][string]$CameraKey,
  [Parameter(Mandatory=$true)][ValidateNotNullOrEmpty()][string]$FfmpegPath,
  [switch]$CopyFfmpeg
)

$ErrorActionPreference="Stop"
Add-Type -AssemblyName System.Security
$principal=New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if(!$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw "Run as Administrator."}
if($CameraKey.Length -gt 80 -or $CameraKey.Trim() -cne $CameraKey){throw "Invalid Jumbo LAB camera key."}
$ffmpeg=Get-Item -LiteralPath $FfmpegPath
if($ffmpeg.PSIsContainer -or $ffmpeg.Name -ine "ffmpeg.exe"){throw "Select the local ffmpeg.exe file."}
$connector=Join-Path $PSScriptRoot "VideoConnector.ps1"
if(!(Test-Path -LiteralPath $connector -PathType Leaf)){throw "VideoConnector.ps1 is missing."}

$apiBase="https://myworkstation-app.onrender.com"
$storeId="cmtpopbgo000trhb5ng9ytiru"
$secureCode=Read-Host "Pairing code from ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ" -AsSecureString
$codePointer=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureCode)
try{
  $pairBody=@{
    code=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($codePointer)
    deviceName=("Jumbo LAB Connector - "+$env:COMPUTERNAME)
    deviceKey=("jumbo-lab-connector:"+$env:COMPUTERNAME.ToLowerInvariant())
    platform="Windows Jumbo LAB Read-Only Connector"
    metadata=@{connectorType="VIDEO_JUMBO_LAB_READONLY";outboundOnly=$true;readOnly=$true}
  }|ConvertTo-Json -Depth 5 -Compress
  $pair=Invoke-RestMethod -Uri "$apiBase/api/cloud/v1/pair" -Method Post -ContentType "application/json" -Body $pairBody -TimeoutSec 30 -MaximumRedirection 0
}finally{
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($codePointer)
  $pairBody=$null
}
if(!$pair.token -or $pair.device.storeId -cne $storeId){throw "Use a pairing code for ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ."}

$root=Join-Path $env:ProgramData "MyWorkStation\JumboLabConnector"
New-Item -ItemType Directory -Path $root -Force|Out-Null
& icacls.exe $root /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
if($LASTEXITCODE -ne 0){throw "Could not restrict the Jumbo connector directory."}
Copy-Item -LiteralPath $connector -Destination $root -Force
$ffmpegPathForTask=$ffmpeg.FullName
if($CopyFfmpeg){
  $ffmpegPathForTask=Join-Path $root "ffmpeg.exe"
  Copy-Item -LiteralPath $ffmpeg.FullName -Destination $ffmpegPathForTask -Force
}
$tokenBytes=[Text.Encoding]::UTF8.GetBytes([string]$pair.token)
try{
  $protectedToken=[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($tokenBytes,$null,[Security.Cryptography.DataProtectionScope]::LocalMachine))
}finally{[Array]::Clear($tokenBytes,0,$tokenBytes.Length)}
@{
  apiBase=$apiBase; storeId=$storeId; protocol="JUMBO_RTSP"; ffmpegPath=$ffmpegPathForTask
  protectedToken=$protectedToken
  labRtspSnapshot=@{apiOrigin=$apiBase;cameraKey=$CameraKey;cameraIp="192.168.1.46"}
}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $root "video-connector.config.json") -Encoding UTF8

$taskName="MyWorkStation Jumbo LAB Connector"
$taskCommand='powershell.exe -NoProfile -WindowStyle Hidden -File "{0}"' -f (Join-Path $root "VideoConnector.ps1")
& schtasks.exe /Create /TN $taskName /SC ONSTART /RU SYSTEM /RL HIGHEST /TR $taskCommand /F|Out-Null
if($LASTEXITCODE -ne 0){throw "Could not create the Jumbo LAB startup task."}
& schtasks.exe /Run /TN $taskName|Out-Null
if($LASTEXITCODE -ne 0){throw "Could not start the Jumbo LAB Connector."}
