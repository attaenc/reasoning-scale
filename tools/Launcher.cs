using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("推理刻度")]
[assembly: AssemblyProduct("推理刻度")]
[assembly: AssemblyVersion("1.0.0.0")]

internal static class Launcher
{
    // A stable path keeps this local page's browser storage across upgrades.
    private static string Extract(string local)
    {
        string dir = Path.Combine(local, "ReasoningScale");
        Directory.CreateDirectory(dir);
        string page = Path.Combine(dir, "index.html");
        string temp = Path.Combine(dir, Path.GetRandomFileName());
        try
        {
            using (Stream input = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.html"))
            {
                if (input == null || input.Length == 0) throw new InvalidDataException();
                using (FileStream output = new FileStream(temp, FileMode.CreateNew, FileAccess.Write))
                    input.CopyTo(output);
            }
            if (File.Exists(page)) File.Replace(temp, page, null);
            else File.Move(temp, page);
        }
        finally
        {
            if (File.Exists(temp)) File.Delete(temp);
        }
        return page;
    }

    private static void Open(string page)
    {
        foreach (var baseFolder in new[] {
            Environment.SpecialFolder.ProgramFilesX86,
            Environment.SpecialFolder.ProgramFiles,
            Environment.SpecialFolder.LocalApplicationData
        })
        {
            string dir = Environment.GetFolderPath(baseFolder);
            if (String.IsNullOrEmpty(dir)) continue;
            string edge = Path.Combine(dir, "Microsoft", "Edge", "Application", "msedge.exe");
            if (!File.Exists(edge)) continue;
            try
            {
                string args = "--app=\"" + new Uri(page).AbsoluteUri + "\"";
                Process.Start(new ProcessStartInfo(edge, args) { UseShellExecute = false });
                return;
            }
            catch (Win32Exception) { /* Try another installation or the file association. */ }
        }
        Process.Start(new ProcessStartInfo(page) { UseShellExecute = true, Verb = "open" });
    }

    [STAThread]
    private static int Main()
    {
        string page = null;
        try
        {
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (String.IsNullOrEmpty(local)) throw new DirectoryNotFoundException();
            page = Extract(local);
            Open(page);
            return 0;
        }
        catch (Exception)
        {
            string message = page == null
                ? "无法写入本地页面。请检查用户目录的写入权限和剩余空间，或直接打开推理刻度.html。"
                : "无法启动浏览器，请将以下文件拖入浏览器打开。\n\n" + page;
            MessageBox.Show(message, "推理刻度", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}
