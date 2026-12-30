using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;

#if NATIVE
[assembly: AssemblyTitle("推理刻度 · 原生助手")]
[assembly: AssemblyVersion("3.0.0.0")]
#else
[assembly: AssemblyTitle("推理刻度 · Codex 自动版")]
[assembly: AssemblyVersion("2.2.0.0")]
#endif
[assembly: AssemblyProduct("推理刻度")]

internal static class CodexLauncher
{
    private const string Title = "推理刻度 · Codex 自动版";
    private static readonly string Local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    private static string node, codex;

    private static ProcessStartInfo Hidden(string program, string args)
    {
        var info = new ProcessStartInfo(program, args) {
            UseShellExecute = false, CreateNoWindow = true,
            WindowStyle = ProcessWindowStyle.Hidden,
            WorkingDirectory = Environment.SystemDirectory,
            RedirectStandardOutput = true, StandardOutputEncoding = Encoding.UTF8
        };
        info.EnvironmentVariables.Remove("NODE_OPTIONS");
        info.EnvironmentVariables.Remove("NODE_PATH");
        return info;
    }

    private static void Stop(Process process)
    {
        try { if (!process.HasExited) process.Kill(); }
        catch (InvalidOperationException) { }
        catch (System.ComponentModel.Win32Exception) { }
    }

    // Use the registered Codex packages. Never search PATH or the selected project
    // for node.exe, codex.exe, PowerShell, or the browser.
    private static void Discover()
    {
        string shell = Path.Combine(Environment.SystemDirectory, @"WindowsPowerShell\v1.0\powershell.exe");
        string query = "-NoLogo -NonInteractive -NoProfile -Command \"" +
            "[Console]::OutputEncoding=[Text.Encoding]::UTF8; " +
            "Get-AppxPackage -Name OpenAI.Codex* | Sort-Object -Property Version -Descending | " +
            "ForEach-Object { $_.Name + '|' + $_.InstallLocation }\"";
        using (var ps = Process.Start(Hidden(shell, query)))
        {
            var output = ps.StandardOutput.ReadToEndAsync();
            if (!ps.WaitForExit(12000))
            {
                Stop(ps);
                throw new TimeoutException();
            }
            if (ps.ExitCode != 0 || !output.Wait(1500)) throw new InvalidOperationException();
            foreach (string row in output.Result.Split('\n'))
            {
                string[] fields = row.Trim().Split('|');
                if (fields.Length != 2 || !Regex.IsMatch(fields[1], @"^[a-zA-Z]:\\")) continue;
                if (node == null && fields[0].StartsWith("OpenAI.CodexPrimaryRuntime.", StringComparison.OrdinalIgnoreCase))
                {
                    string path = Path.Combine(fields[1], @"dependencies\node\bin\node.exe");
                    if (File.Exists(path)) node = path;
                }
                if (codex == null && fields[0] == "OpenAI.Codex")
                {
                    string path = Path.Combine(fields[1], @"app\resources\codex.exe");
                    if (File.Exists(path)) codex = path;
                }
            }
        }
    }

