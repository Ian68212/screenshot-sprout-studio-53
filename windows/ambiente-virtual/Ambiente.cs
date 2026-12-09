using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using System.Security.Cryptography;
using System.Windows.Forms;

internal static class Native {
    internal delegate bool EnumCallback(IntPtr h,IntPtr arg);
    [DllImport("user32.dll")] internal static extern bool EnumWindows(EnumCallback callback,IntPtr arg);
    [DllImport("user32.dll")] internal static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] internal static extern int GetWindowText(IntPtr h,System.Text.StringBuilder title,int length);
    [DllImport("user32.dll")] internal static extern uint GetWindowThreadProcessId(IntPtr h,out uint process);

    [StructLayout(LayoutKind.Sequential)] internal struct Rect {internal int left,top,right,bottom;}
    [StructLayout(LayoutKind.Sequential)] internal struct Thumbnail {
        internal uint flags;internal Rect destination,source;internal byte opacity;
        internal int visible,clientOnly;
    }
    [DllImport("dwmapi.dll")] internal static extern int DwmRegisterThumbnail(IntPtr destination,IntPtr source,out IntPtr thumbnail);
    [DllImport("dwmapi.dll")] internal static extern int DwmQueryThumbnailSourceSize(IntPtr thumbnail,out Size size);
    [DllImport("dwmapi.dll")] internal static extern int DwmUpdateThumbnailProperties(IntPtr thumbnail,ref Thumbnail properties);
    [DllImport("dwmapi.dll")] internal static extern int DwmUnregisterThumbnail(IntPtr thumbnail);
    [DllImport("user32.dll")] internal static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] internal static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] internal static extern bool ShowWindow(IntPtr window,int command);
    [DllImport("user32.dll")] internal static extern bool PostMessage(IntPtr handle,uint msg,IntPtr w,IntPtr l);
    [DllImport("user32.dll")] internal static extern bool IsWindow(IntPtr handle);
}
internal sealed class ConsoleButton : Button {
    readonly Color accent;
    readonly bool primary;
    readonly System.Windows.Forms.Timer transition=new System.Windows.Forms.Timer();
    int glow,goal;
    internal ConsoleButton(Color color,bool solid=false){
        accent=color;primary=solid;FlatStyle=FlatStyle.Flat;FlatAppearance.BorderSize=0;
        Cursor=Cursors.Hand;DoubleBuffered=true;
        transition.Interval=24;
        transition.Tick+=(s,e)=>{
            glow+=Math.Sign(goal-glow)*Math.Min(25,Math.Abs(goal-glow));
            Invalidate();if(glow==goal)transition.Stop();
        };
    }
    void Fade(int value){
        goal=value;
        if(SystemInformation.IsMenuAnimationEnabled && !SystemInformation.HighContrast)transition.Start();
        else {glow=goal;Invalidate();}
    }
    protected override void OnMouseEnter(EventArgs e){base.OnMouseEnter(e);Fade(125);}
    protected override void OnMouseLeave(EventArgs e){base.OnMouseLeave(e);Fade(0);}
    protected override void OnPaint(PaintEventArgs e){
        if(SystemInformation.HighContrast){base.OnPaint(e);return;}
        int w=Width-1,h=Height-1;if(w<10||h<10)return;
        var shape=new[]{new Point(6,1),new Point(w,1),new Point(w,h-6),new Point(w-6,h),new Point(1,h),new Point(1,7)};
        var g=e.Graphics;
        g.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
        g.Clear(Parent==null?BackColor:Parent.BackColor);
        using(var fill=new SolidBrush(primary?accent:Color.FromArgb(24,49,68)))
        using(var light=new SolidBrush(Color.FromArgb(glow,primary?Color.White:accent)))
        using(var edge=new Pen(Focused?Color.White:accent)){
            g.FillPolygon(fill,shape);g.FillPolygon(light,shape);g.DrawPolygon(edge,shape);
        }
        TextRenderer.DrawText(g,Text,Font,ClientRectangle,!Enabled?Color.Gray:primary?Color.FromArgb(11,25,39):Color.White,
            TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter|TextFormatFlags.NoPadding);
        if(Focused&&ShowFocusCues)ControlPaint.DrawFocusRectangle(g,Rectangle.Inflate(ClientRectangle,-5,-4));
    }
    protected override void Dispose(bool disposing){if(disposing)transition.Dispose();base.Dispose(disposing);}
}
internal sealed class ConsoleSurface : Panel {
    internal ConsoleSurface(){DoubleBuffered=true;BackColor=Color.FromArgb(10,20,32);}
    protected override void OnPaint(PaintEventArgs e){
        base.OnPaint(e);
        using(var pen=new Pen(Color.FromArgb(23,40,55))){
            for(int x=0;x<Width;x+=32)e.Graphics.DrawLine(pen,x,0,x,Height);
            for(int y=0;y<Height;y+=32)e.Graphics.DrawLine(pen,0,y,Width,y);
        }
    }
}
[ComImport,Guid("56FDF342-FD6D-11d0-958A-006097C9A090"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IWindowsTaskbar {
    void HrInit();
    void AddTab(IntPtr window);
    void DeleteTab(IntPtr window);
}
internal sealed class BrowserTile : Panel {
    internal readonly int Profile;
    internal string Symbol="";
    internal readonly Panel Screen = new Panel();
    internal readonly Label Title = new Label();
    internal Process Chrome;
    internal IntPtr Window;
    internal DateTime Started;
    internal BrowserTile(int id) {
        Profile=id; BackColor=Color.FromArgb(54,113,135); Padding=new Padding(2);
        Screen.Dock=DockStyle.Fill; Screen.BackColor=Color.FromArgb(17,36,52); Screen.Cursor=Cursors.Hand;
        Title.Text="Perfil "+id; Title.ForeColor=Color.White;Title.Dock=DockStyle.Fill;
        Title.Padding=new Padding(7,0,0,0);Title.TextAlign=ContentAlignment.MiddleLeft; Title.Cursor=Cursors.SizeAll;
        Controls.Add(Screen);
    }
    IWindowsTaskbar taskbar;
    internal readonly Button DockButton=new ConsoleButton(Color.FromArgb(77,207,220));
    internal void UsePanelBar(){
        try{
            if(taskbar==null){
                var type=Type.GetTypeFromCLSID(new Guid("56FDF344-FD6D-11d0-958A-006097C9A090"));
                taskbar=(IWindowsTaskbar)Activator.CreateInstance(type);
                taskbar.HrInit();
            }
            taskbar.DeleteTab(Window);
        }catch(COMException){/* Explorer pode estar reiniciando; a janela continua acessível. */}
    }
    internal IntPtr Preview;
    internal void Fit() {
        var board=FindForm();
        Size size;
        if(Preview==IntPtr.Zero || board==null || Native.DwmQueryThumbnailSourceSize(Preview,out size)!=0 || size.Width<=0 || size.Height<=0)return;
        var area=board.RectangleToClient(Screen.RectangleToScreen(Screen.ClientRectangle));
        double scale=Math.Min((double)area.Width/size.Width,(double)area.Height/size.Height);
        int w=(int)(size.Width*scale),h=(int)(size.Height*scale);
        int x=area.Left+(area.Width-w)/2,y=area.Top+(area.Height-h)/2;
        var props=new Native.Thumbnail{flags=9,visible=1,destination=new Native.Rect{left=x,top=y,right=x+w,bottom=y+h}};
        Native.DwmUpdateThumbnailProperties(Preview,ref props);
    }
    internal bool Attach(IntPtr handle) {
        if(Native.DwmRegisterThumbnail(FindForm().Handle,handle,out Preview)!=0)return false;
        Window=handle;Fit();UsePanelBar();return true;
    }
    bool broughtForward;
    internal void ActivateBrowser(){
        if(Window==IntPtr.Zero)return;
        if(Native.IsIconic(Window))Native.ShowWindow(Window,9);
        Native.SetForegroundWindow(Window);
        broughtForward=true;UsePanelBar();
    }
    internal void MaximizeBrowser(){
        if(Window==IntPtr.Zero)return;
        Native.ShowWindow(Window,3);Native.SetForegroundWindow(Window);broughtForward=true;UsePanelBar();
    }
    internal void MinimizeBrowser(){
        if(Window==IntPtr.Zero)return;
        if(!Native.IsIconic(Window))Native.ShowWindow(Window,6);
        broughtForward=false;UsePanelBar();
    }
    internal void ToggleBrowser(){
        if(Window==IntPtr.Zero)return;
        if(broughtForward && !Native.IsIconic(Window))MinimizeBrowser();
        else ActivateBrowser();
    }
    internal void Stop() {
        if(taskbar!=null){
            try{if(Window!=IntPtr.Zero && Native.IsWindow(Window))taskbar.AddTab(Window);}
            catch(COMException){}finally{Marshal.ReleaseComObject(taskbar);taskbar=null;}
        }
        if(Preview!=IntPtr.Zero){Native.DwmUnregisterThumbnail(Preview);Preview=IntPtr.Zero;}
        var handle=Window;
        if(handle==IntPtr.Zero && Chrome!=null && !Chrome.HasExited)handle=Chrome.MainWindowHandle;
        if(Profile!=0 && handle!=IntPtr.Zero) {
            Native.PostMessage(handle,0x10,IntPtr.Zero,IntPtr.Zero);
        }
        if(Chrome!=null)Chrome.Dispose();
        Window=IntPtr.Zero;
    }
}
internal sealed class Board : Form {
    readonly List<BrowserTile> tiles=new List<BrowserTile>();
    readonly Panel viewport=new ConsoleSurface();
    readonly FlowLayoutPanel dock=new FlowLayoutPanel{Dock=DockStyle.Fill,WrapContents=false,AutoScroll=true,Padding=new Padding(4,1,4,1)};
    readonly Label count=new Label();
    readonly System.Windows.Forms.Timer timer=new System.Windows.Forms.Timer();
    readonly string root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Rodrinox","AmbienteVirtual");
    readonly string chrome;
    readonly Button include=new ConsoleButton(Color.FromArgb(77,207,220));
    readonly Button add=new ConsoleButton(Color.FromArgb(30,170,245),true);
    readonly ContextMenuStrip profileMenu=new ContextMenuStrip();

    System.Net.CookieContainer cloudCookies=new System.Net.CookieContainer();
    readonly System.Web.Script.Serialization.JavaScriptSerializer cloudJson=new System.Web.Script.Serialization.JavaScriptSerializer();
    int cloudRevision=-1;
    const string CloudBase="https://rodrinoxpro.com.br/colaborador/api/";
    string cloudStage="";
    string CloudRequest(string path,string method,object data){
        cloudStage=path=="login"?"Entrar no portal":path.StartsWith("sessao-app/")?"Reconectar dispositivo":"Consultar Rodrinox Cloud";
        var req=(System.Net.HttpWebRequest)System.Net.WebRequest.Create(CloudBase+path);
        req.UserAgent="RodrinoxDevice/1";req.Method=method;req.CookieContainer=cloudCookies;req.AllowAutoRedirect=false;
        req.Timeout=15000;req.ReadWriteTimeout=15000;req.Headers["X-Portal"]="1";
        if(data!=null){var bytes=System.Text.Encoding.UTF8.GetBytes(cloudJson.Serialize(data));req.ContentType="application/json";req.ContentLength=bytes.Length;using(var stream=req.GetRequestStream())stream.Write(bytes,0,bytes.Length);}
        using(var response=req.GetResponse())using(var reader=new StreamReader(response.GetResponseStream()))return reader.ReadToEnd();
    }
    // CNG keeps the private device key under the current Windows account.
    const string DeviceKeyName="Rodrinox.AmbienteVirtual.v1";
    string DeviceMarker {get{return Path.Combine(root,"dispositivo-vinculado");}}
    CngKey DeviceKey(){
        if(CngKey.Exists(DeviceKeyName))return CngKey.Open(DeviceKeyName);
        return CngKey.Create(CngAlgorithm.ECDsaP256,DeviceKeyName,new CngKeyCreationParameters{ExportPolicy=CngExportPolicies.None});
    }
    byte[] PublicDeviceKey(CngKey key){
        byte[] point=key.Export(CngKeyBlobFormat.EccPublicBlob);
        byte[] prefix=Convert.FromBase64String("MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE");
        return prefix.Concat(point.Skip(8)).ToArray();
    }
    static byte[] DerInteger(byte[] data){
        int i=0;while(i<data.Length-1&&data[i]==0)i++;
        var number=data.Skip(i).ToList();if(number[0]>=128)number.Insert(0,0);
        return new byte[]{2,(byte)number.Count}.Concat(number).ToArray();
    }
    class DeviceChallenge{public string desafio{get;set;}}
    bool ResumeDevice(){
        if(!File.Exists(DeviceMarker)||!CngKey.Exists(DeviceKeyName))return false;
        using(var key=DeviceKey())using(var hash=SHA256.Create())using(var signer=new ECDsaCng(key)){
            string id=BitConverter.ToString(hash.ComputeHash(PublicDeviceKey(key))).Replace("-","").ToLowerInvariant();
            try{
                var challenge=cloudJson.Deserialize<DeviceChallenge>(CloudRequest("sessao-app/desafio","POST",new{id=id})).desafio;
                byte[] signed=signer.SignHash(hash.ComputeHash(System.Text.Encoding.UTF8.GetBytes("rodrinoxpro:sessao-app:v1:"+id+":"+challenge)));
                byte[] pair=DerInteger(signed.Take(32).ToArray()).Concat(DerInteger(signed.Skip(32).ToArray())).ToArray();
                string signature=Convert.ToBase64String(new byte[]{48,(byte)pair.Length}.Concat(pair).ToArray());
                CloudRequest("sessao-app/renovar","POST",new{id=id,desafio=challenge,assinatura=signature});
                return true;
            }catch(System.Net.WebException error){
                using(var response=error.Response as System.Net.HttpWebResponse){
                    if(response==null||response.StatusCode!=System.Net.HttpStatusCode.Unauthorized)throw;
                }
                File.Delete(DeviceMarker);return false;
            }
        }
    }
    class CloudDevice{
        public string id{get;set;}
        public string expira_em{get;set;}
        public override string ToString(){return id.Substring(0,12)+"   ·   validade "+expira_em;}
    }
    void ShowDevices(){
        try{
            string body=CloudRequest("ambiente-cloud/dispositivos","GET",null).Trim();
            if(!body.StartsWith("["))throw new InvalidDataException("O portal não forneceu a lista de dispositivos.");
            var devices=cloudJson.Deserialize<CloudDevice[]>(body);
            if(devices==null||devices.Any(x=>x==null||x.id==null||!System.Text.RegularExpressions.Regex.IsMatch(x.id,@"\A[a-f0-9]{64}\z")))
                throw new InvalidDataException("O portal enviou uma lista de dispositivos inválida.");
            using(var form=new Form{Text="Dispositivos da minha conta",ClientSize=new Size(450,280),StartPosition=FormStartPosition.CenterParent}){
                var list=new ListBox{Dock=DockStyle.Fill};list.Items.AddRange(devices);
                var remove=new Button{Dock=DockStyle.Bottom,Height=40,Text="Revogar dispositivo selecionado"};
                var empty=new Label{Dock=DockStyle.Fill,Text="Nenhum dispositivo vinculado à conta.",TextAlign=ContentAlignment.MiddleCenter};
                remove.Enabled=false;
                list.SelectedIndexChanged+=(sender,args)=>{remove.Enabled=list.SelectedItem is CloudDevice;};
                remove.Click+=(sender,args)=>{
                    var item=list.SelectedItem as CloudDevice;
                    if(item==null||MessageBox.Show("Encerrar a sessão do dispositivo "+item.id.Substring(0,12)+"?","Revogar",MessageBoxButtons.YesNo)!=DialogResult.Yes)return;
                    try{CloudRequest("ambiente-cloud/dispositivos/"+item.id,"DELETE",null);list.Items.Remove(item);empty.Visible=list.Items.Count==0;}
                    catch(Exception error){MessageBox.Show(error.Message);}
                };
                form.Controls.Add(list);form.Controls.Add(empty);empty.BringToFront();empty.Visible=devices.Length==0;form.Controls.Add(remove);form.ShowDialog(this);
            }
        }catch(Exception error){MessageBox.Show(error.Message);}
    }
    class CloudProfile {public int id{get;set;} public string grupo{get;set;} public string nome{get;set;} public string simbolo{get;set;} public int cor{get;set;} public string[] urls{get;set;}}
    class CloudData {public CloudProfile[] perfis{get;set;}}
    class CloudSnapshot {public int revisao{get;set;} public CloudData dados{get;set;}}
    readonly System.Windows.Forms.Timer cloudTimer=new System.Windows.Forms.Timer();
    bool cloudAuto=false,cloudBusy=false;
    string cloudLast="";
    CloudData LocalCloudData(){
        return new CloudData{perfis=tiles.Where(t=>t.Profile>0).Select(t=>new CloudProfile{id=t.Profile,grupo=GroupOf(t.Profile),nome=t.Title.Text,simbolo=t.Symbol??"",cor=t.BackColor.ToArgb(),urls=SavedUrls(t.Profile)}).ToArray()};
    }
    void StopCloudAuto(){cloudAuto=false;cloudTimer.Stop();}
    void StartCloudAuto(){
        cloudLast=cloudJson.Serialize(LocalCloudData());cloudAuto=true;
        cloudTimer.Interval=60000;cloudTimer.Tick-=CloudTick;cloudTimer.Tick+=CloudTick;cloudTimer.Start();
    }
    void CloudTick(object sender,EventArgs args){
        if(!cloudAuto||cloudBusy||cloudRevision<0)return;
        var data=LocalCloudData();if(data.perfis.Length==0)return;
        var serialized=cloudJson.Serialize(data);if(serialized==cloudLast)return;
        int revision=cloudRevision;cloudBusy=true;
        System.Threading.ThreadPool.QueueUserWorkItem(_=>{
            int next=-1;string error=null;bool retry=false;
            try{var payload=new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(new{revisao=revision,dados=data});
                var req=(System.Net.HttpWebRequest)System.Net.WebRequest.Create(CloudBase+"ambiente-cloud");
                req.Method="PUT";req.CookieContainer=cloudCookies;req.AllowAutoRedirect=false;req.Timeout=15000;req.ReadWriteTimeout=15000;req.Headers["X-Portal"]="1";req.ContentType="application/json";
                var bytes=System.Text.Encoding.UTF8.GetBytes(payload);req.ContentLength=bytes.Length;using(var stream=req.GetRequestStream())stream.Write(bytes,0,bytes.Length);
                using(var response=req.GetResponse())using(var reader=new StreamReader(response.GetResponseStream()))next=new System.Web.Script.Serialization.JavaScriptSerializer().Deserialize<CloudSnapshot>(reader.ReadToEnd()).revisao;
            }catch(System.Net.WebException ex){
                var response=ex.Response as System.Net.HttpWebResponse;
                retry=response==null||(int)response.StatusCode>=500||(int)response.StatusCode==429;
                if(response!=null)response.Dispose();
                error=ex.Message;
            }catch(Exception ex){error=ex.Message;}
            try{BeginInvoke((Action)(()=>{
                cloudBusy=false;if(next>revision){cloudRevision=next;cloudLast=serialized;}
                else if(!retry){StopCloudAuto();MessageBox.Show("Backup automático pausado. Seus dados locais foram preservados. Abra Rodrinox Cloud para conferir a versão remota. "+error);}
            }));}catch(InvalidOperationException){}
        });
    }
    void CloudPanel(){
        if(cloudBusy){MessageBox.Show("Aguarde o backup em andamento.");return;}
        cloudTimer.Stop();
        try{
            System.Net.ServicePointManager.SecurityProtocol=(System.Net.SecurityProtocolType)3072;
            if(cloudRevision<0&&!ResumeDevice()){
                using(var d=new Form{Text="Rodrinox Cloud - Entrar",ClientSize=new Size(380,170),StartPosition=FormStartPosition.CenterParent}){
                    var user=new TextBox{Left=12,Top=30,Width=350,MaxLength=190};
                    var pass=new TextBox{Left=12,Top=82,Width=350,UseSystemPasswordChar=true,MaxLength=1024};
                    var ok=new Button{Text="Entrar",Left=260,Top=125,Width=100,DialogResult=DialogResult.OK};
                    d.Controls.AddRange(new Control[]{new Label{Text="E-mail ou usuário",Left=12,Top=8,AutoSize=true},user,new Label{Text="Senha",Left=12,Top=60,AutoSize=true},pass,ok});d.AcceptButton=ok;
                    ok.Enabled=false;
                    EventHandler validate=(sender,args)=>{ok.Enabled=!String.IsNullOrWhiteSpace(user.Text)&&pass.Text.Length>0;};
                    user.TextChanged+=validate;pass.TextChanged+=validate;
                    if(d.ShowDialog(this)!=DialogResult.OK)return;
                    try{using(var key=DeviceKey()){CloudRequest("login","POST",new{identificador=user.Text.Trim(),email=user.Text.Trim(),senha=pass.Text,chaveDispositivo=Convert.ToBase64String(PublicDeviceKey(key))});File.WriteAllText(DeviceMarker,"1");}}finally{pass.Clear();}
                }
            }
            var snapshot=cloudJson.Deserialize<CloudSnapshot>(CloudRequest("ambiente-cloud","GET",null));
            if(snapshot.revisao!=cloudRevision)StopCloudAuto();
            cloudRevision=snapshot.revisao;
            // Uma instalação sem perfis deve oferecer recuperação antes de qualquer envio.
            if(snapshot.dados!=null&&!tiles.Any(t=>t.Profile>0)){
                if(MessageBox.Show("Encontramos seu ambiente salvo na nuvem. Recuperar agora?","Rodrinox Cloud",MessageBoxButtons.YesNo)==DialogResult.Yes){
                    File.WriteAllText(Path.Combine(root,"cloud-pendente.json"),cloudJson.Serialize(snapshot.dados));
                    ApplyCloudPending();
                    if(File.Exists(Path.Combine(root,"cloud-pendente.json")))return;
                    foreach(var p in snapshot.dados.perfis)if(!tiles.Any(t=>t.Profile==p.id))Open(p.id);
                    Arrange();Save();StartCloudAuto();return;
                }
            }
            if(snapshot.dados!=null&&!tiles.Any(t=>t.Profile>0))return;
            using(var d=new Form{Text="Rodrinox Cloud",ClientSize=new Size(440,275),StartPosition=FormStartPosition.CenterParent,BackColor=Color.FromArgb(14,30,46),ForeColor=Color.White}){
                var info=new Label{Text="Sessão na nuvem: "+cloudRevision+"\nBackup de perfis e páginas cadastradas.",Left=12,Top=12,Width=415,Height=48};
                var upload=new Button{Text="Salvar configuração local",Left=12,Top=70,Width=410,Height=32,Enabled=tiles.Any(t=>t.Profile>0)};
                var download=new Button{Text="Recuperar configuração na próxima abertura",Left=12,Top=108,Width=410,Height=32,Enabled=snapshot.dados!=null};
                var auto=new Button{Text=cloudAuto?"Pausar backup automático":"Ativar backup automático (1 minuto)",Left=12,Top=146,Width=410,Height=32};
                auto.Click+=(a,b)=>{if(cloudAuto){StopCloudAuto();d.Close();return;}if(MessageBox.Show("Ativar backup das próximas alterações locais? Confira primeiro se a configuração remota é a desejada.","Rodrinox Cloud",MessageBoxButtons.YesNo)!=DialogResult.Yes)return;StartCloudAuto();d.Close();};
                var logout=new Button{Text="Sair da conta",Left=12,Top=184,Width=410,Height=32};
                upload.Click+=(a,b)=>{
                    try{
                        if(MessageBox.Show("Criar nova versão com a configuração local? As páginas cadastradas manualmente serão incluídas.","Rodrinox Cloud",MessageBoxButtons.YesNo)!=DialogResult.Yes)return;
                        var old=snapshot.dados==null?new CloudProfile[0]:snapshot.dados.perfis;
                        var profiles=tiles.Where(t=>t.Profile>0).Select(t=>new CloudProfile{id=t.Profile,grupo=GroupOf(t.Profile),nome=t.Title.Text,simbolo=t.Symbol,cor=t.BackColor.ToArgb(),urls=File.Exists(UrlFile(t.Profile))?SavedUrls(t.Profile):(old.Where(p=>p.id==t.Profile).Select(p=>p.urls).FirstOrDefault()??new string[0])}).ToArray();
                        var saved=cloudJson.Deserialize<CloudSnapshot>(CloudRequest("ambiente-cloud","PUT",new{revisao=cloudRevision,dados=new CloudData{perfis=profiles}}));
                        cloudRevision=saved.revisao;cloudLast=cloudJson.Serialize(LocalCloudData());MessageBox.Show("Configuração salva.");d.Close();
                    }catch(Exception ex){MessageBox.Show("Não foi possível salvar: "+ex.Message);}
                };
                download.Click+=(a,b)=>{
                    if(MessageBox.Show("Recuperar a organização da nuvem na próxima abertura? Os perfis locais do Chrome serão preservados.","Rodrinox Cloud",MessageBoxButtons.YesNo)!=DialogResult.Yes)return;
                    StopCloudAuto();File.WriteAllText(Path.Combine(root,"cloud-pendente.json"),cloudJson.Serialize(snapshot.dados));MessageBox.Show("Feche e reabra o Ambiente Virtual.");d.Close();
                };
                logout.Click+=(a,b)=>{try{CloudRequest("logout","POST",new{});File.Delete(DeviceMarker);}finally{cloudRevision=-1;cloudCookies=new System.Net.CookieContainer();d.Close();}};
                var devices=new Button{Text="Dispositivos da minha conta",Left=12,Top=223,Width=410,Height=32};devices.Click+=(a,b)=>ShowDevices();
                d.Controls.AddRange(new Control[]{info,upload,download,auto,logout,devices});d.ShowDialog(this);
            }
        }catch(System.Net.WebException error){
            cloudRevision=-1;cloudCookies=new System.Net.CookieContainer();
            using(var response=error.Response as System.Net.HttpWebResponse){
                string message=error.Message;
                if(response!=null){
                    string detail=response.StatusDescription;
                    if(response.ContentType.StartsWith("application/json",StringComparison.OrdinalIgnoreCase)){
                        try{using(var reader=new StreamReader(response.GetResponseStream())){
                            var result=cloudJson.Deserialize<Dictionary<string,object>>(reader.ReadToEnd());
                            object value;if(result!=null&&result.TryGetValue("erro",out value)&&value is string)detail=(string)value;
                        }}catch(ArgumentException){}
                    }
                    message="HTTP "+(int)response.StatusCode+" · "+detail;
                }
                MessageBox.Show(message,cloudStage);
            }
        }catch(Exception ex){cloudRevision=-1;cloudCookies=new System.Net.CookieContainer();MessageBox.Show(ex.Message,"Rodrinox Cloud");}
        finally{if(cloudRevision<0)StopCloudAuto();else if(cloudAuto)cloudTimer.Start();}
    }

    // Importa a lista revisada da extensão pelo clipboard, sem abrir portas locais.
    void ImportCapturedUrls(BrowserTile t){
        if(t.Profile<=0)return;
        try{
            if(!Clipboard.ContainsText()){MessageBox.Show("Copie as páginas na extensão Rodrinox Cloud primeiro.");return;}
            var urls=Clipboard.GetText().Split(new[]{'\r','\n'},StringSplitOptions.RemoveEmptyEntries).Select(x=>x.Trim()).ToArray();
            if(urls.Length==0||urls.Length>50||urls.Any(x=>!ValidCloudUrl(x))){MessageBox.Show("A lista deve conter até 50 endereços HTTP ou HTTPS válidos.");return;}
            if(MessageBox.Show("Importar "+urls.Length+" páginas para "+t.Title.Text+"?","Rodrinox Cloud",MessageBoxButtons.YesNo)!=DialogResult.Yes)return;
            File.WriteAllText(UrlFile(t.Profile),cloudJson.Serialize(urls));MessageBox.Show("Páginas importadas. Salve a configuração na nuvem.");
        }catch(Exception ex){MessageBox.Show("Falha ao importar: "+ex.Message);}
    }
    string UrlFile(int id){return Path.Combine(root,"urls-"+id+".json");}
    string[] SavedUrls(int id){
        try{return File.Exists(UrlFile(id))?cloudJson.Deserialize<string[]>(File.ReadAllText(UrlFile(id))):new string[0];}
        catch{return new string[0];}
    }
    static bool ValidCloudUrl(string value){
        Uri u;return value!=null&&value.Length<=2048&&Uri.TryCreate(value,UriKind.Absolute,out u)&&(u.Scheme=="https"||u.Scheme=="http")&&String.IsNullOrEmpty(u.UserInfo);
    }
    void EditUrls(BrowserTile t){
        if(t.Profile==0)return;
        using(var d=new Form{Text="Páginas para recuperar - "+t.Title.Text,ClientSize=new Size(540,320),StartPosition=FormStartPosition.CenterParent}){
            var box=new TextBox{Multiline=true,ScrollBars=ScrollBars.Vertical,Left=12,Top=40,Width=516,Height=220,Text=String.Join(Environment.NewLine,SavedUrls(t.Profile))};
            var ok=new Button{Text="Salvar páginas",Left=390,Top=275,Width=138,DialogResult=DialogResult.OK};
            d.Controls.AddRange(new Control[]{new Label{Text="Informe um endereço HTTP ou HTTPS por linha (até 50).",Left=12,Top=12,AutoSize=true},box,ok});d.AcceptButton=ok;
            if(d.ShowDialog(this)!=DialogResult.OK)return;
            var urls=box.Lines.Select(x=>x.Trim()).Where(x=>x.Length>0).ToArray();
            if(urls.Length>50||urls.Any(x=>!ValidCloudUrl(x))){MessageBox.Show("Confira os endereços informados.");return;}
            try{File.WriteAllText(UrlFile(t.Profile),cloudJson.Serialize(urls));}catch(IOException ex){MessageBox.Show(ex.Message);}
        }
    }
    string RestoreArguments(int id,string folder){
        var pending=Path.Combine(root,"restaurar-urls-"+id+".json");
        if(!File.Exists(pending))return ChromeArguments(folder);
        var urls=SavedUrls(id).Where(ValidCloudUrl).ToArray();
        if(urls.Length==0)return ChromeArguments(folder);
        return "--user-data-dir=\""+folder+"\" --no-first-run --no-default-browser-check --disable-background-mode --new-window "+String.Join(" ",urls.Select(x=>"\""+new Uri(x).AbsoluteUri.Replace("\"","%22")+"\"").ToArray());
    }
    void ApplyCloudPending(){
        var file=Path.Combine(root,"cloud-pendente.json");if(!File.Exists(file))return;
        try{
            var data=cloudJson.Deserialize<CloudData>(File.ReadAllText(file));
            if(data==null||data.perfis==null||data.perfis.Length==0||data.perfis.Any(p=>p.id<1||p.id>30))return;
            if(File.Exists(LayoutFile))File.Copy(LayoutFile,LayoutFile+".cloud-backup",true);
            foreach(var p in data.perfis){if(p.grupo!=null)File.WriteAllText(GroupFile(p.id),p.grupo);File.WriteAllText(NameFile(p.id),p.nome);File.WriteAllLines(Path.Combine(root,"estilo-"+p.id+".txt"),new[]{p.cor.ToString(),p.simbolo});File.WriteAllText(UrlFile(p.id),cloudJson.Serialize(p.urls??new string[0]));if(p.urls!=null&&p.urls.Length>0)File.WriteAllText(Path.Combine(root,"restaurar-urls-"+p.id+".json"),"1");}
            File.WriteAllLines(LayoutFile,data.perfis.Select(p=>p.id.ToString()).ToArray());File.Delete(file);
        }catch(Exception ex){MessageBox.Show("Falha na recuperação: "+ex.Message);}
    }

    string GroupFile(int id){return Path.Combine(root,"grupo-"+id+".txt");}
    string GroupOf(int id){return File.Exists(GroupFile(id))?File.ReadAllText(GroupFile(id)):"Geral";}
    readonly List<string> activity=new List<string>();
    void Record(string item){
        activity.Insert(0,DateTime.Now.ToShortTimeString()+"   "+item);
        if(activity.Count>100)activity.RemoveAt(100);
    }
    void WorkspacePage(string page){
        using(var window=new Form{Text=page+" | NITYMAX",ClientSize=new Size(540,370),StartPosition=FormStartPosition.CenterParent,BackColor=Color.FromArgb(13,26,43),ForeColor=Color.White}){
            var list=new ListBox{Dock=DockStyle.Fill,BackColor=window.BackColor,ForeColor=Color.White,BorderStyle=BorderStyle.None,Font=new Font("Segoe UI",11)};
            var action=new Button{Dock=DockStyle.Bottom,Height=42,BackColor=Color.FromArgb(23,75,116),FlatStyle=FlatStyle.Flat};
            window.Controls.Add(list);window.Controls.Add(action);
            if(page=="Grupos"||page=="Perfis"){
                Action refresh=()=>{list.Items.Clear();for(int id=1;id<=30;id++)list.Items.Add(ProfileName(id)+"   ·   "+GroupOf(id));};
                refresh();action.Text=page=="Grupos"?"Definir grupo do perfil selecionado":"Abrir perfil selecionado";
                action.Click+=(s,e)=>{
                    int id=list.SelectedIndex+1;if(id<1)return;
                    if(page=="Perfis"){
                        var tile=tiles.Find(t=>t.Profile==id);
                        if(tile!=null)tile.ToggleBrowser();else if(chrome!=null&&tiles.Count<30){Open(id);Save();}
                        window.Close();return;
                    }
                    using(var edit=new Form{Text="Grupo de "+ProfileName(id),ClientSize=new Size(330,90),StartPosition=FormStartPosition.CenterParent}){
                        var input=new TextBox{Dock=DockStyle.Top,Text=GroupOf(id),MaxLength=48};
                        var ok=new Button{Text="Salvar grupo",Dock=DockStyle.Bottom,DialogResult=DialogResult.OK};
                        edit.Controls.Add(input);edit.Controls.Add(ok);edit.AcceptButton=ok;
                        if(edit.ShowDialog(window)==DialogResult.OK&&input.Text.Trim().Length>0){File.WriteAllText(GroupFile(id),input.Text.Trim());refresh();list.SelectedIndex=id-1;}
                    }
                };
            }else if(page=="Monitoramento"){
                action.Text="Atualizar";
                Action refresh=()=>{list.Items.Clear();list.Items.Add("Janelas abertas: "+tiles.Count+" / 30");list.Items.Add("Miniaturas conectadas: "+tiles.Count(t=>t.Preview!=IntPtr.Zero));using(var process=Process.GetCurrentProcess())list.Items.Add("Memória do painel: "+process.WorkingSet64/1048576+" MB");list.Items.Add("Backup automático: "+(cloudAuto?"ativo":"pausado"));};
                refresh();action.Click+=(s,e)=>refresh();
            }else if(page=="Alertas"){
                list.Items.AddRange(activity.ToArray());if(list.Items.Count==0)list.Items.Add("Nenhuma atividade nesta sessão.");
                action.Text="Fechar";action.Click+=(s,e)=>window.Close();
            }else if(page=="Configurações"){
                list.Items.Add("Colunas automáticas");for(int n=2;n<=5;n++)list.Items.Add(n+" colunas");
                list.SelectedIndex=preferredColumns==0?0:preferredColumns-1;action.Text="Aplicar ao mosaico";
                action.Click+=(s,e)=>{preferredColumns=list.SelectedIndex==0?0:list.SelectedIndex+1;File.WriteAllText(Path.Combine(root,"colunas.txt"),preferredColumns.ToString());Arrange();window.Close();};
            }else{
                var opened=tiles.ToArray();foreach(var tile in opened)list.Items.Add(tile.Title.Text);
                action.Text="Alternar janela selecionada";
                action.Click+=(s,e)=>{if(list.SelectedIndex>=0){opened[list.SelectedIndex].ToggleBrowser();window.Close();}};
            }
            window.ShowDialog(this);
        }
    }
    int preferredColumns;
    string LayoutFile {get{return Path.Combine(root,"ordem.txt");}}
    internal Board() {
        Text="Ambiente Virtual | Rodrinoxpro - Game Pro";Width=1200;Height=800;MinimumSize=new Size(740,400);
        BackColor=Color.FromArgb(10,20,32);Font=new Font("Segoe UI",10);
        chrome=new[]{Environment.SpecialFolder.ProgramFiles,Environment.SpecialFolder.ProgramFilesX86,Environment.SpecialFolder.LocalApplicationData}
            .Select(x=>Path.Combine(Environment.GetFolderPath(x),"Google","Chrome","Application","chrome.exe")).FirstOrDefault(File.Exists);
        Directory.CreateDirectory(root);ApplyCloudPending();
        string columns=Path.Combine(root,"colunas.txt");if(File.Exists(columns))int.TryParse(File.ReadAllText(columns),out preferredColumns);if(preferredColumns<2||preferredColumns>5)preferredColumns=0;
        viewport.Dock=DockStyle.Fill;viewport.AutoScroll=false;Controls.Add(viewport);
        var dockHost=new Panel{Dock=DockStyle.Bottom,Height=58,BackColor=Color.FromArgb(14,30,46)};
        var dockLabel=new Label{Text="Janelas",Dock=DockStyle.Left,Width=72,TextAlign=ContentAlignment.MiddleCenter,ForeColor=Color.White};
        dockHost.Controls.Add(dock);dockHost.Controls.Add(dockLabel);Controls.Add(dockHost);
        var bar=new FlowLayoutPanel{Dock=DockStyle.Top,Height=60,WrapContents=false,Padding=new Padding(8),BackColor=Color.FromArgb(14,30,46)};
        foreach(int profile in Enumerable.Range(1,30)){
            int id=profile;
            var item=profileMenu.Items.Add(ProfileName(id),null,(sender,args)=>{Open(id);Save();});
            item.Tag=id;
        }
        add.Text="+  Abrir navegador";add.Size=new Size(145,34);add.Click+=(s,e)=>Choose();
        count.ForeColor=Color.White;count.AutoSize=true;count.Margin=new Padding(14,7,0,0);
        var brand=new Label{Text="AMBIENTE VIRTUAL",AutoSize=true,ForeColor=Color.FromArgb(98,229,235),Margin=new Padding(6,10,14,0)};
        include.Text="Adicionar janela aberta";include.Size=new Size(178,34);include.Click+=(s,e)=>ChooseWindow();
        bar.Controls.Add(add);bar.Controls.Add(include);bar.Controls.Add(count);var cloud=new ConsoleButton(Color.FromArgb(80,160,255)){Text="Rodrinox Cloud",Size=new Size(145,34)};cloud.Click+=(a,b)=>CloudPanel();bar.Controls.Add(cloud);Controls.Add(bar);
        var header=new Panel{Dock=DockStyle.Top,Height=70,BackColor=Color.FromArgb(12,25,43)};
        var logo=new PictureBox{Left=22,Top=10,Size=new Size(150,50),SizeMode=PictureBoxSizeMode.Zoom};
        string mark=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"marca.png");
        if(File.Exists(mark))logo.Image=Image.FromFile(mark);
        header.Controls.Add(logo);
        header.Controls.Add(new Label{Text="│   Ambiente Virtual",ForeColor=Color.White,Font=new Font("Segoe UI",17),AutoSize=true,Location=new Point(190,18)});
        var nav=new FlowLayoutPanel{Dock=DockStyle.Left,Width=162,Padding=new Padding(8,46,8,0),FlowDirection=FlowDirection.TopDown,WrapContents=false,BackColor=Color.FromArgb(13,26,43)};
        foreach(string label in new[]{"Painel","Navegadores","Perfis","Grupos","Monitoramento","Alertas","Configurações","Rodrinox Cloud"}){
            var button=new Button{Text=label,Size=new Size(143,42),FlatStyle=FlatStyle.Flat,TextAlign=ContentAlignment.MiddleLeft,BackColor=Color.FromArgb(20,43,69),ForeColor=Color.White};
            button.FlatAppearance.BorderSize=0;
            button.Click+=(sender,args)=>{
                string page=((Button)sender).Text;
                if(page=="Rodrinox Cloud")CloudPanel();
                else if(page!="Painel")WorkspacePage(page);
                else {Arrange();viewport.Focus();}
            };
            nav.Controls.Add(button);
        }
        Controls.Add(nav);Controls.Add(header);
        viewport.Resize+=(s,e)=>Arrange();
        timer.Interval=400;timer.Tick+=(s,e)=>Poll();
        Shown+=(s,e)=>{

            if(chrome!=null && File.Exists(LayoutFile))foreach(string line in File.ReadAllLines(LayoutFile)){
                int id;if(int.TryParse(line,out id)&&id>=1&&id<=30&&!tiles.Any(t=>t.Profile==id))Open(id);
            }
            Arrange();timer.Start();
            if(!tiles.Any(t=>t.Profile>0))BeginInvoke((Action)(()=>CloudPanel()));
        };
        FormClosing+=(s,e)=>{StopCloudAuto();timer.Stop();Save();foreach(var t in tiles)t.Stop();};
    }
    protected override void Dispose(bool disposing){
        if(disposing)profileMenu.Dispose();
        base.Dispose(disposing);
    }
    string NameFile(int id){return Path.Combine(root,"nome-"+id+".txt");}
    string ProfileName(int id){
        string path=NameFile(id);
        return File.Exists(path)?File.ReadAllText(path):"Perfil "+id;
    }
    void Rename(BrowserTile tile){
        using(var dialog=new Form{Text="Editar nome do perfil",ClientSize=new Size(350,104),FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false,StartPosition=FormStartPosition.CenterParent}){
            var name=new TextBox{Text=tile.Title.Text,Left=12,Top=12,Width=324,MaxLength=40};
            var save=new Button{Text="Salvar",Left=250,Top=58,DialogResult=DialogResult.OK};
            var cancel=new Button{Text="Cancelar",Left=164,Top=58,DialogResult=DialogResult.Cancel};
            dialog.Controls.AddRange(new Control[]{name,save,cancel});dialog.AcceptButton=save;dialog.CancelButton=cancel;
            name.SelectAll();dialog.ActiveControl=name;
            if(dialog.ShowDialog(this)!=DialogResult.OK)return;
            string value=name.Text.Trim();
            if(value.Length==0)value="Perfil "+tile.Profile;
            if(tile.Profile==0){tile.Title.Text=value;tile.DockButton.Text=value;tile.DockButton.AccessibleName=value;return;}
            string file=NameFile(tile.Profile),tmp=file+".tmp";
            try{
                File.WriteAllText(tmp,value);
                if(File.Exists(file))File.Replace(tmp,file,null);else File.Move(tmp,file);
            }catch(IOException){MessageBox.Show("Não foi possível salvar o nome deste perfil.");return;}
            tile.Title.Text=value;tile.DockButton.Text=(tile.Symbol+" "+value).Trim();tile.DockButton.AccessibleName=value;
            profileMenu.Items[tile.Profile-1].Text=value;
        }
    }
    void StyleTile(BrowserTile t){
        using(var d=new Form{Text="Personalizar janela",ClientSize=new Size(360,155),StartPosition=FormStartPosition.CenterParent,BackColor=Color.FromArgb(14,25,48),ForeColor=Color.White}){
            var symbol=new TextBox{Left=12,Top=35,Width=330,Text=t.Symbol,MaxLength=12};
            var label=new Label{Text="Símbolo (emoji ou texto)",Left=12,Top=12,AutoSize=true};
            Color selected=t.BackColor;
            var color=new Button{Text="Escolher cor",Left=12,Top=70,Width=150};
            color.Click+=(a,b)=>{using(var picker=new ColorDialog{Color=selected,FullOpen=true})if(picker.ShowDialog(d)==DialogResult.OK){selected=picker.Color;color.BackColor=selected;}};
            var ok=new Button{Text="Salvar",Left=240,Top=110,Width=100,DialogResult=DialogResult.OK};
            d.Controls.AddRange(new Control[]{label,symbol,color,ok});d.AcceptButton=ok;
            if(d.ShowDialog(this)!=DialogResult.OK)return;
            t.Symbol=symbol.Text.Trim();t.BackColor=selected;t.Title.BackColor=selected;t.Title.ForeColor=selected.GetBrightness()>0.55?Color.Black:Color.White;
            t.DockButton.Text=(t.Symbol+" "+t.Title.Text).Trim();
            if(t.Profile>0)File.WriteAllLines(Path.Combine(root,"estilo-"+t.Profile+".txt"),new[]{selected.ToArgb().ToString(),t.Symbol});
        }
    }
    internal static string ChromeArguments(string folder){
        bool existing=File.Exists(Path.Combine(folder,"Default","Preferences")) ||
            Directory.Exists(Path.Combine(folder,"Default","Sessions"));
        return "--user-data-dir=\""+folder+"\" --no-first-run --no-default-browser-check --disable-background-mode "+
            (existing?"--restore-last-session":"--new-window https://rodrinoxpro.com.br/colaborador/");
    }
    void Choose(){
        foreach(ToolStripItem item in profileMenu.Items)
            item.Available=!tiles.Any(t=>t.Profile==(int)item.Tag);
        profileMenu.Show(add,new Point(0,add.Height));
    }
    void Open(int id){
        var t=CreateTile(id,ProfileName(id));
        string folder=Path.Combine(root,"Perfis",id.ToString());
        try{
            t.Started=DateTime.UtcNow;
            t.Chrome=Process.Start(new ProcessStartInfo(chrome,RestoreArguments(id,folder)){UseShellExecute=false});
        }catch(Exception e){Remove(t);MessageBox.Show(e.Message,"Falha ao abrir o Chrome");}
    }
    internal bool IncludeWindow(IntPtr window,string title){
        if(tiles.Count>=30 || !Native.IsWindow(window) || tiles.Any(existing=>existing.Window==window))return false;
        var t=CreateTile(0,title);
        if(t.Attach(window))return true;
        Remove(t);return false;
    }
    void ChooseWindow(){
        using(var dialog=new Form{Text="Adicionar janela aberta",ClientSize=new Size(560,300),StartPosition=FormStartPosition.CenterParent}){
            var list=new ListBox{Dock=DockStyle.Fill,HorizontalScrollbar=true};
            var handles=new List<IntPtr>();
            uint own=(uint)Process.GetCurrentProcess().Id;
            Native.EnumWindows(delegate(IntPtr h,IntPtr arg){
                uint pid;Native.GetWindowThreadProcessId(h,out pid);
                if(pid==own || !Native.IsWindowVisible(h) || tiles.Any(t=>t.Window==h || (t.Chrome!=null && !t.Chrome.HasExited && t.Chrome.Id==pid)))return true;
                var title=new System.Text.StringBuilder(512);
                if(Native.GetWindowText(h,title,title.Capacity)>0){handles.Add(h);list.Items.Add(title.ToString());}
                return true;
            },IntPtr.Zero);
            var ok=new Button{Dock=DockStyle.Bottom,Height=36,Text="Adicionar ao mosaico",DialogResult=DialogResult.OK,Enabled=false};
            list.SelectedIndexChanged+=(s,e)=>ok.Enabled=list.SelectedIndex>=0;
            list.DoubleClick+=(s,e)=>{if(ok.Enabled)dialog.DialogResult=DialogResult.OK;};
            dialog.Controls.Add(list);dialog.Controls.Add(ok);dialog.AcceptButton=ok;
            if(dialog.ShowDialog(this)==DialogResult.OK && list.SelectedIndex>=0 &&
                !IncludeWindow(handles[list.SelectedIndex],(string)list.SelectedItem))
                MessageBox.Show("Essa janela deixou de estar disponível. Abra a lista novamente.");
        }
    }
    BrowserTile CreateTile(int id,string title){
        var t=new BrowserTile(id);
        t.Title.Text=title;t.Title.AutoEllipsis=true;
        var head=new Panel{Dock=DockStyle.Top,Height=36,Padding=new Padding(0,2,3,2),BackColor=Color.FromArgb(15,35,52)};
        var zoom=new ConsoleButton(Color.FromArgb(77,207,220)){Text="↗",Dock=DockStyle.Right,Width=36,AccessibleName="Maximizar janela"};
        var minimize=new ConsoleButton(Color.FromArgb(77,207,220)){Text="−",Dock=DockStyle.Right,Width=32,AccessibleName="Minimizar janela do Chrome"};
        minimize.Click+=(s,e)=>t.MinimizeBrowser();
        var close=new ConsoleButton(Color.FromArgb(207,116,99)){Text="×",Dock=DockStyle.Right,Width=32,AccessibleName="Fechar navegador"};
        var rename=new ConsoleButton(Color.FromArgb(95,150,169)){Text="Nome",Dock=DockStyle.Right,Width=54,AccessibleName="Editar nome do perfil"};
        if(id==0){close.AccessibleName="Retirar janela do mosaico";}
        rename.Click+=(sender,args)=>Rename(t);
        var style=new ConsoleButton(Color.FromArgb(168,85,247)){Text="⋯",Dock=DockStyle.Right,Width=34,AccessibleName="Cores e símbolos"};
        var menu=new ContextMenuStrip();
        menu.Items.Add("Cores e símbolos",null,(sender,args)=>StyleTile(t));
        if(t.Profile>0){
            menu.Items.Add("Páginas para recuperar",null,(sender,args)=>EditUrls(t));
            menu.Items.Add("Importar páginas copiadas",null,(sender,args)=>ImportCapturedUrls(t));
        }
        style.ContextMenuStrip=menu;
        style.Click+=(sender,args)=>menu.Show(style,new Point(0,style.Height));
        style.Disposed+=(sender,args)=>menu.Dispose();
        head.Controls.Add(style);
        head.Controls.Add(t.Title);head.Controls.Add(rename);head.Controls.Add(minimize);head.Controls.Add(zoom);head.Controls.Add(close);t.Controls.Add(head);
        zoom.Click+=(s,e)=>t.MaximizeBrowser();
        t.Screen.Click+=(s,e)=>t.ToggleBrowser();
        close.Click+=(s,e)=>Remove(t);
        Point start=Point.Empty;
        t.Title.MouseDown+=(s,e)=>start=e.Location;
        t.Title.MouseMove+=(s,e)=>{if(e.Button==MouseButtons.Left &&
            (Math.Abs(e.X-start.X)>5||Math.Abs(e.Y-start.Y)>5))t.Title.DoDragDrop(t,DragDropEffects.Move);};
        head.AllowDrop=true;t.Title.AllowDrop=true;
        DragEventHandler hover=(s,e)=>{if(e.Data.GetDataPresent(typeof(BrowserTile)))e.Effect=DragDropEffects.Move;};
        DragEventHandler drop=(s,e)=>{var from=e.Data.GetData(typeof(BrowserTile)) as BrowserTile;
            if(from==null||from==t)return;int target=tiles.IndexOf(t);tiles.Remove(from);tiles.Insert(target,from);dock.Controls.SetChildIndex(from.DockButton,target);Arrange();Save();};
        foreach(Control c in new Control[]{head,t.Title}){c.DragOver+=hover;c.DragEnter+=hover;c.DragDrop+=drop;}
        t.Screen.Resize+=(s,e)=>t.Fit();
        t.DockButton.Text=title;t.DockButton.AccessibleName=title;
        if(id>0){try{var f=Path.Combine(root,"estilo-"+id+".txt");if(File.Exists(f)){var a=File.ReadAllLines(f);int rgb;if(a.Length>1&&int.TryParse(a[0],out rgb)){t.BackColor=Color.FromArgb(rgb);t.Title.BackColor=t.BackColor;t.Title.ForeColor=t.BackColor.GetBrightness()>0.55?Color.Black:Color.White;t.Symbol=a[1];t.DockButton.Text=(t.Symbol+" "+title).Trim();}}}catch(IOException){}}t.DockButton.Size=new Size(138,30);
        t.DockButton.Click+=(s,e)=>t.ToggleBrowser();
        dock.Controls.Add(t.DockButton);
        Record("Janela adicionada: "+title);viewport.Controls.Add(t);tiles.Add(t);Arrange();
        return t;
    }
    void Remove(BrowserTile t){Record("Janela removida: "+t.Title.Text);t.DockButton.Dispose();tiles.Remove(t);t.Stop();t.Dispose();Arrange();Save();}
    void Poll(){
        foreach(var t in tiles.ToArray()){
            if(t.Profile==0){if(!Native.IsWindow(t.Window))Remove(t);else t.Fit();continue;}
            if(t.Chrome==null)continue;
            t.Chrome.Refresh();
            if(t.Window!=IntPtr.Zero){if(!Native.IsWindow(t.Window))Remove(t);else t.Fit();continue;}
            var h=t.Chrome.HasExited?IntPtr.Zero:t.Chrome.MainWindowHandle;
            if(h!=IntPtr.Zero && t.Attach(h)){var pending=Path.Combine(root,"restaurar-urls-"+t.Profile+".json");try{if(File.Exists(pending))File.Delete(pending);}catch(IOException){}Activate();continue;}
            if(t.Chrome.HasExited || (DateTime.UtcNow-t.Started).TotalSeconds>45){
                Remove(t);MessageBox.Show("Não foi possível encaixar o Chrome do perfil "+t.Profile+". Feche a janela separada desse perfil e tente novamente.");}
        }
    }
    void Arrange(){
        count.Text=tiles.Count+" de 30 navegadores";add.Enabled=chrome!=null && tiles.Count<30;include.Enabled=tiles.Count<30;
        int n=tiles.Count;
        if(n==0)return;
        int width=Math.Max(1,viewport.ClientSize.Width),height=Math.Max(1,viewport.ClientSize.Height);
        int cols=1;double best=0;
        for(int c=1;c<=n;c++){
            int rows=(n+c-1)/c;
            double available=Math.Min((width/c-12)/1.7778,height/rows-44);
            if(available>best){best=available;cols=c;}
        }
        if(preferredColumns!=0)cols=Math.Min(n,preferredColumns);
        int lines=(n+cols-1)/cols;
        for(int i=0;i<n;i++){
            int row=i/cols,col=i%cols;
            int inRow=Math.Min(cols,n-row*cols);
            int x=(width-width*inRow/cols)/2+width*col/cols;
            tiles[i].SetBounds(x+5,height*row/lines+5,Math.Max(1,width/cols-10),Math.Max(1,height/lines-10));
            tiles[i].Fit();
        }
    }
    void Save(){
        if(chrome==null)return;
        string tmp=LayoutFile+".tmp";File.WriteAllLines(tmp,tiles.Where(t=>t.Profile!=0).Select(t=>t.Profile.ToString()).ToArray());
        if(File.Exists(LayoutFile))File.Replace(tmp,LayoutFile,null);else File.Move(tmp,LayoutFile);
    }
    [STAThread] static void Main(){
        bool first;using(var mutex=new Mutex(true,"Local\\RodrinoxAmbienteVirtual",out first)){
            if(!first){MessageBox.Show("O Ambiente virtual já está aberto. Selecione-o na barra de tarefas.");return;}
            Application.EnableVisualStyles();Application.Run(new Board());
        }
    }
}
