param(
  [Parameter(Mandatory=$true,ParameterSetName="Install")][ValidateNotNullOrEmpty()][string]$CameraKey,
  [Parameter(Mandatory=$true,ParameterSetName="Install")][ValidateNotNullOrEmpty()][string]$FfmpegPath,
  [Parameter(ParameterSetName="Install")][switch]$CopyFfmpeg,
  [Parameter(Mandatory=$true,ParameterSetName="Repair")][switch]$RepairStartup
)

$ErrorActionPreference="Stop"
Add-Type -AssemblyName System.Security
$principal=New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if(!$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw "Run as Administrator."}
$root=Join-Path $env:ProgramData "MyWorkStation\JumboLabConnector"
function Start-JumboStartupTask {
  $taskName="MyWorkStation Jumbo LAB Connector"
  $powershell=Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
  $script=Join-Path $root "VideoConnector.ps1"
  $arguments='-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy RemoteSigned -File "{0}"' -f $script
  $action=New-ScheduledTaskAction -Execute $powershell -Argument $arguments -WorkingDirectory $root
  $trigger=New-ScheduledTaskTrigger -AtStartup
  $settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew
  $principal=New-ScheduledTaskPrincipal -UserId "S-1-5-18" -LogonType ServiceAccount -RunLevel Highest
  Register-ScheduledTask -TaskName $taskName -TaskPath "\" -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force|Out-Null
  Start-ScheduledTask -TaskName $taskName -TaskPath "\"
}

if($RepairStartup){
  $config=Get-Content -LiteralPath (Join-Path $root "video-connector.config.json") -Raw|ConvertFrom-Json
  if($config.storeId -cne "cmtpopbgo000trhb5ng9ytiru" -or $config.protocol -cne "JUMBO_RTSP" -or !$config.protectedToken -or !(Test-Path -LiteralPath (Join-Path $root "VideoConnector.ps1") -PathType Leaf)){
    throw "A paired Jumbo LAB Connector installation is required."
  }
  $task=Get-ScheduledTask -TaskPath "\" -TaskName "MyWorkStation Jumbo LAB Connector" -ErrorAction SilentlyContinue
  if($task.State -eq "Running"){Stop-ScheduledTask -InputObject $task}
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot "VideoConnector.ps1") -Destination $root -Force
  Start-JumboStartupTask
  return
}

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

Start-JumboStartupTask
