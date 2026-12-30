using System;
using System.Text;
using System.Threading;
using System.Reflection;
using System.Windows.Forms;
using System.Drawing;
using System.Runtime.InteropServices;
internal static class NativeTests
{
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
    [STAThread] static void Screens(){
        try{SetProcessDpiAwarenessContext(new IntPtr(-4));}catch{}
        Application.EnableVisualStyles();
        using(var bar=new NativePill()){
            var handle=bar.Handle;
            var flags=BindingFlags.Instance|BindingFlags.NonPublic;
            typeof(NativePill).GetMethod("OnLoad",flags).Invoke(bar,new object[]{EventArgs.Empty});
            foreach(var sample in new[]{new[]{"深度","","原生状态条"},new[]{"轻度 · 计量","1500 克","本地即时答案"}}){
                bar.Present("推理强度选择",sample[0],"",sample[1],"green");
                typeof(NativePill).GetMethod("RefreshDisplay",flags).Invoke(bar,null);
                Check(!bar.Visible,"capture offscreen only");
                using(var img=new Bitmap(bar.Width,bar.Height)){
                    bar.DrawToBitmap(img,new Rectangle(Point.Empty,bar.Size));
                    img.Save("dist/"+sample[2]+".png",System.Drawing.Imaging.ImageFormat.Png);
                }
            }
        }
    }
    private static void Check(bool ok,string why){if(!ok)throw new Exception(why);}
    [MTAThread] static int Main(string[] args){
        Console.OutputEncoding=new UTF8Encoding(false);
        Check(PowerReading.Parse("GPT-6.3 Astra   Ultra").Code=="ultra","Ultra");
        Check(PowerReading.Parse("GPT-6.3 Astra   极高").Code=="xhigh","xhigh");
        Check(PowerReading.Parse("GPT-6.3 Astra Extra High").Code=="xhigh","Extra High");
        Check(PowerReading.Parse("即时").Code=="instant","Instant");
        Check(PowerReading.Parse("GPT-6.3 Astra Ultra，第 5 项，共 5 项。使用额度消耗更快").Position==5,"position");
        Check(PowerReading.Parse("GPT-6.3 Astra High, 3 of 5.").Count==5,"count");
        Check(PowerReading.Parse("重置为默认")==null,"reject");
        Check(PowerReading.Parse("GPT-6.3 Astra")==null,"no effort");
        Check(PowerReading.Matches("low","instant"),"instant allowed");
        Check(!PowerReading.Matches("high","ultra"),"no blind equality");
        var levels=new[]{"轻度","标准","深度","极高","Ultra"};
        for(int i=0;i<levels.Length;i++){
            var entry=PowerReading.Parse("GPT-6.3 Astra "+levels[i]+"，第 "+(i+1)+" 项，共 5 项。");
            Check(entry.Direction("low")==Math.Sign(-i),"down");
            Check(entry.Direction("xhigh")==Math.Sign(3-i),"up");
            Check(entry.Direction("ultra")==0,"never enable ultra");
        }
        Check(PowerReading.Parse("Light, 2 of 6.").Direction("low")==-1,"seek instant");
        Check(PowerReading.Parse("Instant, 1 of 6.").Direction("low")==0,"instant for low");
        Check(PowerReading.Parse("High, 3 of 4.").Direction("xhigh")==0,"unknown layout");
        Console.WriteLine("OK · native labels and slider progress");
        if(args.Length==0)return 0;
        if(args[0]=="--screens"){
            var capture=new Thread(Screens);capture.SetApartmentState(ApartmentState.STA);capture.Start();capture.Join();
            return 0;
        }
        var cfg=CodexLauncher.PrepareNative();
        using(var engine=new LocalEngine(cfg)){
            var c=new NativeControls(CodexLauncher.CodexPath);
            bool bound=false;
            for(int i=0;i<12&&!bound;i++){
                bound=c.Bind();if(!bound)Thread.Sleep(190);
            }
            Console.WriteLine("active={0} bound={1}",c.IsActive(),bound);
            if(!bound)return 2;
            c.ReadSidebar();
            Console.WriteLine("sidebar={0}, effort={1}, focused={2}, empty={3}",c.Folder,c.Reading==null?"unknown":c.Reading.Code,c.HasFocus,c.HasFocus && String.IsNullOrWhiteSpace(c.ReadDraft()));
            var local=engine.Ask("1.5 千克转克",c.Folder,c.Id,true);
            Console.WriteLine("display={0} sample={1} {2}",local.project,local.effort,local.answer);
            Check(local.answer=="1500 克","instant");
            Check(engine.Ask("排查订单服务和支付服务之间偶发的重复扣款，分析并发时序。",c.Folder,c.Id,true).effort=="high","high");
            Check(!c.Adjust("low","",()=>false),"no interaction without consent");
        }
        return 0;
    }
}
