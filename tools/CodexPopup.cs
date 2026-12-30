using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class PopupRuntime
{
    private static Assembly core, forms;

    private static byte[] Unpack(string name)
    {
        using (var input = Assembly.GetExecutingAssembly().GetManifestResourceStream(name + ".gz"))
        using (var zip = new GZipStream(input, CompressionMode.Decompress))
        using (var output = new MemoryStream())
        {
            zip.CopyTo(output);
            return output.ToArray();
        }
    }

    // The two managed SDK assemblies run directly from embedded bytes. Only the
    // native x64 loader and Microsoft's required notices need files on disk.
    private static void Install(string dir, string name)
    {
        string file = Path.Combine(dir, name);
        byte[] bytes = Unpack(name);
        if (File.Exists(file) && new FileInfo(file).Length == bytes.Length &&
            File.ReadAllBytes(file).SequenceEqual(bytes)) return;
        string temp = Path.Combine(dir, Path.GetRandomFileName());
        try
        {
            using (var stream = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                stream.Write(bytes, 0, bytes.Length);
            if (File.Exists(file)) File.Replace(temp, file, null);
            else File.Move(temp, file);
        }
        catch (IOException)
        {
            // A second copy of the launcher may already have installed the SDK.
            if (!File.Exists(file) || !File.ReadAllBytes(file).SequenceEqual(bytes)) throw;
        }
        finally { if (File.Exists(temp)) File.Delete(temp); }
    }

    public static void Prepare(string local)
    {
        string folder = Path.Combine(local, "WebView2-1.0.4402.50");
        Directory.CreateDirectory(folder);
        Install(folder, "LICENSE.txt");
        Install(folder, "NOTICE.txt");
        Install(folder, "WebView2Loader.dll");
        AppDomain.CurrentDomain.AssemblyResolve += delegate(object sender, ResolveEventArgs args) {
            if (core != null && args.Name == core.FullName) return core;
            if (forms != null && args.Name == forms.FullName) return forms;
            return null;
        };
        core = Assembly.Load(Unpack("Microsoft.Web.WebView2.Core.dll"));
        forms = Assembly.Load(Unpack("Microsoft.Web.WebView2.WinForms.dll"));
        CheckRuntime(folder);
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static void CheckRuntime(string folder)
    {
        CoreWebView2Environment.SetLoaderDllFolderPath(folder);
        if (String.IsNullOrEmpty(CoreWebView2Environment.GetAvailableBrowserVersionString(null)))
            throw new InvalidOperationException();
    }

    [DllImport("user32.dll")] private static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] private static extern bool SetProcessDPIAware();

    public static void Run(string url, string dir, Process server)
    {
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } // Per-monitor v2.
        catch (EntryPointNotFoundException) { SetProcessDPIAware(); }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using (var window = new CodexPopup(url, dir, server))
        {
            Application.Run(window);
            if (window.Failed) throw new InvalidOperationException();
        }
    }
}

internal sealed class CodexPopup : Form
{
    [DllImport("user32.dll")] private static extern uint GetDpiForWindow(IntPtr window);
    [DllImport("user32.dll")] private static extern bool ReleaseCapture();
    [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr window, int msg, IntPtr wParam, IntPtr lParam);
    private const int WM_DPICHANGED = 0x02E0, WM_DISPLAYCHANGE = 0x007E;
    private const int WM_NCLBUTTONDOWN = 0x00A1, HTCAPTION = 2;
    private const int BaseWidth = 690, Compact = 144, Expanded = 486;
    private readonly string launchUrl, origin, profile;
    private readonly WebView2 view = new WebView2();
    private readonly Process server;
    private int logicalHeight = Compact;
    private bool laidOut, minimized;
    public bool Failed { get; private set; }

    public CodexPopup(string url, string dir, Process process)
    {
        server = process;
        launchUrl = url;
        origin = new Uri(url).GetLeftPart(UriPartial.Authority) + "/";
        profile = Path.Combine(dir, "PopupProfile");
        Text = "推理刻度 · Codex 自动版";
        FormBorderStyle = FormBorderStyle.None;
        AutoScaleMode = AutoScaleMode.None;
        MaximizeBox = false;
        StartPosition = FormStartPosition.Manual;
        BackColor = Color.White;
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        // Create the handle on the monitor under the pointer before asking for DPI.
        Rectangle work = Screen.FromPoint(Cursor.Position).WorkingArea;
        Bounds = new Rectangle(work.Left + work.Width / 2, work.Top + work.Height / 2, 1, 1);
        view.Dock = DockStyle.Fill;
        Controls.Add(view);
    }

    protected override CreateParams CreateParams
    {
        get
        {
            var style = base.CreateParams;
            style.ClassStyle |= 0x00020000; // CS_DROPSHADOW
            return style;
        }
    }

    private int Pixels(int css)
    {
        // Chromium rounds fractional CSS viewport extents upward.
        try { return (int)(css * GetDpiForWindow(Handle) / 96); }
        catch (EntryPointNotFoundException) { return css; }
    }

