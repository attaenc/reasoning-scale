using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Automation;
using AE = System.Windows.Automation.AutomationElement;
using CT = System.Windows.Automation.ControlType;

internal sealed class PowerReading
{
    internal string Code, Label;
    internal int Position, Count;
    private static readonly Regex Display = new Regex(
        @"(?:^|[\s·])(?<effort>即时|即時|Instant|低|轻量|輕量|轻度|Low|Light|简短|中|中等|标准|標準|Medium|Standard|高|深度|High|极高|極高|超高|Extra[\s-]*High|XHigh|Max|Ultra|Persistent)$",
        RegexOptions.IgnoreCase);
    private static readonly Regex Location = new Regex(
        @"^(?<text>.+?)[，,]\s*(?:第\s*(?<n>\d+)\s*项，\s*共\s*(?<count>\d+)\s*项|(?<n>\d+)\s+of\s+(?<count>\d+))", RegexOptions.IgnoreCase);
    internal static PowerReading Parse(string name)
    {
        if (String.IsNullOrWhiteSpace(name) || name.Length>220) return null;
        var progress=Location.Match(name);
        var text=(progress.Success?progress.Groups["text"].Value:name).Trim();
        var match=Display.Match(text);
        if(!match.Success)return null;
        var tag=match.Groups["effort"].Value;
        var key=tag.ToLowerInvariant().Replace(" ","").Replace("-","");
        string code="unknown";
        switch(key)
        {
            case "即时":case "即時":case "instant":code="instant";break;
            case "轻度":case "轻量":case "輕量":case "简短":case "低":case "low":case "light":code="low";break;
            case "中":case "中等":case "标准":case "標準":case "medium":case "standard":code="medium";break;
            case "高":case "深度":case "high":code="high";break;
            case "极高":case "極高":case "超高":case "extrahigh":case "xhigh":code="xhigh";break;
            case "max":case "ultra":case "persistent":code=key;break;
        }
        int pos,total;
        Int32.TryParse(progress.Groups["n"].Value,out pos);
        Int32.TryParse(progress.Groups["count"].Value,out total);
        return new PowerReading{Code=code,Label=tag,Position=pos,Count=total};
    }
    internal static string Name(string code)
    {
        switch(code){
            case "instant":return "即时";case "low":return "轻度";case "medium":return "标准";
            case "high":return "深度";case "xhigh":return "极高";case "ultra":return "Ultra";case "max":return "Max";
            case "persistent":return "持续";default:return "待识别";
        }
    }
    internal static int Rank(string code)
    {
        return Array.IndexOf(new[]{"instant","low","medium","high","xhigh","max","ultra","persistent"},code);
    }
    internal static bool Matches(string target,string actual)
    {
        return target==actual || (target=="low" && actual=="instant");
    }
    internal int Direction(string target){
        // Advance only through known layouts. Never move up to a step that
        // could be Ultra, which can trigger a separate permissions decision.
        int to=Rank(target), from=Rank(Code);
        if(to<1 || to>4 || from<0 || Position<1 || Position>Count)return 0;
        if(target=="low" && Code=="instant")return 0;
        if(target=="low" && Code=="low" && Position==2 && Count==6)return -1;
        if(to==from)return 0;
        if(from>to)return Position>1?-1:0;
        bool known=(Count==5 && Position==from) || (Count==6 && Position==from+1);
        return known && Position+1<Count?1:0;
    }
}