    private static string Extract(string resource="auto.cjs")
    {
        if (String.IsNullOrEmpty(Local)) throw new DirectoryNotFoundException();
        string dir = Path.Combine(Local, "ReasoningScale");
        Directory.CreateDirectory(dir);
        string dest = Path.Combine(dir, resource);
        string temp = Path.Combine(dir, Path.GetRandomFileName());
        try
        {
            using (Stream input = Assembly.GetExecutingAssembly().GetManifestResourceStream(resource))
            {
                if (input == null || input.Length == 0) throw new InvalidDataException();
                using (var output = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                    input.CopyTo(output);
            }
            // Both paths are on the same volume. A concurrent launch may have
            // created dest between the initial check and the attempted move.
            if (!File.Exists(dest))
            {
                try { File.Move(temp, dest); return dest; }
                catch (IOException) { if (!File.Exists(dest)) throw; }
            }
            File.Replace(temp, dest, null);
            return dest;
        }
        finally
        {
            if (File.Exists(temp)) File.Delete(temp);
        }
    }

#if NATIVE
    internal static string CodexPath { get {return codex;} }
    internal static ProcessStartInfo PrepareNative()
    {
        Discover();
        if (node == null || codex == null) throw new FileNotFoundException();
        var script=Extract("native.cjs");
        var start=Hidden(node, "\"" + script + "\" \"" + codex + "\"");
        start.WorkingDirectory=Path.GetDirectoryName(script);
        start.RedirectStandardInput=true;
        return start;
    }
#else
    // The .NET Framework folder picker lacks an editable address bar. Use the
    // Windows common item dialog and fall back on systems without that COM class.
    [ComImport, Guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7")]
    private class FileOpenDialog { }

    [ComImport, Guid("42F85136-DB7E-439C-85F1-E4075D135FC8"),
     InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IFileDialog
    {
        [PreserveSig] int Show(IntPtr owner);
        void SetFileTypes(uint count, IntPtr specs);
        void SetFileTypeIndex(uint index);
        void GetFileTypeIndex(out uint index);
        void Advise(IntPtr events, out uint cookie);
        void Unadvise(uint cookie);
        void SetOptions(uint options);
        void GetOptions(out uint options);
        void SetDefaultFolder(IShellItem folder);
        void SetFolder(IShellItem folder);
        void GetFolder(out IShellItem folder);
        void GetCurrentSelection(out IShellItem item);
        void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
        void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string name);
        void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
        void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
        void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
        void GetResult(out IShellItem item);
    }

    [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"),
     InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellItem
    {
        void BindToHandler(IntPtr context, ref Guid handler, ref Guid iid, out IntPtr result);
        void GetParent(out IShellItem parent);
        void GetDisplayName(uint format, [MarshalAs(UnmanagedType.LPWStr)] out string text);
    }

    private static string SelectProject()
    {
        Application.EnableVisualStyles();
        const uint PickFolders = 0x20, ForceFileSystem = 0x40, PathMustExist = 0x800,
                   NoChangeDir = 0x08, DontAddToRecent = 0x02000000, FileSystemPath = 0x80058000;
        const int Cancelled = unchecked((int)0x800704C7);
        IFileDialog dialog = null;
        IShellItem item = null;
        try
        {
            dialog = (IFileDialog)new FileOpenDialog();
            uint flags;
            dialog.GetOptions(out flags);
            dialog.SetOptions(flags | PickFolders | ForceFileSystem | PathMustExist | NoChangeDir | DontAddToRecent);
            dialog.SetTitle("选择本次 Codex 对话的项目文件夹");
            dialog.SetOkButtonLabel("选择此项目");
            int result = dialog.Show(IntPtr.Zero);
            if (result == Cancelled) return null;
            Marshal.ThrowExceptionForHR(result);
            dialog.GetResult(out item);
            string selected;
            item.GetDisplayName(FileSystemPath, out selected);
            return selected;
        }
        catch (COMException) { }
        catch (InvalidCastException) { }
        finally
        {
            if (item != null) Marshal.ReleaseComObject(item);
            if (dialog != null) Marshal.ReleaseComObject(dialog);
        }
        using (var picker = new FolderBrowserDialog())
        {
            picker.Description = "选择本次 Codex 对话的项目文件夹。";
            picker.ShowNewFolderButton = true;
            return picker.ShowDialog() == DialogResult.OK ? picker.SelectedPath : null;
        }
    }

    private static void WriteSelection(string path)
    {
        if (String.IsNullOrEmpty(path)) return;
        // Redirected WinExe handles can be pipes without an attached console.
        // Write UTF-8 bytes directly, without changing the system console encoding.
        byte[] bytes = new UTF8Encoding(false).GetBytes(path + Environment.NewLine);
        using (Stream pipe = Console.OpenStandardOutput()) pipe.Write(bytes, 0, bytes.Length);
    }

    private static string Quote(string path)
    {
        if (path.IndexOf('"') >= 0) throw new ArgumentException();
        string main = path.TrimEnd('\\');
        return "\"" + main + new string('\\', (path.Length - main.Length) * 2) + "\"";
    }

    private static bool IsLocalApp(string url)
    {
        if (String.IsNullOrEmpty(url)) return false;
        var match = Regex.Match(url, @"\Ahttp://127\.0\.0\.1:([1-9][0-9]{0,4})/#[a-zA-Z0-9_-]+\z");
        return match.Success && Int32.Parse(match.Groups[1].Value) <= 65535;
    }

    private static void Open(string script, string project)
    {
        string launcher = Assembly.GetExecutingAssembly().Location;
        var info = Hidden(node, Quote(script) + " " + Quote(codex) + " " + Quote(project) + " " + Quote(launcher));
        info.WorkingDirectory = Path.GetDirectoryName(script);
        using (var server = Process.Start(info))
        {
            try
            {
                var output = server.StandardOutput.ReadLineAsync();
                if (!output.Wait(15000) || !IsLocalApp(output.Result) || server.HasExited)
                    throw new InvalidOperationException();
                PopupRuntime.Run(output.Result, Path.GetDirectoryName(script), server);
                // On close the Node server handles its own shutdown and cleanup.
            }
            catch
            {
                Stop(server);
                throw;
            }
        }
    }

    [STAThread]
    private static int Main(string[] args)
    {
        bool check = args.Length == 1 && args[0] == "--check";
        bool pick = args.Length == 1 && args[0] == "--pick";
        int status = 2;
        string message = "请选择一个本机项目文件夹，或将一个项目文件夹拖到程序上。";
        try
        {
            if (pick)
            {
                WriteSelection(SelectProject());
                return 0;
            }
            string project = "-";
            if (!check && args.Length > 0)
            {
                if (args.Length > 1) throw new ArgumentException();
                project = Path.GetFullPath(args[0]);
                if (project.StartsWith(@"\\") || project == Path.GetPathRoot(project) || !Directory.Exists(project))
                    throw new DirectoryNotFoundException();
            }
            status = 3;
            message = "未找到完整的 Codex 桌面版和配套运行环境。请确认已安装并打开过 Windows 版 Codex。";
            Discover();
            if (node == null || codex == null) throw new FileNotFoundException();
            status = 4;
            message = "无法加载 Microsoft Edge WebView2 运行时，请确认系统已安装 WebView2，且用户目录可写。";
            PopupRuntime.Prepare(Path.Combine(Local, "ReasoningScale"));
            status = 5;
            message = "无法将自动版文件写入本机用户目录。请确认写入权限和剩余空间。";
            string script = Extract();
            if (check) return 0;
            status = 6;
            message = "未能启动本地服务或打开窗口。请确认项目文件夹可访问，并重新启动自动版。";
            Open(script, project);
            return 0;
        }
        catch (Exception)
        {
            if (!check && !pick) MessageBox.Show(message, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return status;
        }
    }
#endif
}
