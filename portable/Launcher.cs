using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

internal static class Launcher
{
    static bool HasResource(string name)
    {
        return Assembly.GetExecutingAssembly().GetManifestResourceInfo(name) != null;
    }

    static void Unpack(string resourceName, string destPath)
    {
        using (var input = Assembly.GetExecutingAssembly().GetManifestResourceStream(resourceName))
        using (var output = File.Create(destPath))
            input.CopyTo(output);
    }

    static void Run(string program, string args, string directory)
    {
        var info = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, program), args)
        {
            WorkingDirectory = directory, UseShellExecute = false, CreateNoWindow = true
        };
        using (var child = Process.Start(info))
        {
            child.WaitForExit();
            if (child.ExitCode != 0)
                throw new IOException(program + " failed with code " + child.ExitCode);
        }
    }

    static void PrepareWebView(string webViewDir)
    {
        if (File.Exists(Path.Combine(webViewDir, "msedgewebview2.exe"))) return;
        string stage = webViewDir + "-" + Guid.NewGuid().ToString("N");
        Directory.CreateDirectory(stage);
        try
        {
            string cabPath = Path.Combine(stage, "webview.cab");
            Unpack("webview.cab", cabPath);
            Run("expand.exe", "webview.cab -F:* -R .", stage);
            File.Delete(cabPath);
            string runtime = Directory.GetDirectories(stage, "Microsoft.WebView2.FixedVersionRuntime.*")[0];
            if (!File.Exists(Path.Combine(runtime, "msedgewebview2.exe")))
                throw new IOException("Incomplete WebView2 runtime.");
            if (Directory.Exists(webViewDir)) Directory.Delete(webViewDir, true);
            Directory.Move(runtime, webViewDir);
            // Windows 10 WebView2 sandbox processes need read and execute access.
            Run("icacls.exe", "\"" + webViewDir + "\" /grant *S-1-15-2-2:(OI)(CI)(RX) *S-1-15-2-1:(OI)(CI)(RX)", stage);
        }
        finally
        {
            if (Directory.Exists(stage)) Directory.Delete(stage, true);
        }
    }

    static void PrepareApp(string appDir, bool forceUpdate)
    {
        Directory.CreateDirectory(appDir);
        string appExe = Path.Combine(appDir, "KiraRS-app.exe");
        string loaderDll = Path.Combine(appDir, "WebView2Loader.dll");
        if (!forceUpdate && File.Exists(appExe) && File.Exists(loaderDll)) return;

        // Retry briefly in case the previous KiraRS-app.exe is still releasing its file lock
        for (int attempt = 0; attempt < 20; attempt++)
        {
            try
            {
                Unpack("KiraRS-app.exe", appExe);
                Unpack("WebView2Loader.dll", loaderDll);
                return;
            }
            catch (IOException)
            {
                if (attempt == 19) throw;
                Thread.Sleep(250);
            }
        }
    }

    [STAThread]
    static void Main(string[] args)
    {
        Application.EnableVisualStyles();
        bool forceUpdate = false;
        foreach (string a in args)
        {
            if (string.Equals(a, "--update", StringComparison.OrdinalIgnoreCase))
                forceUpdate = true;
        }

        string rootDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "KiraRS");
        string appDir = Path.Combine(rootDir, "app");
        string webViewDir = Path.Combine(rootDir, "WebView");
        bool bundledWebView = HasResource("webview.cab");

        try
        {
            Directory.CreateDirectory(rootDir);
            if (bundledWebView && !File.Exists(Path.Combine(webViewDir, "msedgewebview2.exe")))
            {
                using (var form = new Form { Text = "KiraRS", Width = 400, Height = 115,
                    StartPosition = FormStartPosition.CenterScreen, ControlBox = false,
                    FormBorderStyle = FormBorderStyle.FixedDialog })
                {
                    form.Controls.Add(new Label { Dock = DockStyle.Fill, TextAlign = System.Drawing.ContentAlignment.MiddleCenter,
                        Text = "Preparing KiraRS for first use. Please wait..." });
                    form.Controls.Add(new ProgressBar { Dock = DockStyle.Bottom, Style = ProgressBarStyle.Marquee });
                    form.Shown += async delegate {
                        try { await System.Threading.Tasks.Task.Run(() => PrepareWebView(webViewDir)); }
                        catch (Exception e) { form.Tag = e; }
                        form.Close();
                    };
                    form.ShowDialog();
                    if (form.Tag is Exception) throw (Exception)form.Tag;
                }
            }

            PrepareApp(appDir, forceUpdate);

            var info = new ProcessStartInfo(Path.Combine(appDir, "KiraRS-app.exe"))
                { WorkingDirectory = appDir, UseShellExecute = false };
            if (File.Exists(Path.Combine(webViewDir, "msedgewebview2.exe")))
                info.EnvironmentVariables["WEBVIEW2_BROWSER_EXECUTABLE_FOLDER"] = webViewDir;
            Process.Start(info);
        }
        catch (Exception e)
        {
            MessageBox.Show(e.Message, "KiraRS could not start", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}