// Only controls inside the foreground, installed Codex package are eligible.
// Never use a global keyboard listener, SendKeys, coordinate clicks, clipboard,
// an undo command, Enter, or a process-wide shortcut.
internal sealed class NativeControls
{
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out int pid);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window,uint kind,IntPtr key,IntPtr info);
    [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code,uint map);
    [StructLayout(LayoutKind.Sequential)] struct LastInput {internal uint size,time;}
    [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LastInput info);
    internal static uint LastAction(){
        LastInput info=new LastInput{size=8};
        return GetLastInputInfo(ref info)?info.time:(uint)Environment.TickCount;
    }
    private readonly string appPath;
    private IntPtr handle;
    private int processId;
    private AE root,editor,bar,picker;
    private static readonly TreeWalker Walker=TreeWalker.ControlViewWalker;
    internal NativeControls(string codex) {
        appPath=Path.GetDirectoryName(Path.GetDirectoryName(codex));
    }
    internal string Id{get;private set;}
    internal string Folder{get;private set;}
    internal PowerReading Reading{get;private set;}
    internal bool HasFocus{get{return editor!=null && editor.Current.HasKeyboardFocus && Foreground();}}
    private static AE[] Children(AE from,CT type){
        var filter=new PropertyCondition(AE.ControlTypeProperty,type);
        return from.FindAll(TreeScope.Descendants,filter).Cast<AE>().ToArray();
    }
    private static bool Same(AE a,AE b){
        return a!=null && b!=null && Automation.Compare(a,b);
    }
    private bool Foreground(){
        int id;
        return handle!=IntPtr.Zero && GetForegroundWindow()==handle && GetWindowThreadProcessId(handle,out id)!=0 && id==processId;
    }
    internal bool IsActive(){
        var h=GetForegroundWindow();
        if(h==IntPtr.Zero)return false;
        if(h==handle && Foreground() && root!=null)return true;
        int id;
        if(GetWindowThreadProcessId(h,out id)==0)return false;
        using(var p=Process.GetProcessById(id)){
            if(!String.Equals(p.ProcessName,"ChatGPT",StringComparison.OrdinalIgnoreCase) &&
               !String.Equals(p.ProcessName,"Codex",StringComparison.OrdinalIgnoreCase))return false;
            string file=p.MainModule.FileName;
            if(!String.Equals(file,Path.Combine(appPath,"ChatGPT.exe"),StringComparison.OrdinalIgnoreCase) &&
               !String.Equals(file,Path.Combine(appPath,"Codex.exe"),StringComparison.OrdinalIgnoreCase))return false;
        }
        root=AE.FromHandle(h);handle=h;processId=id;
        editor=bar=picker=null;
        Folder=Id=null;Reading=null;
        return Foreground();
    }
    private static bool IsComposer(AE e){
        if(e==null)return false;
        var c=e.Current;
        return c.ControlType==CT.Edit && !c.IsPassword && c.IsEnabled && !c.IsOffscreen &&
            Regex.IsMatch(c.ClassName??"",@"^ProseMirror(?:\s|$)") && c.BoundingRectangle.Width>90;
    }
    private static bool IsPicker(AE e){
        var c=e.Current;
        return c.IsEnabled && !c.IsOffscreen && c.ClassName.Contains("cursor-interaction") &&
            c.Name.Length<85 && (Regex.IsMatch(c.Name,@"^(?:GPT[-\s]|ChatGPT|默认|Default|自动|Auto|即时|Instant)",RegexOptions.IgnoreCase)
                || PowerReading.Parse(c.Name)!=null) && (bool)e.GetCurrentPropertyValue(AE.IsExpandCollapsePatternAvailableProperty);
    }
    internal bool Bind(){
        if(!IsActive())return false;
        var focused=AE.FocusedElement;
        if(!IsComposer(focused) || focused.Current.ProcessId!=root.Current.ProcessId){
            var edits=Children(root,CT.Edit).Where(IsComposer).ToArray();
            if(edits.Length!=1)return false;
            focused=edits[0];
        }
        var parent=Walker.GetParent(focused);
        if(parent==null || parent.Current.ControlType!=CT.Group || parent.Current.ClassName!="contents")return false;
        var options=Children(parent,CT.Button).Where(IsPicker).ToArray();
        if(options.Length!=1 || !Foreground())return false;
        editor=focused;bar=parent;picker=options[0];
        Id=String.Join(".",editor.GetRuntimeId());
        Reading=PowerReading.Parse(picker.Current.Name);
        return true;
    }
    internal void ReadSidebar(){
        Folder=null;
        if(!Foreground())return;
        // Cache class names only. Do not read the selected conversation title,
        // transcript, adjacent chat labels or text in other windows.
        AE selected=null;
        var cache=new CacheRequest();
        cache.Add(AE.ClassNameProperty);
        using(cache.Activate()){
            foreach(var button in Children(root,CT.Button)){
                string cls=button.Cached.ClassName??"";
                if(cls.Contains("sidebar-item") && cls.Contains("color-text-emphasis") &&
                   cls.Contains("sidebar-thread-selected") && !button.Current.IsOffscreen){
                    if(selected!=null)return;
                    selected=button;
                }
            }
        }
        if(selected==null)return;
        var p=selected;
        int listItems=0;
        for(int i=0;i<7;i++){
            p=Walker.GetParent(p);
            if(p==null)return;
            if(p.Current.ControlType!=CT.ListItem || ++listItems!=2)continue;
            var names=Children(p,CT.Button).Where(b=>(b.Current.ClassName??"").Contains("group/folder-row")).ToArray();
            if(names.Length==1){
                var name=names[0].Current.Name.Trim();
                if(name.Length>0 && name.Length<=150) Folder=name;
            }
            return;
        }
    }
    internal string ReadDraft(){
        if(!HasFocus || !IsComposer(editor))return null;
        return DraftValue();
    }
    private string DraftValue(){
        object pattern;
        if(!editor.TryGetCurrentPattern(ValuePattern.Pattern,out pattern))return null;
        var value=((ValuePattern)pattern).Current;
        return value.IsReadOnly?null:value.Value;
    }
    private bool InWindow(AE element){
        // A renderer process can differ from the desktop host. The ancestry
        // test restricts mutations to this one foreground document.
        AE parent=element;
        for(int i=0;i<25 && parent!=null;i++){
            if(Same(parent,root))return true;
            parent=Walker.GetParent(parent);
        }
        return false;
    }
    private bool ActiveSlider(){
        if(!Foreground())return false;
        var focus=AE.FocusedElement;
        if(focus==null || focus.Current.ControlType!=CT.MenuItem)return false;
        var c=focus.Current;
        return (c.Name=="强度"||c.Name=="Power"||c.Name=="強度") &&
            (c.ClassName??"").Contains("SliderKeyboard") && InWindow(focus);
    }
    private PowerReading ReadSlider(){
        if(!ActiveSlider())return null;
        var menu=AE.FocusedElement;
        for(int i=0;i<7 && menu!=null;i++){
            if(menu.Current.ControlType==CT.Menu){
                foreach(var txt in Children(menu,CT.Text)){
                    var r=PowerReading.Parse(txt.Current.Name);
                    if(r!=null && r.Position>=1 && r.Count>=2 && r.Count<=8 && r.Position<=r.Count)return r;
                }
                break;
            }
            menu=Walker.GetParent(menu);
        }
        return null;
    }
    private bool Step(int key){
        if((key!=37 && key!=39 && key!=27) || !ActiveSlider() || !Foreground())return false;
        int scan=((int)MapVirtualKey((uint)key,0)<<16) | (key==27?0:1<<24) | 1;
        return PostMessage(handle,0x100,(IntPtr)key,(IntPtr)scan) &&
               PostMessage(handle,0x101,(IntPtr)key,(IntPtr)(scan|unchecked((int)0xc0000000)));
    }
    private PowerReading UntilSlider(int oldPos,Func<bool> permitted){
        var watch=Stopwatch.StartNew();
        while(watch.ElapsedMilliseconds<600 && permitted() && Foreground()){
            Thread.Sleep(32);
            var cur=ReadSlider();
            if(cur!=null && cur.Position!=oldPos)return cur;
        }
        return null;
    }
    // The user always sends. Pause rather than act on a stale draft, new
    // foreground window, manually opened menu or unrecognised slider layout.
    internal bool Adjust(string wanted,string expected,Func<bool> allowed){
        bool invalid=String.IsNullOrWhiteSpace(expected) || PowerReading.Rank(wanted)>4;
        if(invalid || !HasFocus || expected!=ReadDraft() ||
           !allowed() || !InWindow(editor) || !Same(Walker.GetParent(editor),bar) ||
           PowerReading.Rank(wanted)<1)return false;
        var old=PowerReading.Parse(picker.Current.Name);
        if(old==null)return false;
        if(old.Code==wanted && wanted!="low")return true;
        var d=(ExpandCollapsePattern)picker.GetCurrentPattern(ExpandCollapsePattern.Pattern);
        if(d.Current.ExpandCollapseState!=ExpandCollapseState.Collapsed ||
           Children(root,CT.Menu).Any(m=>!m.Current.IsOffscreen) || !allowed() || !HasFocus)return false;
        var previous=Id;
        bool used=false;
        try{
            d.Expand();used=true;
            var current=UntilSlider(-1,allowed);
            if(current==null || current.Code!=old.Code)return false;
            for(int hop=0;hop<7;hop++){
                if(!allowed() || !Foreground() || DraftValue()!=expected)break;
                int direction=current.Direction(wanted);
                if(direction==0)break;
                var pos=current.Position+direction;
                if(pos<1 || pos>current.Count || !allowed() || !Step(direction<0?37:39))break;
                var next=UntilSlider(current.Position,allowed);
                if(next==null || next.Count!=current.Count || next.Position!=pos ||
                   direction*(PowerReading.Rank(next.Code)-PowerReading.Rank(current.Code))<=0)break;
                current=next;
            }
        }finally{
            if(used && Foreground()){
                if(ActiveSlider()){Step(27);Thread.Sleep(72);}
                if(allowed() && Foreground() && IsComposer(editor) && !editor.Current.HasKeyboardFocus){
                    var now=AE.FocusedElement;
                    if(ActiveSlider() || (now!=null && now.Current.ControlType==CT.Document && InWindow(now)))editor.SetFocus();
                }
            }
        }
        Thread.Sleep(90);
        return Foreground() && Bind() && previous==Id && Reading!=null && PowerReading.Matches(wanted,Reading.Code);
    }
}
