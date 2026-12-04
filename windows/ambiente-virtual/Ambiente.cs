using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

internal static class Native {
    [DllImport("user32.dll")] internal static extern IntPtr SetParent(IntPtr child, IntPtr parent);
    [DllImport("user32.dll")] internal static extern IntPtr GetParent(IntPtr child);
    [DllImport("user32.dll", EntryPoint="GetWindowLongW")] internal static extern int Style(IntPtr handle, int index);
    [DllImport("user32.dll", EntryPoint="SetWindowLongW")] internal static extern int SetStyle(IntPtr handle,int index,int style);
    [DllImport("user32.dll")] internal static extern bool SetWindowPos(IntPtr h,IntPtr after,int x,int y,int w,int height,uint flags);
    [DllImport("user32.dll")] internal static extern bool PostMessage(IntPtr handle,uint msg,IntPtr w,IntPtr l);
    [DllImport("user32.dll")] internal static extern bool IsWindow(IntPtr handle);
}
internal sealed class BrowserTile : Panel {
    internal readonly int Profile;
    internal readonly Panel Screen = new Panel();
    internal readonly Label Title = new Label();
    internal Process Chrome;
    internal IntPtr Window;
    internal DateTime Started;
    internal BrowserTile(int id) {
        Profile=id; BackColor=Color.FromArgb(23,55,78); Padding=new Padding(2);
        Screen.Dock=DockStyle.Fill; Screen.BackColor=Color.White;
        Title.Text="Perfil "+id; Title.ForeColor=Color.White;Title.Dock=DockStyle.Fill;
        Title.TextAlign=ContentAlignment.MiddleLeft; Title.Cursor=Cursors.SizeAll;
        Controls.Add(Screen);
    }
    internal void Fit() {
        if(Window!=IntPtr.Zero)Native.SetWindowPos(Window,IntPtr.Zero,0,0,Math.Max(1,Screen.Width),Math.Max(1,Screen.Height),0x34);
    }
    internal bool Attach(IntPtr handle) {
        int old=Native.Style(handle,-16);
        Native.SetParent(handle,Screen.Handle);
        if(Native.GetParent(handle)!=Screen.Handle)return false;
        Native.SetStyle(handle,-16,(old & ~unchecked((int)0x80CF0000)) | 0x40000000);
        Window=handle; Fit();return true;
    }
    internal void Stop() {
        var handle=Window;
        if(handle==IntPtr.Zero && Chrome!=null && !Chrome.HasExited)handle=Chrome.MainWindowHandle;
        if(handle!=IntPtr.Zero) {
            Native.SetParent(handle,IntPtr.Zero);
            Native.PostMessage(handle,0x10,IntPtr.Zero,IntPtr.Zero);
        }
        if(Chrome!=null)Chrome.Dispose();
        Window=IntPtr.Zero;
    }
}
internal sealed class Board : Form {
    readonly List<BrowserTile> tiles=new List<BrowserTile>();
    readonly Panel viewport=new Panel();
    readonly Label count=new Label();
    readonly System.Windows.Forms.Timer timer=new System.Windows.Forms.Timer();
    readonly string root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Rodrinox","AmbienteVirtual");
    readonly string chrome;
    BrowserTile expanded;
    readonly Button add=new Button();
    readonly ContextMenuStrip profileMenu=new ContextMenuStrip();
    string LayoutFile {get{return Path.Combine(root,"ordem.txt");}}
    internal Board() {
        Text="Ambiente virtual | Rodrinoxpro";Width=1200;Height=800;MinimumSize=new Size(520,400);
        BackColor=Color.FromArgb(238,243,247);Font=new Font("Segoe UI",10);
        chrome=new[]{Environment.SpecialFolder.ProgramFiles,Environment.SpecialFolder.ProgramFilesX86,Environment.SpecialFolder.LocalApplicationData}
            .Select(x=>Path.Combine(Environment.GetFolderPath(x),"Google","Chrome","Application","chrome.exe")).FirstOrDefault(File.Exists);
        Directory.CreateDirectory(root);
        viewport.Dock=DockStyle.Fill;viewport.AutoScroll=true;Controls.Add(viewport);
        var bar=new FlowLayoutPanel{Dock=DockStyle.Top,Height=54,Padding=new Padding(8),BackColor=Color.FromArgb(17,43,65)};
        foreach(int profile in Enumerable.Range(1,30)){
            int id=profile;
            var item=profileMenu.Items.Add("Perfil "+id,null,(sender,args)=>{expanded=null;Open(id);Save();});
            item.Tag=id;
        }
        add.Text="Abrir navegador";add.AutoSize=true;add.BackColor=Color.White;add.Click+=(s,e)=>Choose();
        count.ForeColor=Color.White;count.AutoSize=true;count.Margin=new Padding(14,7,0,0);
        bar.Controls.Add(add);bar.Controls.Add(count);Controls.Add(bar);
        viewport.Resize+=(s,e)=>Arrange();
        timer.Interval=400;timer.Tick+=(s,e)=>Poll();
        Shown+=(s,e)=>{
            if(chrome==null){MessageBox.Show("Instale o Google Chrome neste computador para abrir os perfis.");Close();return;}
            if(File.Exists(LayoutFile))foreach(string line in File.ReadAllLines(LayoutFile)){
                int id;if(int.TryParse(line,out id)&&id>=1&&id<=30&&!tiles.Any(t=>t.Profile==id))Open(id);
            }
            Arrange();timer.Start();
        };
        FormClosing+=(s,e)=>{timer.Stop();Save();foreach(var t in tiles)t.Stop();};
    }
    protected override void Dispose(bool disposing){
        if(disposing)profileMenu.Dispose();
        base.Dispose(disposing);
    }
    void Choose(){
        foreach(ToolStripItem item in profileMenu.Items)
            item.Available=!tiles.Any(t=>t.Profile==(int)item.Tag);
        profileMenu.Show(add,new Point(0,add.Height));
    }
    void Open(int id){
        var t=new BrowserTile(id);
        var head=new Panel{Dock=DockStyle.Top,Height=30};
        var zoom=new Button{Text="⛶",Dock=DockStyle.Right,Width=36,AccessibleName="Ampliar ou voltar ao mosaico"};
        var close=new Button{Text="×",Dock=DockStyle.Right,Width=32,AccessibleName="Fechar navegador"};
        head.Controls.Add(t.Title);head.Controls.Add(zoom);head.Controls.Add(close);t.Controls.Add(head);
        zoom.Click+=(s,e)=>{expanded=expanded==t?null:t;Arrange();};
        close.Click+=(s,e)=>Remove(t);
        Point start=Point.Empty;
        t.Title.MouseDown+=(s,e)=>start=e.Location;
        t.Title.MouseMove+=(s,e)=>{if(expanded==null && e.Button==MouseButtons.Left &&
            (Math.Abs(e.X-start.X)>5||Math.Abs(e.Y-start.Y)>5))t.Title.DoDragDrop(t,DragDropEffects.Move);};
        head.AllowDrop=true;t.Title.AllowDrop=true;
        DragEventHandler hover=(s,e)=>{if(e.Data.GetDataPresent(typeof(BrowserTile)))e.Effect=DragDropEffects.Move;};
        DragEventHandler drop=(s,e)=>{var from=e.Data.GetData(typeof(BrowserTile)) as BrowserTile;
            if(from==null||from==t)return;int target=tiles.IndexOf(t);tiles.Remove(from);tiles.Insert(target,from);Arrange();Save();};
        foreach(Control c in new Control[]{head,t.Title}){c.DragOver+=hover;c.DragEnter+=hover;c.DragDrop+=drop;}
        t.Screen.Resize+=(s,e)=>t.Fit();
        viewport.Controls.Add(t);tiles.Add(t);Arrange();
        string folder=Path.Combine(root,"Perfis",id.ToString());
        try{
            t.Started=DateTime.UtcNow;
            t.Chrome=Process.Start(new ProcessStartInfo(chrome,"--user-data-dir=\""+folder+"\" --no-first-run --no-default-browser-check --disable-background-mode --new-window https://rodrinoxpro.com.br/colaborador/"){UseShellExecute=false});
        }catch(Exception e){Remove(t);MessageBox.Show(e.Message,"Falha ao abrir o Chrome");}
    }
    void Remove(BrowserTile t){if(expanded==t)expanded=null;tiles.Remove(t);t.Stop();t.Dispose();Arrange();Save();}
    void Poll(){
        foreach(var t in tiles.ToArray()){
            if(t.Chrome==null)continue;
            t.Chrome.Refresh();
            if(t.Window!=IntPtr.Zero){if(!Native.IsWindow(t.Window))Remove(t);continue;}
            var h=t.Chrome.HasExited?IntPtr.Zero:t.Chrome.MainWindowHandle;
            if(h!=IntPtr.Zero && t.Attach(h))continue;
            if(t.Chrome.HasExited || (DateTime.UtcNow-t.Started).TotalSeconds>45){
                Remove(t);MessageBox.Show("Não foi possível encaixar o Chrome do perfil "+t.Profile+". Feche a janela separada desse perfil e tente novamente.");}
        }
    }
    void Arrange(){
        count.Text=tiles.Count+" de 30 navegadores";add.Enabled=tiles.Count<30;
        int width=Math.Max(1,viewport.ClientSize.Width-20);
        int cols=Math.Max(1,width/238), cell=width/cols;
        var offset=viewport.AutoScrollPosition;
        for(int i=0;i<tiles.Count;i++){
            var t=tiles[i];t.Visible=expanded==null||expanded==t;
            if(expanded==null)t.SetBounds(offset.X+5+i%cols*cell,offset.Y+5+i/cols*220,Math.Max(1,cell-8),212);
            else if(t==expanded)t.SetBounds(0,0,width,Math.Max(1,viewport.ClientSize.Height-4));
        }
        viewport.AutoScrollMinSize=new Size(0,expanded==null?((tiles.Count+cols-1)/cols)*220:0);
    }
    void Save(){
        string tmp=LayoutFile+".tmp";File.WriteAllLines(tmp,tiles.Select(t=>t.Profile.ToString()).ToArray());
        if(File.Exists(LayoutFile))File.Replace(tmp,LayoutFile,null);else File.Move(tmp,LayoutFile);
    }
    [STAThread] static void Main(){
        bool first;using(var mutex=new Mutex(true,"Local\\RodrinoxAmbienteVirtual",out first)){
            if(!first){MessageBox.Show("O Ambiente virtual já está aberto. Selecione-o na barra de tarefas.");return;}
            Application.EnableVisualStyles();Application.Run(new Board());
        }
    }
}
