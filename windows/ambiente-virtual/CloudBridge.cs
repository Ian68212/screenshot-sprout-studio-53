using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Web.Script.Serialization;
internal static class CloudBridge {
 public sealed class Snapshot {public int profile{get;set;} public string[] urls{get;set;}}
 static void Main(){
  var input=Console.OpenStandardInput();var output=Console.OpenStandardOutput();var json=new JavaScriptSerializer();
  while(true){
   var header=new byte[4];if(!Read(input,header))return;
   int length=BitConverter.ToInt32(header,0);if(length<=0||length>131072)return;
   var bytes=new byte[length];if(!Read(input,bytes))return;
   bool ok=false;
   try{
    var s=json.Deserialize<Snapshot>(Encoding.UTF8.GetString(bytes));
    if(s.profile<1||s.profile>30||s.urls==null||s.urls.Length<1||s.urls.Length>50)throw new InvalidDataException();
    foreach(var url in s.urls){Uri u;if(url==null||url.Length>2048||!Uri.TryCreate(url,UriKind.Absolute,out u)||(u.Scheme!="http"&&u.Scheme!="https")||u.UserInfo.Length>0||u.Query.Length>0||u.Fragment.Length>0)throw new InvalidDataException();}
    var root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Rodrinox","AmbienteVirtual");
    Directory.CreateDirectory(root);var file=Path.Combine(root,"urls-"+s.profile+".json");var tmp=file+"."+Guid.NewGuid().ToString("N")+".tmp";
    File.WriteAllText(tmp,json.Serialize(s.urls));try{if(File.Exists(file))File.Replace(tmp,file,null);else File.Move(tmp,file);ok=true;}finally{if(File.Exists(tmp))File.Delete(tmp);}
   }catch{}
   var reply=Encoding.UTF8.GetBytes(json.Serialize(new{ok=ok}));output.Write(BitConverter.GetBytes(reply.Length),0,4);output.Write(reply,0,reply.Length);output.Flush();
  }
 }
 static bool Read(Stream s,byte[] b){int pos=0;while(pos<b.Length){int n=s.Read(b,pos,b.Length-pos);if(n==0)return false;pos+=n;}return true;}
}
