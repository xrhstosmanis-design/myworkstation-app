$ErrorActionPreference='Stop'
Set-StrictMode -Version 2
Add-Type -AssemblyName System.Security
Add-Type -AssemblyName System.Net.Http
Add-Type -AssemblyName System.IO.Compression.FileSystem
$apiBase='https://myworkstation-app.onrender.com'
$taskName='MyWorkStation Hikvision Video Connector'
$root=Join-Path $env:ProgramData 'MyWorkStation\VideoConnector'
function Decode([string]$Value){return [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Value))}
function Read-Plain([string]$Prompt){
  $secure=Read-Host $Prompt -AsSecureString;$pointer=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try{return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)}finally{[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)}
}
function Protect([string]$Value){return [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($Value),$null,[Security.Cryptography.DataProtectionScope]::LocalMachine))}
function Unprotect([string]$Value){return [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($Value),$null,[Security.Cryptography.DataProtectionScope]::LocalMachine))}
function Stop-Connector{$old=Get-ScheduledTask -TaskPath '\' -TaskName $taskName -ErrorAction SilentlyContinue;if($old -and $old.State -eq 'Running'){Stop-ScheduledTask -InputObject $old;Start-Sleep -Seconds 3}}
function Protect-Folder([string]$Path){
  & icacls.exe $Path /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F'|Out-Null
  if($LASTEXITCODE -ne 0){throw 'Δεν προστατεύτηκε ο φάκελος εγκατάστασης.'}
}
function Show-LiveScreen{
  # The camera program answers 403 to anyone but the POS page. An answer means that the second screen can work on this PC.
  for($attempt=0;$attempt -lt 20;$attempt++){
    Start-Sleep -Seconds 2
    try{[void](Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:17862/live' -TimeoutSec 3)}catch{
      if($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 403){Write-Host 'Οθόνη καμερών: ΟΚ σε αυτό το PC' -ForegroundColor Green;return}
    }
  }
  Write-Host 'Η οθόνη καμερών δεν απάντησε ακόμη. Τα μηνύματα και τα βίντεο δουλεύουν όπως πριν.' -ForegroundColor Yellow
}
function Explain([string]$Code){
  switch -Regex ($Code){
    'HIKVISION_AUTH_FAILED' {return 'Λάθος χρήστης ή κωδικός καταγραφικού.'}
    'HIKVISION_UNREACHABLE' {return 'Το καταγραφικό δεν απαντά. Έλεγξε την IP και ότι το PC είναι στο ίδιο δίκτυο.'}
    'HIKVISION_PERMISSION_DENIED' {return 'Ο χρήστης του καταγραφικού δεν έχει δικαίωμα προβολής ή αναπαραγωγής σε αυτή την κάμερα.'}
    'HIKVISION_NO_RECENT_RECORDING' {return 'Δεν βρέθηκε εγγραφή της κάμερας στην τελευταία ώρα. Έλεγξε ότι το καταγραφικό γράφει.'}
    'INVALID_LAN_ENDPOINT|PRIVATE_IPV4_REQUIRED' {return 'Βάλε την τοπική IP του καταγραφικού, για παράδειγμα 192.168.1.100.'}
    default {return $Code}
  }
}
$stage=$null;$password=$null;$pairBody=$null
try{
  $storeId=Decode '__STORE_ID__';$storeName=Decode '__STORE_NAME__'
  Write-Host ''
  Write-Host 'MyWorkStation - Σύνδεση καταγραφικού Hikvision' -ForegroundColor Cyan
  Write-Host ("Κατάστημα: {0}" -f $storeName) -ForegroundColor Cyan
  Write-Host 'Μόνο ανάγνωση. Δεν αλλάζει ρυθμίσεις στο καταγραφικό. Χωρίς ήχο.'
  Write-Host ''
  if(![Environment]::Is64BitOperatingSystem){throw 'Χρειάζονται Windows 64-bit.'}
  $previous=Join-Path $root 'video-connector.config.json'
  if((Test-Path -LiteralPath $previous) -and (Get-Content -LiteralPath $previous -Raw|ConvertFrom-Json).protocol -cne 'HIKVISION_ISAPI'){throw 'Υπάρχει ήδη εγκατεστημένη σύνδεση άλλου καταγραφικού σε αυτό το PC. Δεν άλλαξε τίποτα.'}

  $stage=Join-Path $env:ProgramData ('MyWorkStation-Hikvision-'+[Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $stage|Out-Null;Protect-Folder $stage
  $payload=@{'VideoConnector.ps1'='__CONNECTOR__';'HikvisionRecorder.psm1'='__RECORDER__';'HikvisionPreflight.psm1'='__PREFLIGHT__';'LiveView.psm1'='__LIVE__'}
  foreach($name in $payload.Keys){[IO.File]::WriteAllBytes((Join-Path $stage $name),[Convert]::FromBase64String($payload[$name]))}

  $ffmpeg=Join-Path $stage 'ffmpeg.exe';$installedFfmpeg=Join-Path $root 'ffmpeg.exe'
  if(Test-Path -LiteralPath $installedFfmpeg){Copy-Item -LiteralPath $installedFfmpeg -Destination $ffmpeg}else{
    Write-Host '1/4 Λήψη προγράμματος μετατροπής βίντεο (μπορεί να αργήσει λίγα λεπτά)...'
    [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
    $archive=Join-Path $stage 'ffmpeg.zip';$progress=$ProgressPreference;$ProgressPreference='SilentlyContinue'
    try{Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/GyanD/codexffmpeg/releases/download/8.0.1/ffmpeg-8.0.1-full_build.zip' -OutFile $archive -TimeoutSec 900}finally{$ProgressPreference=$progress}
    if((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -cne '467CDE100A47ED4B03A897988AEB4A296890C1E2B2D2864204657D002BC5FB90'){throw 'Το αρχείο ffmpeg δεν πέρασε τον έλεγχο ασφαλείας.'}
    $zip=[IO.Compression.ZipFile]::OpenRead($archive)
    try{$entry=$zip.GetEntry('ffmpeg-8.0.1-full_build/bin/ffmpeg.exe');if(!$entry){throw 'Λείπει το ffmpeg.exe.'};[IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$ffmpeg)}finally{$zip.Dispose()}
  }

  Import-Module (Join-Path $stage 'HikvisionRecorder.psm1') -Force
  $installed=if(Test-Path -LiteralPath $previous){Get-Content -LiteralPath $previous -Raw|ConvertFrom-Json}else{$null}
  if($installed -and $installed.storeId -ceq $storeId -and (Get-ScheduledTask -TaskPath '\' -TaskName $taskName -ErrorAction SilentlyContinue)){
    Write-Host 'Η σύνδεση υπάρχει ήδη σε αυτό το PC.'
    if((Read-Host 'Πάτα Enter για ενημέρωση, ή γράψε 2 για νέα στοιχεία καταγραφικού').Trim() -ne '2'){
      $login=(Unprotect $installed.protectedNvrCredential)|ConvertFrom-Json
      $context=New-HikvisionContext $installed.nvrEndpoint $login.username $login.password $ffmpeg $stage;$login=$null
      try{
        $state=Get-HikvisionState $context;$channel=0
        while($channel -lt 1 -or $channel -gt 64){[void][int]::TryParse((Read-Host 'Αριθμός κάμερας για δοκιμή (για παράδειγμα 4)'),[ref]$channel)}
        Write-Host 'Δοκιμή βίντεο 90 δευτερολέπτων (έως 3 λεπτά)...'
        $testClip=Join-Path $stage 'test.mp4';$now=[DateTimeOffset]::Parse([string]$state.nvrTime);$watch=[Diagnostics.Stopwatch]::StartNew()
        Save-HikvisionClip $context $channel $now.AddSeconds(-240) $now.AddSeconds(-150) $testClip
        Write-Host ("Βίντεο 90 δευτερολέπτων: ΟΚ σε {0} δευτερόλεπτα ({1:N1} MB)" -f [int]$watch.Elapsed.TotalSeconds,((Get-Item -LiteralPath $testClip).Length/1MB)) -ForegroundColor Green
        Write-Host ('Τρόπος λήψης: '+($context.Trace -join ' | '))
      }catch{Write-Host ('Στοιχεία δοκιμής: '+($context.Trace -join ' | ')) -ForegroundColor Yellow;throw ('Η δοκιμή δεν πέτυχε: '+(Explain $_.Exception.Message)+' Έμεινε η προηγούμενη έκδοση.')}finally{$context.Client.Dispose()}
      Stop-Connector
      foreach($name in $payload.Keys){Copy-Item -LiteralPath (Join-Path $stage $name) -Destination $root -Force}
      Start-ScheduledTask -TaskName $taskName -TaskPath '\'
      Write-Host 'Η ΕΝΗΜΕΡΩΣΗ ΕΓΙΝΕ. Δεν χρειάζεται κωδικός σύνδεσης.' -ForegroundColor Green
      Show-LiveScreen
      return
    }
  }
  Write-Host '2/4 Στοιχεία καταγραφικού'
  $context=$null
  # Three attempts at most: the recorder locks the user after repeated wrong logins.
  for($attempt=1;$attempt -le 3 -and !$context;$attempt++){
    $ip=(Read-Host 'Τοπική IP καταγραφικού').Trim() -replace '^http://',''
    $username=(Read-Host 'Χρήστης καταγραφικού').Trim()
    $password=Read-Plain 'Κωδικός χρήστη (δεν εμφανίζεται)'
    $candidate=$null
    try{
      $candidate=New-HikvisionContext ('http://'+$ip.TrimEnd('/')) $username $password $ffmpeg $stage
      $state=Get-HikvisionState $candidate
      Write-Host ("Συνδέθηκε: {0} ({1})" -f $state.deviceInfo.deviceType,$state.deviceInfo.softwareVersion) -ForegroundColor Green
      $context=$candidate
    }catch{Write-Host (Explain $_.Exception.Message) -ForegroundColor Yellow;if($candidate){$candidate.Client.Dispose()}}
  }
  if(!$context){throw 'Δεν έγινε σύνδεση με το καταγραφικό. Δεν εγκαταστάθηκε τίποτα.'}

  Write-Host '3/4 Δοκιμή εικόνας και βίντεο (έως 3 λεπτά)'
  $channel=0;while($channel -lt 1 -or $channel -gt 64){[void][int]::TryParse((Read-Host 'Αριθμός κάμερας ταμείου (για παράδειγμα 4)'),[ref]$channel)}
  try{
    [void](Get-HikvisionSnapshot $context $channel);Write-Host 'Εικόνα: ΟΚ' -ForegroundColor Green
    $testClip=Join-Path $stage 'test.mp4';$now=[DateTimeOffset]::Parse([string]$state.nvrTime)
    Save-HikvisionClip $context $channel $now.AddSeconds(-150) $now.AddSeconds(-120) $testClip
    Write-Host ("Βίντεο 30 δευτερολέπτων: ΟΚ ({0:N1} MB)" -f ((Get-Item -LiteralPath $testClip).Length/1MB)) -ForegroundColor Green
    Write-Host ('Τρόπος λήψης: '+($context.Trace -join ' | '))
  }catch{Write-Host ('Στοιχεία δοκιμής: '+($context.Trace -join ' | ')) -ForegroundColor Yellow;throw ('Η δοκιμή δεν πέτυχε: '+(Explain $_.Exception.Message)+' Δεν εγκαταστάθηκε τίποτα.')}finally{$context.Client.Dispose()}

  Write-Host '4/4 Σύνδεση με το MyWorkStation'
  $code=Read-Host 'Κωδικός σύνδεσης από το MyWorkStation'
  $pairBody=@{code=$code.Trim();expectedStoreId=$storeId;deviceName=('Hikvision Connector - '+$env:COMPUTERNAME);deviceKey=('video-connector:'+$env:COMPUTERNAME.ToLowerInvariant());platform='Windows Hikvision Read-Only Connector';metadata=@{connectorType='VIDEO_DAHUA_READONLY';protocol='HIKVISION_ISAPI';outboundOnly=$true;readOnly=$true}}|ConvertTo-Json -Depth 5 -Compress
  [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
  try{$pair=Invoke-RestMethod -Uri "$apiBase/api/cloud/v1/pair" -Method Post -ContentType 'application/json; charset=utf-8' -Body $pairBody -TimeoutSec 60 -MaximumRedirection 0}catch{throw 'Ο κωδικός σύνδεσης δεν έγινε δεκτός. Βγάλε νέο κωδικό για αυτό το κατάστημα και άνοιξε ξανά το αρχείο.'}
  if(!$pair.token -or $pair.device.storeId -cne $storeId){throw 'Ο κωδικός ανήκει σε άλλο κατάστημα.'}

  Stop-Connector
  New-Item -ItemType Directory -Path $root -Force|Out-Null;Protect-Folder $root
  foreach($name in @($payload.Keys)+@('ffmpeg.exe')){Copy-Item -LiteralPath (Join-Path $stage $name) -Destination $root -Force}
  @{apiBase=$apiBase;nvrEndpoint=$context.Base;protocol='HIKVISION_ISAPI';ffmpegPath=$installedFfmpeg;protectedToken=(Protect ([string]$pair.token));protectedNvrCredential=(Protect (@{username=$username;password=$password}|ConvertTo-Json -Compress));deviceId=$pair.device.id;storeId=$storeId;installedAt=[DateTime]::UtcNow.ToString('o');outboundOnly=$true;readOnly=$true}|ConvertTo-Json|Set-Content -LiteralPath $previous -Encoding UTF8
  $powershell=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $action=New-ScheduledTaskAction -Execute $powershell -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "{0}"' -f (Join-Path $root 'VideoConnector.ps1')) -WorkingDirectory $root
  $settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew
  $account=New-ScheduledTaskPrincipal -UserId 'S-1-5-18' -LogonType ServiceAccount -RunLevel Highest
  Register-ScheduledTask -TaskName $taskName -TaskPath '\' -Action $action -Trigger (New-ScheduledTaskTrigger -AtStartup) -Settings $settings -Principal $account -Force|Out-Null
  Start-ScheduledTask -TaskName $taskName -TaskPath '\'
  Write-Host ''
  Write-Host 'ΕΤΟΙΜΟ. Σε ένα λεπτό η σύνδεση φαίνεται ONLINE στο MyWorkStation.' -ForegroundColor Green
  Show-LiveScreen
}catch{Write-Host $_.Exception.Message -ForegroundColor Red}finally{
  $password=$null;$pairBody=$null
  if($stage){Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue}
  Read-Host 'Πάτα Enter για κλείσιμο'|Out-Null
}

