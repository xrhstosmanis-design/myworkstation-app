# Isolated test of the second-screen pictures with a mock recorder. Needs node. Never shipped to a store.
param([int]$Port=17962)
$ErrorActionPreference='Stop'
Set-StrictMode -Version 2
Add-Type -AssemblyName System.Net.Http
$origin='https://myworkstation-app.onrender.com';$servers=New-Object Collections.ArrayList
$work=Join-Path ([IO.Path]::GetTempPath()) ('mws-live-'+[Guid]::NewGuid().ToString('N'));New-Item -ItemType Directory -Path $work|Out-Null
function Assert($Condition,[string]$Message){if(!$Condition){throw ('FAIL '+$Message)}}
function Start-Mock([hashtable]$Options){
  $recording=Join-Path $work 'empty.ps';if(!(Test-Path $recording)){[IO.File]::WriteAllBytes($recording,[byte[]](0,0,1,0xBA))}
  $json=($Options|ConvertTo-Json -Compress).Replace('"','\"')
  $info=New-Object Diagnostics.ProcessStartInfo;$info.FileName='node';$info.Arguments='"{0}" "{1}" "{2}"' -f (Join-Path $PSScriptRoot 'mock-hikvision.mjs'),$recording,$json
  $info.UseShellExecute=$false;$info.RedirectStandardOutput=$true;$process=[Diagnostics.Process]::Start($info);[void]$servers.Add($process)
  return 'http://127.0.0.1:'+$process.StandardOutput.ReadLine()
}
# The endpoint guard refuses loopback, so the worker of the test points a normal context at the mock.
function Start-TestLive([string]$Base,[hashtable]$Live,[string]$Password='mock-pass'){
  [Net.ServicePointManager]::DefaultConnectionLimit=16
  $shells=@()
  foreach($index in -1..3){
    $shell=[PowerShell]::Create()
    [void]$shell.AddScript({
      param($Root,$Base,$Password,$Live,$Index)
      Add-Type -AssemblyName System.Net.Http
      Import-Module (Join-Path $Root 'LiveView.psm1') -Force
      if($Index -lt 0){Invoke-LiveServer $Live;return}
      Import-Module (Join-Path $Root 'HikvisionRecorder.psm1') -Force
      $context=New-HikvisionContext 'http://192.168.1.100' 'viewer' $Password '' $Root
      $context.Client.Dispose();$cache=New-Object Net.CredentialCache;$cache.Add([Uri]($Base+'/'),'Digest',(New-Object Net.NetworkCredential('viewer',$Password)))
      $handler=New-Object Net.Http.HttpClientHandler;$handler.Credentials=$cache;$handler.UseProxy=$false
      $context.Client=New-Object Net.Http.HttpClient($handler);$context.Base=$Base
      Invoke-LiveWorker $context $Live $Index
    }.ToString()).AddArgument($PSScriptRoot).AddArgument($Base).AddArgument($Password).AddArgument($Live).AddArgument($index)
    $shells+=@{Shell=$shell;Handle=$shell.BeginInvoke()}
  }
  return ,$shells
}
$browser=New-Object Net.Http.HttpClient;$browser.Timeout=[TimeSpan]::FromSeconds(5)
function Send([string]$Path,[string]$Key='day-key',[string]$From=$origin,[string]$Method='GET',[string]$HostName=''){
  $request=New-Object Net.Http.HttpRequestMessage((New-Object Net.Http.HttpMethod($Method)),('http://127.0.0.1:{0}{1}' -f $Port,$Path))
  if($From){$request.Headers.Add('Origin',$From)};if($Key){$request.Headers.Add('X-MWS-Live',$Key)};if($HostName){$request.Headers.Host=$HostName}
  return $browser.SendAsync($request).GetAwaiter().GetResult()
}
function Read-Json($Response){return ($Response.Content.ReadAsStringAsync().GetAwaiter().GetResult()|ConvertFrom-Json)}
try{
  Import-Module (Join-Path $PSScriptRoot 'LiveView.psm1') -Force
  $base=Start-Mock @{pictureBytes=250000;pictureDelay=120}
  $live=New-LiveState $Port $origin;$live.Cameras=@('1','2','3','4','10','12');$greek=[string][char]0x03A8+[char]0x03A5;$live.Names['10']=$greek
  $shells=Start-TestLive $base $live
  for($i=0;$i -lt 100 -and $live.State -ne 'ON';$i++){Start-Sleep -Milliseconds 100};Assert ($live.State -eq 'ON') ('Local address '+$live.State)

  Assert ([int](Send '/live').StatusCode -eq 401) 'No key from the server yet'
  $live.Key='day-key'
  Assert ([int](Send '/live' 'wrong').StatusCode -eq 401) 'Wrong key'
  Assert ([int](Send '/live' 'day-key' 'https://evil.example').StatusCode -eq 403) 'Other web page'
  Assert ([int](Send '/live' 'day-key' '').StatusCode -eq 403) 'No origin'
  Assert ([int](Send '/live' 'day-key' $origin 'POST').StatusCode -eq 405) 'Only reading'
  $preflight=Send '/live' '' $origin 'OPTIONS'
  Assert ([int]$preflight.StatusCode -eq 204 -and ($preflight.Headers.GetValues('Access-Control-Allow-Private-Network') -join '') -eq 'true') 'Browser permission question'
  Assert (@((Read-Json (Send '/live')).cameras).Count -eq 0) 'No movement'
  Start-Sleep -Milliseconds 800;Assert ((Invoke-RestMethod ($base+'/__state')).PSObject.Properties.Name -notcontains 'pictures') 'The recorder was asked without movement'

  # Six cameras together.
  $live.Cameras|ForEach-Object{$live.Active[$_]=[DateTime]::UtcNow}
  $cameras=@((Read-Json (Send '/live')).cameras);Assert (($cameras.key -join ',') -eq '1,2,3,4,10,12') ('Cameras '+($cameras.key -join ','))
  Assert (@($cameras|Where-Object{$_.key -eq '10'})[0].name -ceq $greek) 'Camera name'
  $start=@{};$live.Cameras|ForEach-Object{$start[$_]=0};$clock=[Diagnostics.Stopwatch]::StartNew();$size=0
  while($clock.Elapsed.TotalSeconds -lt 5){
    $live.Cameras|ForEach-Object{$live.Active[$_]=[DateTime]::UtcNow}
    foreach($key in $live.Cameras){$answer=Send ('/frame?camera={0}&after={1}' -f $key,$start[$key]);if([int]$answer.StatusCode -eq 200){$start[$key]=[int]($answer.Headers.GetValues('X-Frame') -join '');$size=$answer.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult().Length}}
    Start-Sleep -Milliseconds 30
  }
  Write-Host ('Pictures in 5 seconds: '+(($live.Cameras|ForEach-Object{'{0}={1}' -f $_,$start[$_]}) -join ' '))
  Assert (@($live.Cameras|Where-Object{$start[$_] -lt 4}).Count -eq 0) 'Every one of six cameras must move'
  Assert ($size -eq 250004) 'Complete picture'
  $seen=Invoke-RestMethod ($base+'/__state');Assert ($seen.mostBusy -ge 2 -and $seen.mostBusy -le 4) ('Together at the recorder: '+$seen.mostBusy)
  Assert ([int](Send '/frame?camera=7').StatusCode -eq 404) 'A till camera must not open'

  # The screen closed: the recorder is left alone. Old pictures are not shown as live.
  Start-Sleep -Seconds 6;$before=(Invoke-RestMethod ($base+'/__state')).pictures;Start-Sleep -Seconds 2
  Assert ((Invoke-RestMethod ($base+'/__state')).pictures -eq $before) 'Pictures without a screen'
  $live.Frames['1'].At=[DateTime]::UtcNow.AddSeconds(-10);$live.Failed['1']=[DateTime]::UtcNow;$live.Active['1']=[DateTime]::UtcNow
  Assert ([int](Send '/frame?camera=1&after=0').StatusCode -eq 204) 'Old picture'
  $live.Active['1']=[DateTime]::UtcNow.AddSeconds(-20);Assert ((@((Read-Json (Send '/live')).cameras).key -cnotcontains '1')) 'Movement ended'
  Stop-LiveView $live $shells;Write-Host 'PASS six cameras together'

  $wrong=Start-Mock @{};$refused=New-LiveState ($Port+1) $origin;$refused.Key='k';$refused.Cameras=@('1','2','3');$shells=Start-TestLive $wrong $refused 'bad'
  $until=[DateTime]::UtcNow.AddSeconds(5);while([DateTime]::UtcNow -lt $until){$refused.ViewerAt=[DateTime]::UtcNow;1..3|ForEach-Object{$refused.Active[[string]$_]=[DateTime]::UtcNow};Start-Sleep -Milliseconds 200}
  $tries=(Invoke-RestMethod ($wrong+'/__state')).unauthorized;Assert ($tries -ge 1 -and $tries -le 2) ('Wrong logins: '+$tries)
  Stop-LiveView $refused $shells;Write-Host 'PASS a wrong password is tried once'

  # The same two functions that the installed camera program runs, in the same order.
  $program=if(Test-Path (Join-Path $PSScriptRoot 'VideoConnector.ps1')){Join-Path $PSScriptRoot 'VideoConnector.ps1'}else{Join-Path (Split-Path -Parent $PSScriptRoot) 'VideoConnector.ps1'}
  $tree=[Management.Automation.Language.Parser]::ParseFile($program,[ref]$null,[ref]$null)
  $wanted=$tree.FindAll({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and @('Start-LiveScreen','Update-LiveScreen') -contains $node.Name},$true)
  Assert (@($wanted).Count -eq 2) 'Live functions of the camera program'
  Set-StrictMode -Off # as in the camera program
  $Root=$PSScriptRoot;$script:Live=$null;$script:LiveShells=@();$script:Config=@{nvrEndpoint='http://192.168.1.100'};$script:NvrCredential=@{username='viewer';password='unused'}
  Import-Module (Join-Path $Root 'HikvisionRecorder.psm1') -Force
  . ([scriptblock]::Create((@($wanted|ForEach-Object{$_.Extent.Text}) -join "`n")))
  Start-LiveScreen;$first=$script:Live;Start-LiveScreen;Assert ([object]::ReferenceEquals($first,$script:Live)) 'Started twice'
  foreach($name in @('Get-HikvisionState','Get-HikvisionSnapshot','Save-HikvisionClip','Watch-HikvisionZones')){Assert ([bool](Get-Command $name -ErrorAction SilentlyContinue)) ('The camera program lost '+$name)}
  Update-LiveScreen ('{"zoneCameras":["3","10"],"zoneCameraNames":[{"key":"3","name":"A"},{"key":"10","name":"B"}],"liveKey":"abc"}'|ConvertFrom-Json)
  Assert (($script:Live.Cameras -join ',') -eq '3,10' -and $script:Live.Names['10'] -eq 'B' -and $script:Live.Key -eq 'abc') 'Settings from the server'
  for($i=0;$i -lt 100 -and $script:Live.State -eq 'STARTING';$i++){Start-Sleep -Milliseconds 100};Assert ($script:Live.State -eq 'ON') ('Installed address '+$script:Live.State)
  Update-LiveScreen ('{"ok":true}'|ConvertFrom-Json -ErrorAction Stop);Assert ($script:Live.Key -eq '') 'An older server gives no key'
  Stop-LiveView $script:Live $script:LiveShells;Write-Host 'PASS the camera program keeps its own functions'
  Write-Host 'Live view tests PASS'
}finally{foreach($process in $servers){try{$process.Kill()}catch{}};Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue}
