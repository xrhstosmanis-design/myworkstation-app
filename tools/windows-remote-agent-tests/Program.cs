using MyWorkStation.RemoteAgent;
using System.Net;
using System.Text;
int accepted=0,stopped=0;
using var bridge=new LocalRemoteBridge(g=>{accepted++;return true;},()=>stopped++);
using var client=new HttpClient(){BaseAddress=new Uri("http://127.0.0.1:17861"),Timeout=TimeSpan.FromSeconds(4)};
void Check(bool value,string message){if(!value)throw new Exception(message);}
async Task<HttpResponseMessage> Call(string path,HttpMethod method,string? body=null,string? origin="https://myworkstation-app.onrender.com"){
 var request=new HttpRequestMessage(method,path);if(origin!=null)request.Headers.Add("Origin",origin);request.Headers.Add("X-MWS-Local","remote-v2");if(body!=null)request.Content=new StringContent(body,Encoding.UTF8,"application/json");return await client.SendAsync(request);
}
using(var r=await Call("/status",HttpMethod.Get)){Check(r.StatusCode==HttpStatusCode.OK,"status");Check((await r.Content.ReadAsStringAsync()).Contains("\"version\":2"),"version");Check(r.Headers.GetValues("Access-Control-Allow-Origin").Single()=="https://myworkstation-app.onrender.com","exact CORS origin");}
using(var r=await Call("/status",HttpMethod.Get,origin:"https://evil.invalid"))Check(r.StatusCode==HttpStatusCode.Forbidden,"foreign browser");
using(var r=await Call("/status",HttpMethod.Get,origin:null))Check(r.StatusCode==HttpStatusCode.Forbidden,"missing origin");
using(var r=await Call("/accept",HttpMethod.Post,"{\"grant\":\"bad\"}"))Check(r.StatusCode==HttpStatusCode.BadRequest,"short grant");
using(var r=await Call("/accept",HttpMethod.Post,"{\"grant\":\""+new string('a',43)+"\"}"))Check(r.StatusCode==HttpStatusCode.OK,"explicit handoff");
Check(accepted==1,"not auto-accepted");
using(var r=await Call("/stop",HttpMethod.Post,"{}"))Check(r.StatusCode==HttpStatusCode.OK,"stop");
Check(stopped==1,"independent stop");
using(var r=await Call("/exec",HttpMethod.Post,"{}"))Check(r.StatusCode==HttpStatusCode.BadRequest,"no shell endpoint");
// An HTTP server may close/reset a socket with an unread oversized body instead
// of delivering its rejection body. Verify both the declared bound and fail-closed
// handling of actual bytes; a timeout, success or consent callback is never valid.
using(var socket=new System.Net.Sockets.TcpClient()){
 await socket.ConnectAsync(IPAddress.Loopback,17861);using var stream=socket.GetStream();
 using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(4));
 var headers=Encoding.ASCII.GetBytes("POST /accept HTTP/1.1\r\nHost: 127.0.0.1:17861\r\nOrigin: https://myworkstation-app.onrender.com\r\nX-MWS-Local: remote-v2\r\nContent-Length: 9000\r\n\r\n");
 await stream.WriteAsync(headers,timeout.Token);using var reader=new StreamReader(stream,Encoding.ASCII);var statusLine=await reader.ReadLineAsync(timeout.Token);
 Check(statusLine?.StartsWith("HTTP/1.1 400 ")==true,"oversized declared body rejected before reading/allocation");
}
try{using var r=await Call("/accept",HttpMethod.Post,new string('a',9000));Check(r.StatusCode==HttpStatusCode.BadRequest,"bounded request body");}
catch(HttpRequestException e)when(e.InnerException is System.IO.IOException){/* TCP reset is a fail-closed oversized-body rejection. */}
Check(accepted==1,"oversized bytes never invoke consent");
Console.WriteLine("Remote Agent actual loopback HTTP tests PASS; desktop/Windows consent remains NOT TESTED.");

