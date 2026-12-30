using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

internal sealed class NativeDecision
{
    public string project {get;set;}
    public string effort {get;set;}
    public string answer {get;set;}
    public int epoch {get;set;}
}
internal sealed class LocalEngine : IDisposable
{
    private Process child;
    private StreamWriter input;
    private readonly JavaScriptSerializer json=new JavaScriptSerializer();
    internal LocalEngine(ProcessStartInfo start){
        child=Process.Start(start);
        input=new StreamWriter(child.StandardInput.BaseStream,new UTF8Encoding(false)){AutoFlush=true};
    }
    internal NativeDecision Ask(string text,string folder,string composer,bool settled){
        input.WriteLine(json.Serialize(new {text=text,folder=folder,composer=composer,settled=settled}));
        var result=child.StandardOutput.ReadLineAsync();
        if(!result.Wait(14000) || result.Result==null)throw new IOException();
        return json.Deserialize<NativeDecision>(result.Result);
    }
    public void Dispose(){
        try{input.Dispose();}catch{}
        try{if(!child.WaitForExit(1100))child.Kill();}catch{}
        child.Dispose();
    }
}

internal sealed class NativeAssistant
{
    [DllImport("user32.dll")] private static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
    [DllImport("user32.dll")] private static extern bool SetProcessDPIAware();
    private volatile bool closing;
    private NativePill pill;
    private string project="当前项目";
    private string level="等待 Codex";
    private const string Info="在原生输入栏停顿约 1 秒再发送。绿色为已读回的档位，橙色为建议或正在调整。";
    private void Show(string label,string detail,string answer,string color){
        if(closing||pill.IsDisposed||!pill.IsHandleCreated)return;
        var name=project;
        pill.BeginInvoke(new Action(delegate {pill.Present(name,label,detail,answer,color);}));
    }
    internal static bool Quiet(uint last){
        return unchecked((uint)Environment.TickCount-last)>=800;
    }
    private void Watch(LocalEngine engine){
        var ui=new NativeControls(CodexLauncher.CodexPath);
        var clock=Stopwatch.StartNew();
        string priorText=null,priorEditor=null,folder=null;
        long changedAt=0,sidebarAt=-5000,shownAt=-5000;
        bool attempted=false;
        NativeDecision decision=null;
        while(!closing){
            Thread.Sleep(165);
            try{
                if(pill.Paused || !ui.IsActive()){
                    priorText=null;decision=null;attempted=false;sidebarAt=-5000;
                    if(!pill.Paused)Show(level,"Codex 未在前台，已停止读取。显示上次识别的项目与档位。","","gray");
                    Thread.Sleep(360);continue;
                }
                if(!ui.Bind()){
                    priorText=null;decision=null;
                    Show("等待输入栏","未找到可确认的原生推理菜单，请在 Codex 中打开一个对话。","","gray");
                    Thread.Sleep(330);continue;
                }
                bool otherEditor=priorEditor!=ui.Id;
                if(otherEditor || clock.ElapsedMilliseconds-sidebarAt>1900){
                    ui.ReadSidebar();sidebarAt=clock.ElapsedMilliseconds;
                }
                if(folder!=ui.Folder || otherEditor){
                    folder=ui.Folder;priorEditor=ui.Id;decision=null;attempted=false;priorText=null;shownAt=-5000;
                }
                string actual=ui.Reading==null?"":ui.Reading.Code;
                level=PowerReading.Name(actual);
                string text=ui.ReadDraft();
                if(text!=priorText){
                    priorText=text;changedAt=clock.ElapsedMilliseconds;decision=null;attempted=false;
                }
                if(clock.ElapsedMilliseconds-shownAt>2500 || shownAt<0){
                    var state=engine.Ask("",folder,priorEditor,false);
                    project=state.project;
                    if(decision!=null && decision.epoch!=state.epoch){decision=null;attempted=false;}
                    shownAt=clock.ElapsedMilliseconds;
                }
                if(String.IsNullOrWhiteSpace(text)){
                    Show(level,Info,"",actual==""?"gray":"green");
                    continue;
                }
                if(text.Length>24000){
                    Show(level,"草稿过长，本次保留原生档位。","","amber");continue;
                }
                if(clock.ElapsedMilliseconds-changedAt<410){
                    Show(level,"正在输入，暂时保留当前档位。","","gray");continue;
                }
                if(decision==null){
                    decision=engine.Ask(text,folder,ui.Id,true);
                    project=decision.project;
                    if(!ui.HasFocus||ui.ReadDraft()!=text || pill.Paused)continue;
                }
                string wanted=decision.effort,answer=decision.answer;
                if(String.IsNullOrEmpty(wanted)){Show(level,"暂不能判档，保留原生选择。","","amber");continue;}
                var current=ui.Reading;
                if(!pill.Automatic)attempted=false;
                bool matched=PowerReading.Matches(wanted,actual);
                bool route=(!matched || (wanted=="low"&&actual=="low")) && pill.Automatic && !attempted && current!=null;
                uint inputTime=NativeControls.LastAction();
                if(route && Quiet(inputTime) && clock.ElapsedMilliseconds-changedAt>=680){
                    attempted=true;
                    Show("切换中","等待原生菜单确认，请稍候。",answer,"amber");
                    Func<bool> allowed=delegate{return !closing && !pill.Paused && pill.Automatic && NativeControls.LastAction()==inputTime;};
                    if(ui.HasFocus && ui.ReadDraft()==text && allowed()){
                        ui.Adjust(wanted,text,allowed);
                        if(!ui.IsActive() || !ui.Bind() || !ui.HasFocus || ui.ReadDraft()!=text)continue;
                        actual=ui.Reading==null?"":ui.Reading.Code;
                        level=PowerReading.Name(actual);
                        matched=PowerReading.Matches(wanted,actual);
                    }
                }
                if(!matched){
                    string detail="当前 "+level+"，建议 "+PowerReading.Name(wanted)+"。"+(pill.Automatic?"若未切换，请使用原生菜单确认。":"只推荐模式不会修改原生档位。");
                    Show("建议 · "+PowerReading.Name(wanted),detail,answer,"amber");
                }else{
                    var help=actual=="low"?"已识别原生低档。低档仍可能计费。有本地答案时无需发送。":
                        actual=="instant"?"已识别原生即时。自动升级推理仍可能计入额度。":Info;
                    Show(actual=="low"?"轻度 · 计量":level,help,answer,"green");
                }
            }catch(Exception){
                Show("等待确认","未能核实原生控件状态。请以输入栏显示为准。","","amber");
                Thread.Sleep(580);
            }
        }
    }
    private void Start(){
        try{
            var cfg=CodexLauncher.PrepareNative();
            using(var engine=new LocalEngine(cfg)){ Watch(engine); }
        }catch{
            if(!closing)Show("启动失败","请检查 Codex 与配套运行时，再重新启动助手。","","amber");
        }
    }
    private void Run(){
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using(pill=new NativePill()){
            var worker=new Thread(Start){IsBackground=true};
            worker.SetApartmentState(ApartmentState.MTA);
            pill.Shown+=delegate {worker.Start();};
            pill.FormClosing+=delegate {closing=true;};
            Application.Run(pill);
            closing=true;worker.Join(1600);
        }
    }
    [STAThread] private static int Main(string[] args){
        try{
            try{SetProcessDpiAwarenessContext(new IntPtr(-4));}catch(EntryPointNotFoundException){SetProcessDPIAware();}
            if(args.Length==1&&args[0]=="--check"){
                using(var engine=new LocalEngine(CodexLauncher.PrepareNative())){
                    var sample=engine.Ask("1+1等于几","离线自检","check",true);
                    return sample.effort=="low" && sample.answer=="2"?0:3;
                }
            }
            if(args.Length!=0)return 2;
            bool first;
            using(var single=new Mutex(true,@"Local\ReasoningScaleNativeV3",out first)){
                if(!first)return 0;
                new NativeAssistant().Run();
                single.ReleaseMutex();
            }
            return 0;
        }catch{return 4;}
    }
}
