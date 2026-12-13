$ErrorActionPreference="Stop"
try {
  $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
  $principal=New-Object Security.Principal.WindowsPrincipal($identity)
  if(!$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){
    $fileArg='"{0}"' -f $PSCommandPath
    Start-Process powershell.exe -Verb RunAs -ArgumentList "-NoProfile","-File",$fileArg
    return
  }
  if($env:PROCESSOR_ARCHITECTURE -ne "AMD64" -and $env:PROCESSOR_ARCHITEW6432 -ne "AMD64"){
    throw "This Jumbo LAB installer requires Windows x64."
  }

  $stage=Join-Path ($env:ProgramData) ("MyWorkStation-Jumbo-"+[Guid]::NewGuid().ToString("N"))
  New-Item -ItemType Directory -Path $stage|Out-Null
  & icacls.exe $stage /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
  if($LASTEXITCODE -ne 0){throw "Could not restrict the setup directory."}
  $installer=Join-Path $stage "Install-JumboLabConnector.ps1"
  [IO.File]::WriteAllBytes($installer,[Convert]::FromBase64String("__JUMBO_INSTALLER__"))
  [IO.File]::WriteAllBytes((Join-Path $stage "VideoConnector.ps1"),[Convert]::FromBase64String("__JUMBO_CONNECTOR__"))
  $installedConfig=Join-Path $env:ProgramData "MyWorkStation\JumboLabConnector\video-connector.config.json"
  if(Test-Path -LiteralPath $installedConfig -PathType Leaf){
    & $installer -RepairStartup
    Write-Host "Startup task updated. Refresh the Jumbo connector status in MyWorkStation." -ForegroundColor Green
  } else {
    $archive=Join-Path $stage "ffmpeg.zip"
    $ffmpeg=Join-Path $stage "ffmpeg.exe"
    foreach($scriptFile in @($installer,(Join-Path $stage "VideoConnector.ps1"))){
      $tokens=$null
      $parseErrors=$null
      [void][System.Management.Automation.Language.Parser]::ParseFile($scriptFile,[ref]$tokens,[ref]$parseErrors)
      if($parseErrors.Count){throw ("Invalid setup script: "+$parseErrors[0].Message)}
    }
  
    # WinGet's Gyan.FFmpeg 8.0.1 manifest identifies this ZIP and SHA-256.
    $ffmpegUrl="https://github.com/GyanD/codexffmpeg/releases/download/8.0.1/ffmpeg-8.0.1-full_build.zip"
    $ffmpegHash="467CDE100A47ED4B03A897988AEB4A296890C1E2B2D2864204657D002BC5FB90"
    Write-Host "Downloading and verifying FFmpeg..."
    [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -UseBasicParsing -Uri $ffmpegUrl -OutFile $archive -TimeoutSec 300
    if((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -cne $ffmpegHash){
      throw "The FFmpeg download did not match the published checksum."
    }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip=[IO.Compression.ZipFile]::OpenRead($archive)
    try {
      $entry=$zip.GetEntry("ffmpeg-8.0.1-full_build/bin/ffmpeg.exe")
      if(!$entry){throw "ffmpeg.exe is missing from the verified ZIP."}
      [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$ffmpeg)
    } finally { $zip.Dispose() }
  
    $cameraKey=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String("__JUMBO_KEY__"))
    Write-Host "Create a pairing code in MyWorkStation > LAB > Cameras and enter it below."
    & $installer -CameraKey $cameraKey -FfmpegPath $ffmpeg -CopyFfmpeg
    Write-Host "Return to MyWorkStation and refresh the Jumbo connector status." -ForegroundColor Green
  }
} catch {
  Write-Host $_.Exception.Message -ForegroundColor Red
} finally {
  if($stage){Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue}
}
Read-Host "Press Enter to close"|Out-Null
