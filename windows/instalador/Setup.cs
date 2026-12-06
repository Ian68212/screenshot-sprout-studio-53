using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Windows.Forms;
using Microsoft.Win32;

internal static class Setup {
    [STAThread] static int Main(string[] args) {
        string root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Rodrinox", "AmbienteVirtual");
        string version = Path.Combine(root, "versoes", Guid.NewGuid().ToString("N"));
        try {
            Directory.CreateDirectory(version);
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload"))
            using (var zip = new ZipArchive(stream)) {
                foreach (var item in zip.Entries) {
                    string path = Path.GetFullPath(Path.Combine(version, item.FullName));
                    if (!path.StartsWith(version + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException();
                    if (item.Name.Length == 0) continue;
                    Directory.CreateDirectory(Path.GetDirectoryName(path));
                    item.ExtractToFile(path);
                }
            }
            string app = Path.Combine(version, "Ambiente.exe");
            foreach (string file in new[]{"Ambiente.exe","CloudBridge.exe","com.rodrinox.cloud.json","extensao/manifest.json","marca.png"})
                if (!File.Exists(Path.Combine(version,file))) throw new FileNotFoundException(file);
            using (var key = Registry.CurrentUser.CreateSubKey(@"Software\Google\Chrome\NativeMessagingHosts\com.rodrinox.cloud"))
                key.SetValue("",Path.Combine(version,"com.rodrinox.cloud.json"));
            using (var key = Registry.CurrentUser.CreateSubKey(@"Software\Classes\rodrinox-ambiente")) {
                key.SetValue("","URL:Rodrinox Ambiente Virtual");
                key.SetValue("URL Protocol","");
                using (var command = key.CreateSubKey(@"shell\open\command")) command.SetValue("","\""+app+"\"");
            }
            string menu = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
            File.WriteAllText(Path.Combine(menu,"Rodrinox Ambiente Virtual.url"),"[InternetShortcut]\r\nURL=rodrinox-ambiente://abrir\r\n");
            if (Array.IndexOf(args,"/quiet") < 0) Process.Start(app);
            return 0;
        } catch (Exception error) {
            if (Array.IndexOf(args,"/quiet") < 0) MessageBox.Show(error.Message,"Falha na instalação");
            return 1;
        }
    }
}