    private void Fit()
    {
        if (IsDisposed || !IsHandleCreated || WindowState == FormWindowState.Minimized) return;
        Rectangle work = Screen.FromHandle(Handle).WorkingArea;
        int pad = Math.Min(Pixels(9), Math.Min(work.Width, work.Height) / 8);
        int width = Math.Min(Pixels(BaseWidth), work.Width - 2 * pad);
        int height = Math.Min(Pixels(logicalHeight), work.Height - 2 * pad);
        int center = laidOut ? Left + Width / 2 : work.Left + work.Width / 2;
        int bottom = laidOut ? Bottom : work.Bottom - Pixels(32);
        int x = Math.Max(work.Left + pad, Math.Min(center - width / 2, work.Right - width - pad));
        int y = Math.Max(work.Top + pad, Math.Min(bottom - height, work.Bottom - height - pad));
        Bounds = new Rectangle(x, y, width, height);
        laidOut = true;
        int d = Math.Min(Pixels(32), Math.Min(width, height));
        using (var outline = new GraphicsPath())
        {
            outline.AddArc(0, 0, d, d, 180, 90);
            outline.AddArc(width - d, 0, d, d, 270, 90);
            outline.AddArc(width - d, height - d, d, d, 0, 90);
            outline.AddArc(0, height - d, d, d, 90, 90);
            outline.CloseFigure();
            Region = new Region(outline);
        }
    }

    protected override void WndProc(ref Message m)
    {
        base.WndProc(ref m);
        if (laidOut && (m.Msg == WM_DPICHANGED || m.Msg == WM_DISPLAYCHANGE) && IsHandleCreated)
            BeginInvoke(new Action(Fit));
    }

    protected override void OnResize(EventArgs e)
    {
        base.OnResize(e);
        if (WindowState == FormWindowState.Minimized) minimized = true;
        else if (minimized && IsHandleCreated)
        {
            minimized = false;
            BeginInvoke(new Action(Fit));
        }
    }

    private bool IsEntry(string uri)
    {
        return uri == launchUrl || uri == origin;
    }

    private void HandleMessage(string command)
    {
        if (IsDisposed || !IsHandleCreated || !IsEntry(view.CoreWebView2.Source)) return;
        switch (command)
        {
            case "drag":
                if ((MouseButtons & MouseButtons.Left) == 0) return;
                var pos = Cursor.Position;
                ReleaseCapture();
                SendMessage(Handle, WM_NCLBUTTONDOWN, (IntPtr)HTCAPTION,
                    (IntPtr)((pos.X & 0xffff) | (pos.Y << 16)));
                return;
            case "minimize": WindowState = FormWindowState.Minimized; return;
            case "pin:on": TopMost = true; return;
            case "pin:off": TopMost = false; return;
            case "close": Close(); return;
        }
        int height;
        if (command != null && command.StartsWith("resize:", StringComparison.Ordinal) &&
            Int32.TryParse(command.Substring(7), out height) && height >= Compact && height <= Expanded)
        {
            logicalHeight = height;
            Fit();
        }
    }

    private void Configure(CoreWebView2 web)
    {
        view.AllowExternalDrop = false;
        var prefs = web.Settings;
        prefs.AreDevToolsEnabled = prefs.AreHostObjectsAllowed = false;
        prefs.AreBrowserAcceleratorKeysEnabled = prefs.IsStatusBarEnabled = false;
        prefs.IsZoomControlEnabled = prefs.IsPinchZoomEnabled = prefs.IsSwipeNavigationEnabled = false;
        prefs.AreDefaultScriptDialogsEnabled = prefs.AreDefaultContextMenusEnabled = false;
        prefs.IsWebMessageEnabled = true;
        web.NewWindowRequested += (sender, e) => e.Handled = true;
        web.LaunchingExternalUriScheme += (sender, e) => e.Cancel = true;
        web.DownloadStarting += (sender, e) => e.Cancel = true;
        web.PermissionRequested += (sender, e) => e.State = CoreWebView2PermissionState.Deny;
        web.FrameNavigationStarting += (sender, e) => e.Cancel = true;
        web.NavigationStarting += (sender, e) => e.Cancel = !IsEntry(e.Uri) || server.HasExited;
        web.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All,
            CoreWebView2WebResourceRequestSourceKinds.All);
        web.WebResourceRequested += (sender, e) => {
            if (!e.Request.Uri.StartsWith(origin, StringComparison.Ordinal) || server.HasExited)
                e.Response = web.Environment.CreateWebResourceResponse(null, 403, "Forbidden", "");
        };
        web.WebMessageReceived += (sender, e) => {
            // If the service stops, refuse new navigations but keep the loaded
            // page's window controls (especially Close) usable.
            if (!IsEntry(e.Source) || !IsEntry(web.Source)) return;
            string command;
            try { command = e.TryGetWebMessageAsString(); }
            catch (ArgumentException) { return; }
            catch (COMException) { return; }
            if (command != null && command.Length <= 20 && IsHandleCreated)
                BeginInvoke(new Action(delegate { HandleMessage(command); }));
        };
    }

    protected override async void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        try
        {
            Fit();
            var env = await CoreWebView2Environment.CreateAsync(null, profile);
            if (IsDisposed) return;
            var options = env.CreateCoreWebView2ControllerOptions();
            options.IsInPrivateModeEnabled = true;
            await view.EnsureCoreWebView2Async(env, options);
            if (IsDisposed) return;
            Configure(view.CoreWebView2);
            view.CoreWebView2.Navigate(launchUrl);
            view.Focus();
        }
        catch (Exception)
        {
            if (IsDisposed) return;
            Failed = true;
            Close();
        }
    }
}
