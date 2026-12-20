using System.Drawing.Imaging;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Runtime.InteropServices;
using System.Text.Json;

namespace MyWorkStation.RemoteAgent;
internal static class Program {
 [STAThread] static void Main(){using var singleton=new Mutex(true,@"Local\MyWorkStationRemoteAgentV2",out bool first);if(!first){MessageBox.Show("Το MyWorkStation Remote Agent είναι ήδη ανοικτό σε αυτό το PC.");return;}ApplicationConfiguration.Initialize();Application.Run(new AgentForm());}
}
internal sealed partial class AgentForm:Form {
 const string Origin="https://myworkstation-app.onrender.com";
 readonly TextBox code=new(){Width=120,MaxLength=6,UseSystemPasswordChar=true};
 readonly CheckBox consent=new(){Text="Επιτρέπω προβολή οθόνης και ποντίκι/πληκτρολόγιο τώρα.",AutoSize=true};
 readonly Label status=new(){Text="Δεν υπάρχει ενεργή σύνδεση.",AutoSize=true};
 readonly Button connect=new(){Text="Αποδοχή και σύνδεση",AutoSize=true},stop=new(){Text="ΔΙΑΚΟΠΗ ΠΡΟΣΒΑΣΗΣ",AutoSize=true,Enabled=false,BackColor=Color.LightCoral};
 readonly HttpClient http=new(){BaseAddress=new Uri(Origin),Timeout=TimeSpan.FromSeconds(10)};
 readonly HttpClient commandHttp=new(){BaseAddress=new Uri(Origin),Timeout=TimeSpan.FromSeconds(15)};
 CancellationTokenSource? session;string? token,sessionJob;
 public AgentForm(){
  Text="MyWorkStation · Remote Assist";
  AutoScaleDimensions=new SizeF(96F,96F);AutoScaleMode=AutoScaleMode.Dpi;
  Font=new Font("Segoe UI",12F);ClientSize=new Size(700,500);MinimumSize=new Size(600,420);
  FormBorderStyle=FormBorderStyle.Sizable;MaximizeBox=true;StartPosition=FormStartPosition.CenterScreen;TopMost=true;
  code.Font=new Font("Segoe UI",20F);code.Width=220;code.Margin=new Padding(3,8,3,16);
  consent.AutoSize=false;consent.Margin=new Padding(3,10,3,10);
  var panel=new FlowLayoutPanel(){Dock=DockStyle.Fill,FlowDirection=FlowDirection.TopDown,WrapContents=false,AutoScroll=true,Padding=new Padding(20)};
  var intro=new Label(){Text="Πρόσβαση μόνο με δική σας αποδοχή. Κρατήστε το παράθυρο ανοικτό.\nΟ διαχειριστής μπορεί να δει όλη την κύρια οθόνη και να την χειριστεί.",AutoSize=true,Margin=new Padding(3,3,3,16)};
  var codeLabel=new Label(){Text="Εξαψήφιος κωδικός από τον διαχειριστή",AutoSize=true};
  panel.Controls.Add(intro);panel.Controls.Add(codeLabel);panel.Controls.Add(code);panel.Controls.Add(consent);
  var footer=new TableLayoutPanel(){Dock=DockStyle.Bottom,AutoSize=true,ColumnCount=2,RowCount=2,Padding=new Padding(16)};
  footer.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,50F));footer.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,50F));
  footer.RowStyles.Add(new RowStyle(SizeType.AutoSize));footer.RowStyles.Add(new RowStyle(SizeType.AutoSize));
  foreach(var button in new[]{connect,stop}){button.Dock=DockStyle.Fill;button.MinimumSize=new Size(0,56);button.Margin=new Padding(4);button.Padding=new Padding(8);}
  footer.Controls.Add(connect,0,0);footer.Controls.Add(stop,1,0);
  status.Margin=new Padding(4,10,4,4);footer.Controls.Add(status,0,1);footer.SetColumnSpan(status,2);
  Controls.Add(panel);Controls.Add(footer);
  void FitText(){
   int width=Math.Max(200,panel.ClientSize.Width-panel.Padding.Horizontal-SystemInformation.VerticalScrollBarWidth-12);
   intro.MaximumSize=new Size(width,0);codeLabel.MaximumSize=new Size(width,0);
   consent.Width=width;
   consent.Height=Math.Max(48,TextRenderer.MeasureText(consent.Text,consent.Font,new Size(Math.Max(100,width-32),0),TextFormatFlags.WordBreak).Height+16);
   status.MaximumSize=new Size(Math.Max(200,footer.ClientSize.Width-footer.Padding.Horizontal-12),0);
  }
  panel.Resize+=(_,_)=>FitText();footer.Resize+=(_,_)=>FitText();Shown+=(_,_)=>FitText();
  ConfigureAttended(panel);
  connect.Click+=async(_,_)=>await Start();stop.Click+=(_,_)=>Stop();consent.CheckedChanged+=(_,_)=>{if(!consent.Checked)Stop();};FormClosing+=(_,_)=>Stop();
 }

 void Stop(){session?.Cancel();status.Text="Η πρόσβαση διακόπηκε.";stop.Enabled=false;}
 void ShowReconnecting(bool lost,int generation){if(generation!=supportGeneration||session==null)return;status.Text=lost?"Χάθηκε στιγμιαία η σύνδεση · επανασύνδεση… (ΔΙΑΚΟΠΗ σταματά αμέσως)":"ΕΝΕΡΓΗ ΠΡΟΣΒΑΣΗ · Πατήστε ΔΙΑΚΟΠΗ οποιαδήποτε στιγμή.";}
 async Task Start()=>await StartRemote(null);
 async Task StartRemote(string? grant){
  if(session!=null||(grant==null&&!consent.Checked)){status.Text="Απαιτείται τοπική αποδοχή.";return;}
  if(grant==null&&(code.Text.Length!=6||code.Text.Any(c=>c<'0'||c>'9'))){status.Text="Συμπληρώστε μόνο τον εξαψήφιο κωδικό.";return;}
  if(grant!=null){consent.Checked=true;TopMost=true;WindowState=FormWindowState.Normal;Show();Activate();BringToFront();}
  supportGeneration++;fileBusy=false;invitedMode=grant!=null;connect.Enabled=false;code.Enabled=false;session=new CancellationTokenSource();var ct=session.Token;RemoteCommandChannel? commandChannel=null;var generation=supportGeneration;var ownerSession=session;string nativeStopReason="DEVICE_STOP";
  try{
   var paired=grant==null?await http.PostAsJsonAsync("/api/remote-agent/pair-code",new{code=code.Text,localConsent=true},ct):await http.PostAsJsonAsync("/api/remote-support/pair",new{grant},ct);
   paired.EnsureSuccessStatusCode();var pair=await paired.Content.ReadFromJsonAsync<JsonElement>(cancellationToken:ct);
   token=pair.GetProperty("token").GetString();sessionJob=pair.GetProperty("jobId").GetString()??throw new InvalidOperationException("Λείπει η συνεδρία.");code.Clear();stop.Enabled=true;status.Text="ΕΝΕΡΓΗ ΠΡΟΣΒΑΣΗ · Πατήστε ΔΙΑΚΟΠΗ οποιαδήποτε στιγμή.";
   activeBase=invitedMode?$"/api/remote-support/device/{Uri.EscapeDataString(sessionJob)}":$"/api/remote-agent/{Uri.EscapeDataString(sessionJob)}";
   sendFile.Enabled=invitedMode;
   if(invitedMode){
    var commandPath=activeBase+"/commands";var commandToken=token;
    commandChannel=new RemoteCommandChannel(async cancellation=>{
     using var request=new HttpRequestMessage(HttpMethod.Get,commandPath);request.Headers.Authorization=new AuthenticationHeaderValue("Bearer",commandToken);
     using var response=await commandHttp.SendAsync(request,cancellation);response.EnsureSuccessStatusCode();return await response.Content.ReadFromJsonAsync<JsonElement>(cancellationToken:cancellation);
    },command=>NativeInput.Apply(command,Screen.PrimaryScreen?.Bounds??throw new InvalidOperationException("Δεν υπάρχει οθόνη.")),()=>!ct.IsCancellationRequested&&consent.Checked&&supportGeneration==generation,()=>ownerSession.Cancel(),ct,reason=>nativeStopReason=reason,RemoteCommandChannel.DefaultReconnectWindow,lost=>ShowReconnecting(lost,generation));
   }
   long? expiresAt=pair.GetProperty("expiresAt").ValueKind==JsonValueKind.Null?null:pair.GetProperty("expiresAt").GetInt64();
   // A short network gap must not end an attended session: retry frame uploads for up to
   // the reconnect window, then stop with an explicit, audited DEVICE_NETWORK_LOST reason.
   var lastUpload=System.Diagnostics.Stopwatch.GetTimestamp();int frameAttempt=0;byte[]? lastHash=null;
   while(!ct.IsCancellationRequested&&(!expiresAt.HasValue||DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()<expiresAt.Value)){
    var bounds=Screen.PrimaryScreen?.Bounds??throw new InvalidOperationException("Δεν υπάρχει οθόνη.");
    using var capture=new Bitmap(bounds.Width,bounds.Height);using(var graphics=Graphics.FromImage(capture))graphics.CopyFromScreen(bounds.Location,Point.Empty,bounds.Size);
    int width=Math.Min(1600,bounds.Width),height=(int)Math.Round(bounds.Height*(double)width/bounds.Width);
    using var resized=new Bitmap(capture,new Size(width,height));using var stream=new MemoryStream();
    var codec=ImageCodecInfo.GetImageEncoders().First(c=>c.MimeType=="image/jpeg");using var parameters=new EncoderParameters(1);parameters.Param[0]=new EncoderParameter(System.Drawing.Imaging.Encoder.Quality,45L);resized.Save(stream,codec,parameters);
    var jpegBytes=stream.ToArray();var hash=System.Security.Cryptography.SHA256.HashData(jpegBytes);
    // Unchanged screen: skip the upload (commands use their own channel) but keep the
    // controller's frame fresh well inside its 5-second freshness window.
    if(invitedMode&&frameAttempt==0&&lastHash!=null&&hash.AsSpan().SequenceEqual(lastHash)&&System.Diagnostics.Stopwatch.GetElapsedTime(lastUpload)<TimeSpan.FromMilliseconds(2500)){
     if(commandChannel!=null)await commandChannel.WaitForCapture(ct);else await Task.Delay(900,ct);
     continue;
    }
    JsonElement result;
    try{
     using var request=new HttpRequestMessage(HttpMethod.Post,$"{activeBase}/frame"){Content=JsonContent.Create(new{jpeg=Convert.ToBase64String(jpegBytes),width=bounds.Width,height=bounds.Height,separateCommands=invitedMode})};request.Headers.Authorization=new AuthenticationHeaderValue("Bearer",token);
     using var response=await http.SendAsync(request,ct);response.EnsureSuccessStatusCode();result=await response.Content.ReadFromJsonAsync<JsonElement>(cancellationToken:ct);
    }catch(Exception e)when(!ct.IsCancellationRequested&&(e is TaskCanceledException||e is JsonException||(e is HttpRequestException h&&!RemoteCommandChannel.IsTerminal(h)))){
     if(System.Diagnostics.Stopwatch.GetElapsedTime(lastUpload)>=RemoteCommandChannel.DefaultReconnectWindow){nativeStopReason="DEVICE_NETWORK_LOST";throw;}
     if(frameAttempt==0)ShowReconnecting(true,generation);
     await Task.Delay(TimeSpan.FromMilliseconds(Math.Min(5000,500*(1<<Math.Min(frameAttempt,4)))),ct);frameAttempt++;
     continue;
    }
    if(frameAttempt>0)ShowReconnecting(false,generation);
    frameAttempt=0;lastUpload=System.Diagnostics.Stopwatch.GetTimestamp();lastHash=hash;
    bool appliedInput=false;
    foreach(var command in result.GetProperty("commands").EnumerateArray()){
     if(ct.IsCancellationRequested||!consent.Checked)break;
     // Never apply delayed input after an interruption or against an old screen.
     if(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()-command.GetProperty("at").GetInt64()>3000)continue;
     NativeInput.Apply(command,bounds);appliedInput=true;
    }
    if(invitedMode&&result.TryGetProperty("files",out var files))UpdateIncoming(files,ct);
    // Show the result of an input promptly without increasing idle capture traffic.
    NativeInput.ReleaseHeld(false);
    if(commandChannel!=null)await commandChannel.WaitForCapture(ct);else await Task.Delay(appliedInput?75:900,ct);
   }
  }catch(OperationCanceledException){}catch(Exception){status.Text="Η σύνδεση σταμάτησε. Ελέγξτε τον κωδικό/διαθεσιμότητα με τον διαχειριστή.";}
  finally{
   NativeInput.ReleaseHeld(true);
   ownerSession.Cancel();if(commandChannel!=null)await commandChannel.DisposeAsync();
   if(token!=null&&sessionJob!=null)try{using var request=new HttpRequestMessage(HttpMethod.Post,$"{activeBase}/{(invitedMode?"stop":"device-stop")}"){Content=invitedMode?JsonContent.Create(new{reason=nativeStopReason}):null};request.Headers.Authorization=new AuthenticationHeaderValue("Bearer",token);using var response=await http.SendAsync(request);}catch{}
   session?.Cancel();sendFile.Enabled=false;incoming.Controls.Clear();handledFiles.Clear();activeBase=null;token=null;sessionJob=null;session?.Dispose();session=null;stop.Enabled=false;connect.Enabled=true;code.Enabled=true;consent.Checked=false;http.DefaultRequestHeaders.Authorization=null;
  }
 }
 protected override void Dispose(bool disposing){if(disposing){session?.Cancel();bridgeServer?.Dispose();http.Dispose();commandHttp.Dispose();}base.Dispose(disposing);}
}
internal static class NativeInput {
 [StructLayout(LayoutKind.Sequential)] struct INPUT{public uint type;public UNION u;}
 [StructLayout(LayoutKind.Explicit)] struct UNION{[FieldOffset(0)]public MOUSEINPUT mouse;[FieldOffset(0)]public KEYBDINPUT key;}
 [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT{public int dx,dy;public uint data,flags,time;public UIntPtr extra;}
 [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT{public ushort vk,scan;public uint flags,time;public UIntPtr extra;}
 [DllImport("user32.dll",SetLastError=true)] static extern uint SendInput(uint count,INPUT[] inputs,int size);
 [DllImport("user32.dll")] static extern bool SetCursorPos(int x,int y);
 static void Send(params INPUT[] inputs){if(SendInput((uint)inputs.Length,inputs,Marshal.SizeOf<INPUT>())!=inputs.Length)throw new InvalidOperationException("Τα Windows δεν επέτρεψαν την εντολή.");}
 static INPUT Mouse(uint flags,uint data=0)=>new(){type=0,u=new UNION{mouse=new MOUSEINPUT{flags=flags,data=data}}};
 static INPUT Key(ushort vk,uint flags=0,ushort scan=0)=>new(){type=1,u=new UNION{key=new KEYBDINPUT{vk=vk,flags=flags,scan=scan}}};
 static bool leftHeld;static long leftHeldSince;
 static void Place(Rectangle bounds,double x,double y)=>SetCursorPos(bounds.Left+Math.Min(bounds.Width-1,(int)(x*bounds.Width)),bounds.Top+Math.Min(bounds.Height-1,(int)(y*bounds.Height)));
 // A drag never stays pressed after a lost "up": released on session end or after 15s.
 public static void ReleaseHeld(bool force){if(leftHeld&&(force||Environment.TickCount64-leftHeldSince>15000)){try{Send(Mouse(0x0004u));}catch{}leftHeld=false;}}
 public static void Apply(JsonElement command,Rectangle bounds){
  switch(command.GetProperty("type").GetString()){
   case "click":var x=command.GetProperty("x").GetDouble();var y=command.GetProperty("y").GetDouble();if(x<0||x>1||y<0||y>1)return;SetCursorPos(bounds.Left+Math.Min(bounds.Width-1,(int)(x*bounds.Width)),bounds.Top+Math.Min(bounds.Height-1,(int)(y*bounds.Height)));bool right=command.GetProperty("button").GetString()=="right";Send(Mouse(right?0x0008u:0x0002u),Mouse(right?0x0010u:0x0004u));break;
   case "move":{var mx=command.GetProperty("x").GetDouble();var my=command.GetProperty("y").GetDouble();if(mx<0||mx>1||my<0||my>1)return;Place(bounds,mx,my);break;}
   case "button":{var bx=command.GetProperty("x").GetDouble();var by=command.GetProperty("y").GetDouble();if(bx<0||bx>1||by<0||by>1||command.GetProperty("button").GetString()!="left")return;Place(bounds,bx,by);var down=command.GetProperty("action").GetString()=="down";if(down==leftHeld)return;Send(Mouse(down?0x0002u:0x0004u));leftHeld=down;leftHeldSince=Environment.TickCount64;break;}
   case "wheel":Send(Mouse(0x0800,unchecked((uint)(command.GetProperty("direction").GetInt32()*120))));break;
   case "key":var keys=new Dictionary<string,ushort>{{"Enter",13},{"Tab",9},{"Backspace",8},{"Delete",46},{"Escape",27},{"ArrowLeft",37},{"ArrowUp",38},{"ArrowRight",39},{"ArrowDown",40},{"Home",36},{"End",35},{"PageUp",33},{"PageDown",34}};if(keys.TryGetValue(command.GetProperty("key").GetString()??"",out var key))Send(Key(key),Key(key,2));break;
   case "text":var text=command.GetProperty("text").GetString()??"";if(text.Length>200||text.Any(char.IsControl))return;foreach(char c in text)Send(Key(0,4,c),Key(0,6,c));break;
  }
 }
}
