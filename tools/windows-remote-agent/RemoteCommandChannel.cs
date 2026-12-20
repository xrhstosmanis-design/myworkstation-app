using System.Net;
using System.Text.Json;

namespace MyWorkStation.RemoteAgent;

// Runs on the caller's UI context. It never retries or replays an input: a lost poll
// response loses its commands (fail closed). Only the empty long-poll request itself is
// re-issued after a transient network gap, for at most the reconnect window.
internal sealed class RemoteCommandChannel : IAsyncDisposable {
 public static readonly TimeSpan DefaultReconnectWindow=TimeSpan.FromSeconds(40);
 readonly CancellationTokenSource lifetime;
 readonly SemaphoreSlim captureWake = new(0,1);
 readonly Action<string>? diagnostic;
 readonly TimeSpan reconnectWindow;
 readonly Action<bool>? reconnecting;
 public Task Completion { get; }
 public RemoteCommandChannel(Func<CancellationToken,Task<JsonElement>> poll,Action<JsonElement> apply,Func<bool> allowed,Action failed,CancellationToken token,Action<string>? diagnostic=null,TimeSpan? reconnectWindow=null,Action<bool>? reconnecting=null) {
  this.diagnostic=diagnostic;
  this.reconnectWindow=reconnectWindow??DefaultReconnectWindow;
  this.reconnecting=reconnecting;
  lifetime=CancellationTokenSource.CreateLinkedTokenSource(token);
  Completion=Run(poll,apply,allowed,failed);
 }
 // The server has ended or revoked the session: never retry these.
 public static bool IsTerminal(HttpRequestException e)=>e.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden or HttpStatusCode.NotFound or HttpStatusCode.Gone or HttpStatusCode.Conflict or HttpStatusCode.BadRequest;
 async Task Run(Func<CancellationToken,Task<JsonElement>> poll,Action<JsonElement> apply,Func<bool> allowed,Action failed) {
  var lastSuccess=System.Diagnostics.Stopwatch.GetTimestamp();int attempt=0;
  while(!lifetime.IsCancellationRequested) {
   string? cause=null;
   try {
    var response=await poll(lifetime.Token);
    var receivedAt=System.Diagnostics.Stopwatch.GetTimestamp();
    if(attempt>0)reconnecting?.Invoke(false);
    attempt=0;lastSuccess=receivedAt;
    foreach(var command in response.GetProperty("commands").EnumerateArray()) {
     lifetime.Token.ThrowIfCancellationRequested();
     if(!allowed())return;
     // Both values are monotonic within their respective machines: the server
     // measures queue age at dequeue, then the Agent measures time since receipt.
     // Never compare Windows wall-clock time with a server timestamp.
     if(!command.TryGetProperty("ageMs",out var ageValue)||!ageValue.TryGetInt64(out long serverAgeMs)||serverAgeMs<0||serverAgeMs>=3000)continue;
     if(serverAgeMs+System.Diagnostics.Stopwatch.GetElapsedTime(receivedAt).TotalMilliseconds>=3000)continue;
     apply(command);
     // Coalesce input bursts into one prompt capture; idle capture stays at 900ms.
     if(captureWake.CurrentCount==0)captureWake.Release();
    }
    continue;
   }
   catch(OperationCanceledException)when(lifetime.IsCancellationRequested){return;}
   catch(HttpRequestException e)when(IsTerminal(e)){diagnostic?.Invoke("COMMAND_TRANSPORT_ERROR");failed();return;}
   catch(OperationCanceledException){cause="COMMAND_POLL_TIMEOUT";}
   catch(HttpRequestException){cause="COMMAND_TRANSPORT_ERROR";}
   catch(JsonException){cause="COMMAND_RESPONSE_ERROR";}
   catch{cause="COMMAND_CHANNEL_ERROR";}
   if(System.Diagnostics.Stopwatch.GetElapsedTime(lastSuccess)>=reconnectWindow){diagnostic?.Invoke(cause!);failed();return;}
   if(attempt==0)reconnecting?.Invoke(true);
   var wait=TimeSpan.FromMilliseconds(Math.Min(5000,500*(1<<Math.Min(attempt,4))));attempt++;
   try{await Task.Delay(wait,lifetime.Token);}catch(OperationCanceledException){return;}
  }
 }
 public async Task WaitForCapture(CancellationToken token) {
  if(await captureWake.WaitAsync(900,token))await Task.Delay(75,token);
 }
 public async ValueTask DisposeAsync() {
  lifetime.Cancel();await Completion;lifetime.Dispose();captureWake.Dispose();
 }
}