// Exercise the exact native command/capture lifecycle without operating a desktop.
{
 using var cancel=new CancellationTokenSource();
 var first=new TaskCompletionSource<System.Text.Json.JsonElement>(TaskCreationOptions.RunContinuationsAsynchronously);
 var next=new TaskCompletionSource<System.Text.Json.JsonElement>(TaskCreationOptions.RunContinuationsAsynchronously);
 var applied=new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
 int polls=0,inputs=0,failures=0;
 await using var channel=new RemoteCommandChannel(ct=>++polls==1?first.Task:next.Task.WaitAsync(ct),_=>{inputs++;applied.TrySetResult(true);},()=>true,()=>failures++,cancel.Token);
 long now=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
 first.SetResult(System.Text.Json.JsonSerializer.SerializeToElement(new{commands=new object[]{new{type="key",key="Enter",at=now-5000,ageMs=5000},new{type="text",text="Ελληνικά",at=now,ageMs=0}}}));
 await applied.Task.WaitAsync(TimeSpan.FromSeconds(2));Check(inputs==1,"stale native input discarded");
 var watch=System.Diagnostics.Stopwatch.StartNew();await channel.WaitForCapture(cancel.Token);Check(watch.ElapsedMilliseconds<700,"input wakes screenshot before the 900ms idle wait");
 using(var quiet=new CancellationTokenSource(100)){
  try{await channel.WaitForCapture(quiet.Token);throw new Exception("duplicate capture wake");}catch(OperationCanceledException)when(quiet.IsCancellationRequested){}
 }
 cancel.Cancel();await channel.Completion.WaitAsync(TimeSpan.FromSeconds(2));Check(failures==0,"STOP cancellation is not a reconnect or input retry");
}
{
 using var cancel=new CancellationTokenSource();
 var delayed=new TaskCompletionSource<System.Text.Json.JsonElement>(TaskCreationOptions.RunContinuationsAsynchronously);int inputs=0,failures=0;
 var channel=new RemoteCommandChannel(_=>delayed.Task,_=>inputs++,()=>true,()=>failures++,cancel.Token);
 var closing=channel.DisposeAsync();
 delayed.SetResult(System.Text.Json.JsonSerializer.SerializeToElement(new{commands=new[]{new{type="key",key="Enter",at=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),ageMs=0}}}));
 await closing;Check(inputs==0&&failures==0,"late command response after STOP never applies");
}
{
 using var cancel=new CancellationTokenSource();int failures=0,inputs=0;string? reason=null;
 await using var channel=new RemoteCommandChannel(_=>Task.FromException<System.Text.Json.JsonElement>(new HttpRequestException("uncertain transport")),_=>inputs++,()=>true,()=>{failures++;cancel.Cancel();},cancel.Token,cause=>reason=cause,TimeSpan.Zero);
 await channel.Completion;Check(failures==1&&inputs==0&&cancel.IsCancellationRequested,"uncertain command transport stops session once the reconnect window is exhausted");
 Check(reason=="COMMAND_TRANSPORT_ERROR","native transport failure emits safe categorical stop reason");
}
{
 using var cancel=new CancellationTokenSource();int failures=0;string? reason=null;
 await using var channel=new RemoteCommandChannel(_=>Task.FromException<System.Text.Json.JsonElement>(new TaskCanceledException("poll timed out")),_=>{},()=>true,()=>{failures++;cancel.Cancel();},cancel.Token,cause=>reason=cause,TimeSpan.Zero);
 await channel.Completion;Check(failures==1&&reason=="COMMAND_POLL_TIMEOUT","native poll timeout is distinguished from operator STOP");
}
{
 using var cancel=new CancellationTokenSource();int failures=0;string? reason=null;
 await using var channel=new RemoteCommandChannel(_=>Task.FromException<System.Text.Json.JsonElement>(new System.Text.Json.JsonException("bad reply")),_=>{},()=>true,()=>{failures++;cancel.Cancel();},cancel.Token,cause=>reason=cause,TimeSpan.Zero);
 await channel.Completion;Check(failures==1&&reason=="COMMAND_RESPONSE_ERROR","native bad response is distinguished from operator STOP");
}
{
 // Simulate Windows clock being many hours behind the server: the native Agent
 // must accept only server-measured fresh input rather than comparing epochs.
 using var cancel=new CancellationTokenSource();
 int applied=0;var delivered=new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
 var block=new TaskCompletionSource<System.Text.Json.JsonElement>(TaskCreationOptions.RunContinuationsAsynchronously);
 int polls=0;
 await using var channel=new RemoteCommandChannel(ct=>++polls==1?
  Task.FromResult(System.Text.Json.JsonSerializer.SerializeToElement(new{commands=new object[]{
   new{type="key",key="Enter",at=123L,ageMs=0},
   new{type="key",key="Escape",at=123L,ageMs=3000},
   new{type="key",key="Backspace",at=123L}
  }})):block.Task.WaitAsync(ct),
  _=>{applied++;delivered.TrySetResult(true);},()=>true,()=>cancel.Cancel(),cancel.Token);
 await delivered.Task.WaitAsync(TimeSpan.FromSeconds(2));
 Check(applied==1,"only fresh server-age input applied despite clock skew, missing or expired age fails closed");
 cancel.Cancel();await channel.Completion.WaitAsync(TimeSpan.FromSeconds(2));
}
{
 // A transient network gap re-issues only the empty long poll; no input is replayed.
 using var cancel=new CancellationTokenSource();int failures=0,polls=0,applied=0;var states=new List<bool>();
 var delivered=new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);var block=new TaskCompletionSource<System.Text.Json.JsonElement>(TaskCreationOptions.RunContinuationsAsynchronously);
 await using var channel=new RemoteCommandChannel(ct=>++polls switch{
   1=>Task.FromException<System.Text.Json.JsonElement>(new HttpRequestException("wifi blip")),
   2=>Task.FromException<System.Text.Json.JsonElement>(new TaskCanceledException("slow")),
   3=>Task.FromResult(System.Text.Json.JsonSerializer.SerializeToElement(new{commands=new[]{new{type="key",key="Enter",at=1L,ageMs=0}}})),
   _=>block.Task.WaitAsync(ct)},
  _=>{applied++;delivered.TrySetResult(true);},()=>true,()=>failures++,cancel.Token,null,TimeSpan.FromSeconds(30),lost=>states.Add(lost));
 await delivered.Task.WaitAsync(TimeSpan.FromSeconds(10));
 Check(failures==0&&applied==1&&polls>=3,"transient poll failures reconnect without stopping the session");
 Check(states.Count==2&&states[0]&&!states[1],"reconnecting state is reported once and cleared on success");
 cancel.Cancel();await channel.Completion.WaitAsync(TimeSpan.FromSeconds(2));
}
{
 // A server-ended session (410/403/404/401) is never retried, even inside the window.
 using var cancel=new CancellationTokenSource();int failures=0,polls=0;
 await using var channel=new RemoteCommandChannel(_=>{polls++;return Task.FromException<System.Text.Json.JsonElement>(new HttpRequestException("gone",null,System.Net.HttpStatusCode.Gone));},_=>{},()=>true,()=>{failures++;cancel.Cancel();},cancel.Token,null,TimeSpan.FromSeconds(30));
 await channel.Completion.WaitAsync(TimeSpan.FromSeconds(2));Check(failures==1&&polls==1,"terminal server status stops immediately without retry");
}
Console.WriteLine("Remote command wake, stale input, cancellation and uncertain transport tests PASS; physical speed remains NOT TESTED.");
