using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

internal static class Launcher
{
    static void Unpack(string name, string directory)
    {
        using (var input = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        using (var output = File.Create(Path.Combine(directory, name)))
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

    static void Prepare(string folder)
    {
        if (Directory.Exists(folder)) return;
        string stage = folder + "-" + Guid.NewGuid().ToString("N");
        Directory.CreateDirectory(stage);
        try
        {
            Unpack("account.exe", stage);
            Unpack("WebView2Loader.dll", stage);
            Unpack("webview.cab", stage);
            Run("expand.exe", "webview.cab -F:* -R .", stage);
            File.Delete(Path.Combine(stage, "webview.cab"));
            string runtime = Directory.GetDirectories(stage, "Microsoft.WebView2.FixedVersionRuntime.*")[0];
            if (!File.Exists(Path.Combine(runtime, "msedgewebview2.exe")))
                throw new IOException("Incomplete WebView2 runtime.");
            Directory.Move(runtime, Path.Combine(stage, "WebView"));
            // Windows 10 WebView2 sandbox processes need read and execute access.
            Run("icacls.exe", "WebView /grant *S-1-15-2-2:(OI)(CI)(RX) *S-1-15-2-1:(OI)(CI)(RX)", stage);
            try { Directory.Move(stage, folder); }
            catch (IOException) { if (!Directory.Exists(folder)) throw; }
        }
        finally
        {
            if (Directory.Exists(stage)) Directory.Delete(stage, true);
        }
    }

    [STAThread]
    static void Main()
    {
        Application.EnableVisualStyles();
        string folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "AccountPortable", Assembly.GetExecutingAssembly().ManifestModule.ModuleVersionId.ToString("N"));
        try
        {
            if (!Directory.Exists(folder))
            {
                using (var form = new Form { Text = "KiraRS", Width = 400, Height = 115,
                    StartPosition = FormStartPosition.CenterScreen, ControlBox = false,
                    FormBorderStyle = FormBorderStyle.FixedDialog })
                {
                    form.Controls.Add(new Label { Dock = DockStyle.Fill, TextAlign = System.Drawing.ContentAlignment.MiddleCenter,
                        Text = "Preparing KiraRS for first use. Please wait..." });
                    form.Controls.Add(new ProgressBar { Dock = DockStyle.Bottom, Style = ProgressBarStyle.Marquee });
                    form.Shown += async delegate {
                        try { await System.Threading.Tasks.Task.Run(() => Prepare(folder)); }
                        catch (Exception e) { form.Tag = e; }
                        form.Close();
                    };
                    form.ShowDialog();
                    if (form.Tag is Exception) throw (Exception)form.Tag;
                }
            }
            var info = new ProcessStartInfo(Path.Combine(folder, "account.exe"))
                { WorkingDirectory = folder, UseShellExecute = false };
            info.EnvironmentVariables["WEBVIEW2_BROWSER_EXECUTABLE_FOLDER"] = Path.Combine(folder, "WebView");
            Process.Start(info);
        }
        catch (Exception e)
        {
            MessageBox.Show(e.Message, "KiraRS could not start", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}
