// Andromeda Shorts.exe: a small Windows app that runs Andromeda Shorts on this PC. It installs the
// packages the first time, finds (or installs) ffmpeg, keeps the Claude API key encrypted for this
// Windows user, starts the studio without a console window, shows its log, and opens it in the
// browser. Closing the window stops the studio.
//
// Built by windows\build.bat with the C# compiler that ships with Windows (.NET Framework 4), so it
// is written for C# 5 (no string interpolation, no ?. operator). windows/build.sh builds the same
// file with Mono's mcs. "Andromeda Shorts.exe --check" prints what it finds, without a window.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net.Sockets;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Andromeda Shorts")]
[assembly: AssemblyProduct("Andromeda Shorts")]
[assembly: AssemblyDescription("Makes cartoon history videos for YouTube Shorts and TikTok")]
[assembly: AssemblyVersion("1.5.0.0")]

namespace AndromedaShorts
{
    static class Program
    {
        public static string Root;   // the Andromeda Shorts folder (with package.json)
        public static bool IsWindows = Environment.OSVersion.Platform == PlatformID.Win32NT;

        [STAThread]
        static int Main(string[] args)
        {
            Root = FindRoot();
            bool check = Array.IndexOf(args, "--check") >= 0;
            if (Root == null)
            {
                const string msg = "Andromeda Shorts.exe must be in the Andromeda Shorts folder (next to package.json).";
                if (check) { Console.WriteLine(msg); return 1; }
                MessageBox.Show(msg, "Andromeda Shorts", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            }
            if (check) return Check();

            bool first;
            using (var mutex = new Mutex(true, "AndromedaShorts-" + StableHash(Root.ToLowerInvariant()), out first))
            {
                if (!first)
                {
                    // already open: just show the studio
                    Tools.OpenUrl("http://localhost:" + Settings.Load().Port);
                    return 0;
                }
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new MainForm());
            }
            return 0;
        }

        static string StableHash(string s)
        {
            uint h = 2166136261;
            foreach (char c in s) { h ^= c; h *= 16777619; }
            return h.ToString("x8");
        }

        static string FindRoot()
        {
            var dir = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
            foreach (var d in new[] { dir, Path.GetDirectoryName(dir), Path.Combine(dir, "Andromeda Shorts") })
            {
                if (d != null && File.Exists(Path.Combine(d, "package.json")) && File.Exists(Path.Combine(d, Path.Combine("src", "server.js")))) return d;
            }
            return null;
        }

        static int Check()
        {
            var s = Settings.Load();
            Console.WriteLine("Andromeda Shorts " + Tools.AppVersion() + " in " + Root);
            var node = Tools.FindNode();
            Console.WriteLine("Node.js: " + (node == null ? "not found" : Tools.NodeVersion(node) + " (" + node + ")"));
            Console.WriteLine("Packages: " + (Tools.NeedsInstall() ? "need installing (npm install)" : "installed"));
            var ff = Tools.FindFfmpeg(s.Ffmpeg);
            Console.WriteLine("ffmpeg: " + (ff ?? "not found"));
            Console.WriteLine("Claude API key: " + (s.ApiKey.Length > 0 ? "saved" : Environment.GetEnvironmentVariable("ANTHROPIC_API_KEY") != null ? "from ANTHROPIC_API_KEY" : "not set (only the ready-made scripts work)"));
            Console.WriteLine("Port: " + s.Port + (Tools.PortOpen(s.Port) ? " (in use)" : ""));
            return node == null ? 2 : 0;
        }
    }

    // Settings in data\launcher.ini. The API key is encrypted with Windows (DPAPI) for this user,
    // so the file is useless on another PC or account.
    class Settings
    {
        public int Port = 8093;
        public string ApiKey = "";
        public string Ffmpeg = "";
        public bool OpenBrowser = true;

        static string FilePath { get { return Path.Combine(Program.Root, Path.Combine("data", "launcher.ini")); } }

        public static Settings Load()
        {
            var s = new Settings();
            try
            {
                if (!File.Exists(FilePath)) return s;
                foreach (var raw in File.ReadAllLines(FilePath))
                {
                    int eq = raw.IndexOf('=');
                    if (eq <= 0) continue;
                    string k = raw.Substring(0, eq).Trim(), v = raw.Substring(eq + 1).Trim();
                    int n;
                    if (k == "port" && int.TryParse(v, out n) && n > 0 && n < 65536) s.Port = n;
                    else if (k == "ffmpeg") s.Ffmpeg = v;
                    else if (k == "openBrowser") s.OpenBrowser = v != "false";
                    else if (k == "apiKey") s.ApiKey = Unprotect(v);
                }
            }
            catch { }
            return s;
        }

        public void Save()
        {
            Directory.CreateDirectory(Path.GetDirectoryName(FilePath));
            var sb = new StringBuilder();
            sb.AppendLine("# Andromeda Shorts.exe settings. The API key is encrypted for this Windows user.");
            sb.AppendLine("port=" + Port);
            sb.AppendLine("ffmpeg=" + Ffmpeg);
            sb.AppendLine("openBrowser=" + (OpenBrowser ? "true" : "false"));
            if (ApiKey.Length > 0) sb.AppendLine("apiKey=" + Protect(ApiKey));
            File.WriteAllText(FilePath, sb.ToString());
        }

        static string Protect(string s)
        {
            return Convert.ToBase64String(ProtectedData.Protect(Encoding.UTF8.GetBytes(s), null, DataProtectionScope.CurrentUser));
        }

        static string Unprotect(string s)
        {
            try { return Encoding.UTF8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(s), null, DataProtectionScope.CurrentUser)); }
            catch { return ""; } // saved by another user or PC
        }
    }

    static class Tools
    {
        public static string AppVersion()
        {
            try
            {
                var m = Regex.Match(File.ReadAllText(Path.Combine(Program.Root, "package.json")), "\"version\"\\s*:\\s*\"([^\"]+)\"");
                return m.Success ? m.Groups[1].Value : "?";
            }
            catch { return "?"; }
        }

        static IEnumerable<string> OnPath(string exe)
        {
            var path = Environment.GetEnvironmentVariable("PATH") ?? "";
            foreach (var d in path.Split(Path.PathSeparator))
            {
                string f = null;
                try { if (d.Trim().Length > 0) f = Path.Combine(d.Trim().Trim('"'), exe); } catch { }
                if (f != null && File.Exists(f)) yield return f;
            }
        }

        public static string FindNode()
        {
            var custom = Environment.GetEnvironmentVariable("ANDROMEDA_NODE");
            if (!string.IsNullOrEmpty(custom) && File.Exists(custom)) return custom;
            foreach (var p in OnPath(Program.IsWindows ? "node.exe" : "node")) return p;
            foreach (var p in new[] {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"nodejs\node.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"nodejs\node.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Programs\nodejs\node.exe"),
            })
            {
                if (File.Exists(p)) return p;
            }
            return null;
        }

        public static string NodeVersion(string node)
        {
            var r = Run(node, "-v", null, 15000, null);
            return r.Code == 0 ? r.LastLine : "";
        }

        /// <summary>Node.js 20.10 or newer.</summary>
        public static bool NodeOk(string version)
        {
            var m = Regex.Match(version ?? "", @"v?(\d+)\.(\d+)");
            if (!m.Success) return false;
            int major = int.Parse(m.Groups[1].Value), minor = int.Parse(m.Groups[2].Value);
            return major > 20 || (major == 20 && minor >= 10);
        }

        /// <summary>No packages yet, or package-lock.json changed since they were installed (after an update).</summary>
        public static bool NeedsInstall()
        {
            var installed = Path.Combine(Program.Root, Path.Combine("node_modules", ".package-lock.json"));
            var lockFile = Path.Combine(Program.Root, "package-lock.json");
            if (!File.Exists(installed)) return true;
            if (!Directory.Exists(Path.Combine(Program.Root, Path.Combine("node_modules", Path.Combine("@resvg", "resvg-js"))))) return true;
            return File.Exists(lockFile) && File.GetLastWriteTimeUtc(lockFile) > File.GetLastWriteTimeUtc(installed).AddSeconds(2);
        }

        /// <summary>ffmpeg: the saved path, FFMPEG, PATH, or where winget and the usual ZIPs put it.</summary>
        public static string FindFfmpeg(string saved)
        {
            if (!string.IsNullOrEmpty(saved) && File.Exists(saved)) return saved;
            var env = Environment.GetEnvironmentVariable("FFMPEG");
            if (!string.IsNullOrEmpty(env) && File.Exists(env)) return env;
            string exe = Program.IsWindows ? "ffmpeg.exe" : "ffmpeg";
            foreach (var p in OnPath(exe)) return p;
            if (!Program.IsWindows) return null;
            var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var candidates = new List<string> {
                Path.Combine(local, @"Microsoft\WinGet\Links\ffmpeg.exe"),
                @"C:\ffmpeg\bin\ffmpeg.exe",
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"ffmpeg\bin\ffmpeg.exe"),
                Path.Combine(Program.Root, @"ffmpeg\bin\ffmpeg.exe"),
                Path.Combine(Program.Root, @"ffmpeg\ffmpeg.exe"),
            };
            foreach (var p in candidates) if (File.Exists(p)) return p;
            // winget installs Gyan.FFmpeg into a versioned folder
            try
            {
                var pkgs = Path.Combine(local, @"Microsoft\WinGet\Packages");
                if (Directory.Exists(pkgs))
                {
                    foreach (var d in Directory.GetDirectories(pkgs, "*FFmpeg*"))
                    {
                        foreach (var f in Directory.GetFiles(d, "ffmpeg.exe", SearchOption.AllDirectories)) return f;
                    }
                }
            }
            catch { }
            return null;
        }

        public static bool PortOpen(int port)
        {
            try
            {
                using (var c = new TcpClient())
                {
                    var ar = c.BeginConnect("127.0.0.1", port, null, null);
                    bool ok = ar.AsyncWaitHandle.WaitOne(400) && c.Connected;
                    if (ok) c.EndConnect(ar);
                    return ok;
                }
            }
            catch { return false; }
        }

        public static void OpenUrl(string url)
        {
            try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); } catch { }
        }

        public class RunResult
        {
            public int Code = -1;
            public string Output = "";
            public string LastLine
            {
                get
                {
                    var lines = Output.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
                    return lines.Length > 0 ? lines[lines.Length - 1].Trim() : "exit code " + Code;
                }
            }
        }

        /// <summary>Runs a program hidden and waits for it; each line of output also goes to log.</summary>
        public static RunResult Run(string file, string args, Action<string> log, int timeoutMs, string cwd)
        {
            var r = new RunResult();
            var sb = new StringBuilder();
            try
            {
                var psi = new ProcessStartInfo(file, args)
                {
                    WorkingDirectory = cwd ?? Program.Root, UseShellExecute = false, CreateNoWindow = true,
                    RedirectStandardOutput = true, RedirectStandardError = true,
                    StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8,
                };
                using (var p = new Process { StartInfo = psi })
                {
                    DataReceivedEventHandler h = (o, e) =>
                    {
                        if (e.Data == null) return;
                        lock (sb) sb.AppendLine(e.Data);
                        if (log != null) log("  " + e.Data);
                    };
                    p.OutputDataReceived += h;
                    p.ErrorDataReceived += h;
                    p.Start();
                    p.BeginOutputReadLine();
                    p.BeginErrorReadLine();
                    if (!p.WaitForExit(timeoutMs)) { KillTree(p); r.Output = "timed out"; return r; }
                    p.WaitForExit();
                    r.Code = p.ExitCode;
                }
            }
            catch (Exception e) { sb.AppendLine(e.Message); }
            r.Output = sb.ToString();
            return r;
        }

        /// <summary>Stops a process and everything it started (ffmpeg, the voice).</summary>
        public static void KillTree(Process p)
        {
            try
            {
                if (p.HasExited) return;
                if (Program.IsWindows)
                {
                    var k = Process.Start(new ProcessStartInfo("taskkill", "/PID " + p.Id + " /T /F") { UseShellExecute = false, CreateNoWindow = true });
                    if (k != null) k.WaitForExit(10000);
                }
                if (!p.HasExited) p.Kill();
            }
            catch { }
        }
    }

    enum State { Checking, Installing, Stopped, Starting, Running, External, Failed }

    class MainForm : Form
    {
        static readonly Color Ink = Color.FromArgb(29, 29, 31);
        static readonly Color Paper = Color.FromArgb(255, 248, 230);
        static readonly Color Gold = Color.FromArgb(255, 210, 63);
        static readonly Color Muted = Color.FromArgb(110, 104, 92);

        Settings settings = Settings.Load();
        State state = State.Checking;
        Process server;
        bool stopping, openedOnce, closing;
        string node, ffmpeg;

        readonly Label statusLabel = new Label();
        readonly Label detailLabel = new Label();
        readonly Button openBtn, startBtn, videosBtn, settingsBtn, ffmpegBtn;
        readonly TextBox logBox = new TextBox();

        public MainForm()
        {
            Text = "Andromeda Shorts";
            Font = new Font("Segoe UI", 9.5f);
            BackColor = Paper;
            ClientSize = new Size(760, 520);
            MinimumSize = new Size(620, 420);
            StartPosition = FormStartPosition.CenterScreen;
            try { Icon = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location); } catch { }

            var header = new Panel { Dock = DockStyle.Top, Height = 78, BackColor = Ink };
            var title = new Label { Text = "Andromeda Shorts", ForeColor = Gold, Font = new Font("Segoe UI", 18f, FontStyle.Bold), AutoSize = true, Location = new Point(18, 10) };
            var sub = new Label { Text = "Cartoon history videos for YouTube Shorts and TikTok  ·  version " + Tools.AppVersion(), ForeColor = Color.FromArgb(220, 214, 200), AutoSize = true, Location = new Point(21, 48) };
            header.Controls.Add(title);
            header.Controls.Add(sub);

            var body = new Panel { Dock = DockStyle.Top, Height = 132, Padding = new Padding(18, 12, 18, 6) };
            statusLabel.SetBounds(18, 10, 700, 26);
            statusLabel.Font = new Font("Segoe UI", 12f, FontStyle.Bold);
            statusLabel.ForeColor = Ink;
            detailLabel.SetBounds(18, 38, 720, 38);
            detailLabel.ForeColor = Muted;
            detailLabel.Anchor = AnchorStyles.Left | AnchorStyles.Top | AnchorStyles.Right;
            body.Controls.Add(statusLabel);
            body.Controls.Add(detailLabel);

            openBtn = MakeButton("Open the studio", true);
            startBtn = MakeButton("Stop", false);
            videosBtn = MakeButton("Videos folder", false);
            settingsBtn = MakeButton("Settings", false);
            ffmpegBtn = MakeButton("Install ffmpeg", false);
            int x = 18;
            foreach (var b in new[] { openBtn, startBtn, videosBtn, settingsBtn, ffmpegBtn })
            {
                b.Location = new Point(x, 84);
                body.Controls.Add(b);
                x += b.Width + 8;
            }
            ffmpegBtn.Visible = false;
            openBtn.Click += delegate { Tools.OpenUrl(Url); };
            startBtn.Click += delegate { if (server != null) StopServer(); else Begin(); };
            videosBtn.Click += delegate
            {
                var dir = Path.Combine(Program.Root, "output");
                Directory.CreateDirectory(dir);
                try { Process.Start(new ProcessStartInfo(dir) { UseShellExecute = true }); } catch { }
            };
            settingsBtn.Click += delegate { ShowSettings(); };
            ffmpegBtn.Click += delegate { InstallFfmpeg(); };

            var logLabel = new Label { Text = "Log", Dock = DockStyle.Top, Height = 20, ForeColor = Muted, Padding = new Padding(18, 2, 0, 0) };
            logBox.Multiline = true;
            logBox.ReadOnly = true;
            logBox.ScrollBars = ScrollBars.Vertical;
            logBox.Font = new Font("Consolas", 9f);
            logBox.BackColor = Color.White;
            logBox.Dock = DockStyle.Fill;
            var logWrap = new Panel { Dock = DockStyle.Fill, Padding = new Padding(18, 0, 18, 10) };
            logWrap.Controls.Add(logBox);

            var footer = new Panel { Dock = DockStyle.Bottom, Height = 30, Padding = new Padding(18, 0, 18, 6) };
            var shortcut = new LinkLabel { Text = "Put Andromeda Shorts on the desktop and in the Start menu", AutoSize = true, Location = new Point(18, 4), LinkColor = Color.FromArgb(40, 90, 170) };
            shortcut.LinkClicked += delegate { MakeShortcuts(); };
            footer.Controls.Add(shortcut);

            Controls.Add(logWrap);
            Controls.Add(logLabel);
            Controls.Add(footer);
            Controls.Add(body);
            Controls.Add(header);

            Shown += delegate { Begin(); };
            FormClosing += OnClosing;
            SetState(State.Checking, "Getting ready…", "");
        }

        string Url { get { return "http://localhost:" + settings.Port; } }

        Button MakeButton(string text, bool primary)
        {
            var b = new Button { Text = text, AutoSize = true, Height = 32, Padding = new Padding(10, 0, 10, 0), FlatStyle = FlatStyle.Flat, Cursor = Cursors.Hand };
            b.FlatAppearance.BorderColor = Ink;
            b.BackColor = primary ? Gold : Color.White;
            b.ForeColor = Ink;
            if (primary) b.Font = new Font(Font, FontStyle.Bold);
            b.Width = TextRenderer.MeasureText(text, b.Font).Width + 30;
            return b;
        }

        void Log(string line)
        {
            if (closing) return;
            if (InvokeRequired) { try { BeginInvoke(new Action<string>(Log), line); } catch { } return; }
            if (logBox.TextLength > 200000) logBox.Text = logBox.Text.Substring(100000);
            logBox.AppendText(DateTime.Now.ToString("HH:mm:ss") + "  " + line + Environment.NewLine);
        }

        void SetState(State s, string status, string detail)
        {
            if (InvokeRequired) { BeginInvoke(new Action(delegate { SetState(s, status, detail); })); return; }
            state = s;
            statusLabel.Text = status;
            detailLabel.Text = detail;
            statusLabel.ForeColor = s == State.Failed ? Color.FromArgb(179, 52, 43) : s == State.Running || s == State.External ? Color.FromArgb(32, 120, 60) : Ink;
            openBtn.Enabled = s == State.Running || s == State.External;
            startBtn.Enabled = s == State.Running || s == State.Stopped || s == State.Failed;
            startBtn.Text = s == State.Running ? "Stop" : "Start";
            settingsBtn.Enabled = s != State.Installing;
            ffmpegBtn.Visible = ffmpeg == null && s != State.Installing && s != State.Checking;
        }

        // ---------- getting ready and starting ----------

        void Begin()
        {
            SetState(State.Checking, "Getting ready…", "Checking Node.js, the packages and ffmpeg.");
            new Thread(Prepare) { IsBackground = true }.Start();
        }

        void Prepare()
        {
            node = Tools.FindNode();
            if (node == null)
            {
                Log("Node.js wasn't found.");
                SetState(State.Failed, "Node.js is needed", "Install Node.js LTS (20 or newer) from nodejs.org, then press Start. Opening the download page…");
                Tools.OpenUrl("https://nodejs.org/en/download");
                return;
            }
            var version = Tools.NodeVersion(node);
            Log("Node.js " + version + ": " + node);
            if (!Tools.NodeOk(version))
            {
                SetState(State.Failed, "Node.js is too old", "This is Node.js " + version + "; Andromeda Shorts needs 20.10 or newer. Install the LTS from nodejs.org, then press Start.");
                Tools.OpenUrl("https://nodejs.org/en/download");
                return;
            }
            if (Tools.NeedsInstall())
            {
                SetState(State.Installing, "Installing the packages…", "The first time (and after an update) this downloads what Andromeda Shorts needs. About a minute.");
                Log("Installing the packages (npm install)…");
                var npm = Path.Combine(Path.GetDirectoryName(node), "npm.cmd");
                Tools.RunResult r;
                if (Program.IsWindows)
                    r = Tools.Run("cmd.exe", "/d /s /c \"\"" + (File.Exists(npm) ? npm : "npm") + "\" install --omit=dev --no-audit --no-fund\"", Log, 900000, Program.Root);
                else
                    r = Tools.Run("npm", "install --omit=dev --no-audit --no-fund", Log, 900000, Program.Root);
                if (r.Code != 0)
                {
                    SetState(State.Failed, "Installing the packages failed", "Check your internet connection and the log, then press Start. (" + r.LastLine + ")");
                    return;
                }
                // npm leaves its marker alone when nothing changed: stamp it, so the next start doesn't install again
                try { File.SetLastWriteTimeUtc(Path.Combine(Program.Root, Path.Combine("node_modules", ".package-lock.json")), DateTime.UtcNow); } catch { }
                Log("Packages installed.");
            }
            ffmpeg = Tools.FindFfmpeg(settings.Ffmpeg);
            if (ffmpeg != null) Log("ffmpeg: " + ffmpeg);
            else Log("ffmpeg wasn't found. It's needed to make videos: press Install ffmpeg, or set its path in Settings.");
            StartServer();
        }

        void StartServer()
        {
            if (Tools.PortOpen(settings.Port))
            {
                Log("Something is already answering on port " + settings.Port + ".");
                SetState(State.External, "Already running", "Andromeda Shorts (or something else) is already using port " + settings.Port + ". Open the studio, or change the port in Settings.");
                if (settings.OpenBrowser && !openedOnce) { openedOnce = true; Tools.OpenUrl(Url); }
                return;
            }
            SetState(State.Starting, "Starting…", "");
            try
            {
                var psi = new ProcessStartInfo(node, "src/server.js")
                {
                    WorkingDirectory = Program.Root, UseShellExecute = false, CreateNoWindow = true,
                    RedirectStandardOutput = true, RedirectStandardError = true,
                    StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8,
                };
                psi.EnvironmentVariables["PORT"] = settings.Port.ToString();
                psi.EnvironmentVariables["HOST"] = "127.0.0.1"; // this PC only
                if (settings.ApiKey.Length > 0) psi.EnvironmentVariables["ANTHROPIC_API_KEY"] = settings.ApiKey;
                if (ffmpeg != null) psi.EnvironmentVariables["FFMPEG"] = ffmpeg;
                var p = new Process { StartInfo = psi, EnableRaisingEvents = true };
                DataReceivedEventHandler h = (o, e) =>
                {
                    if (e.Data == null) return;
                    Log(e.Data);
                    if (e.Data.Contains("open http")) OnListening();
                };
                p.OutputDataReceived += h;
                p.ErrorDataReceived += h;
                p.Exited += delegate { OnExited(p); };
                stopping = false;
                p.Start();
                p.BeginOutputReadLine();
                p.BeginErrorReadLine();
                server = p;
            }
            catch (Exception e)
            {
                Log("Couldn't start: " + e.Message);
                SetState(State.Failed, "Couldn't start", e.Message);
            }
        }

        void OnListening()
        {
            string key = settings.ApiKey.Length > 0 || Environment.GetEnvironmentVariable("ANTHROPIC_API_KEY") != null
                ? "Claude writes new scripts from your topics."
                : "No Claude API key yet: the ready-made scripts work; add a key in Settings to make videos from any topic.";
            SetState(State.Running, "Running at " + Url, (ffmpeg == null ? "ffmpeg is missing, so videos can't be made yet. " : "") + key);
            if (settings.OpenBrowser && !openedOnce) { openedOnce = true; Tools.OpenUrl(Url); }
        }

        void OnExited(Process p)
        {
            int code = -1;
            try { code = p.ExitCode; } catch { }
            if (server == p) server = null;
            if (closing) return;
            if (stopping) { Log("Stopped."); SetState(State.Stopped, "Stopped", "Press Start to run it again."); return; }
            Log("Andromeda Shorts stopped by itself (exit code " + code + ").");
            SetState(State.Failed, "Stopped unexpectedly", "See the log for why, then press Start.");
        }

        void StopServer()
        {
            var p = server;
            if (p == null) return;
            stopping = true;
            Log("Stopping…");
            Tools.KillTree(p);
        }

        void OnClosing(object sender, FormClosingEventArgs e)
        {
            if (server != null && e.CloseReason == CloseReason.UserClosing)
            {
                var a = MessageBox.Show(this, "Close Andromeda Shorts? The studio stops, and any video being made is cancelled.", "Andromeda Shorts", MessageBoxButtons.OKCancel, MessageBoxIcon.Question);
                if (a != DialogResult.OK) { e.Cancel = true; return; }
            }
            closing = true;
            stopping = true;
            if (server != null) Tools.KillTree(server);
        }

        // ---------- ffmpeg, settings, shortcuts ----------

        void InstallFfmpeg()
        {
            if (!Program.IsWindows) return;
            ffmpegBtn.Enabled = false;
            Log("Installing ffmpeg with winget (Gyan.FFmpeg)…");
            new Thread(delegate ()
            {
                var r = Tools.Run("winget", "install --id Gyan.FFmpeg -e --accept-source-agreements --accept-package-agreements --disable-interactivity", Log, 900000, null);
                var found = Tools.FindFfmpeg(settings.Ffmpeg);
                BeginInvoke(new Action(delegate
                {
                    ffmpegBtn.Enabled = true;
                    if (found == null)
                    {
                        Log(r.Code == -1 ? "winget isn't available on this PC." : "ffmpeg still wasn't found (" + r.LastLine + ").");
                        Log("Download ffmpeg from https://www.gyan.dev/ffmpeg/builds/ (the \"essentials\" ZIP), unzip it, and pick bin\\ffmpeg.exe in Settings.");
                        Tools.OpenUrl("https://www.gyan.dev/ffmpeg/builds/");
                        return;
                    }
                    ffmpeg = found;
                    settings.Ffmpeg = found;
                    settings.Save();
                    Log("ffmpeg: " + found);
                    Restart();
                }));
            }) { IsBackground = true }.Start();
        }

        void Restart()
        {
            if (server == null) { Begin(); return; }
            var p = server;
            StopServer();
            new Thread(delegate ()
            {
                try { p.WaitForExit(15000); } catch { }
                for (int i = 0; i < 20 && Tools.PortOpen(settings.Port); i++) Thread.Sleep(250);
                BeginInvoke(new Action(Begin));
            }) { IsBackground = true }.Start();
        }

        void ShowSettings()
        {
            using (var f = new Form())
            {
                f.Text = "Settings";
                f.Font = Font;
                f.BackColor = Paper;
                f.FormBorderStyle = FormBorderStyle.FixedDialog;
                f.MaximizeBox = f.MinimizeBox = false;
                f.StartPosition = FormStartPosition.CenterParent;
                f.ClientSize = new Size(560, 300);

                var keyLbl = new Label { Text = "Claude API key (to write scripts from any topic)", AutoSize = true, Location = new Point(16, 16) };
                var key = new TextBox { Location = new Point(16, 38), Width = 420, UseSystemPasswordChar = true, Text = settings.ApiKey };
                var get = new LinkLabel { Text = "Get a key", AutoSize = true, Location = new Point(446, 41) };
                get.LinkClicked += delegate { Tools.OpenUrl("https://console.anthropic.com/settings/keys"); };
                var keyNote = new Label { Text = "Kept on this PC, encrypted for your Windows account. Leave empty to use only the ready-made scripts.", AutoSize = false, Location = new Point(16, 64), Size = new Size(528, 34), ForeColor = Muted };

                var ffLbl = new Label { Text = "ffmpeg.exe (empty: find it by itself)", AutoSize = true, Location = new Point(16, 106) };
                var ff = new TextBox { Location = new Point(16, 128), Width = 420, Text = settings.Ffmpeg };
                var browse = new Button { Text = "Browse…", Location = new Point(446, 126), Width = 96, Height = 26 };
                browse.Click += delegate
                {
                    using (var d = new OpenFileDialog { Filter = "ffmpeg.exe|ffmpeg.exe|Programs|*.exe", Title = "Find ffmpeg.exe" })
                        if (d.ShowDialog(f) == DialogResult.OK) ff.Text = d.FileName;
                };

                var portLbl = new Label { Text = "Port", AutoSize = true, Location = new Point(16, 168) };
                var port = new NumericUpDown { Location = new Point(16, 190), Width = 100, Minimum = 1024, Maximum = 65535, Value = settings.Port };
                var open = new CheckBox { Text = "Open the studio in my browser when it starts", AutoSize = true, Location = new Point(140, 192), Checked = settings.OpenBrowser };

                var ok = new Button { Text = "Save", DialogResult = DialogResult.OK, Location = new Point(366, 252), Width = 86, Height = 30 };
                var cancel = new Button { Text = "Cancel", DialogResult = DialogResult.Cancel, Location = new Point(458, 252), Width = 86, Height = 30 };
                f.AcceptButton = ok;
                f.CancelButton = cancel;
                f.Controls.AddRange(new Control[] { keyLbl, key, get, keyNote, ffLbl, ff, browse, portLbl, port, open, ok, cancel });
                if (f.ShowDialog(this) != DialogResult.OK) return;

                string newKey = key.Text.Trim(), newFf = ff.Text.Trim().Trim('"');
                if (newFf.Length > 0 && !File.Exists(newFf)) { MessageBox.Show(this, "That ffmpeg.exe doesn't exist.", "Settings"); return; }
                bool restart = newKey != settings.ApiKey || newFf != settings.Ffmpeg || (int)port.Value != settings.Port;
                var oldPort = settings.Port;
                settings.ApiKey = newKey;
                settings.Ffmpeg = newFf;
                settings.OpenBrowser = open.Checked;
                settings.Port = (int)port.Value;
                settings.Save();
                Log("Settings saved.");
                if (restart && (server != null || state == State.Stopped || state == State.Failed || state == State.External))
                {
                    if (oldPort != settings.Port) openedOnce = false;
                    Restart();
                }
            }
        }

        void MakeShortcuts()
        {
            if (!Program.IsWindows) return;
            var exe = Assembly.GetExecutingAssembly().Location.Replace("'", "''");
            var dir = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location).Replace("'", "''");
            var ps = "$w = New-Object -ComObject WScript.Shell; foreach ($d in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) { " +
                     "$l = $w.CreateShortcut((Join-Path $d 'Andromeda Shorts.lnk')); $l.TargetPath = '" + exe + "'; $l.WorkingDirectory = '" + dir + "'; " +
                     "$l.Description = 'Make cartoon history videos for YouTube Shorts and TikTok'; $l.Save() }";
            var r = Tools.Run("powershell", "-NoProfile -ExecutionPolicy Bypass -Command \"" + ps.Replace("\"", "\\\"") + "\"", null, 30000, null);
            if (r.Code == 0) { Log("Added Andromeda Shorts to the desktop and the Start menu."); MessageBox.Show(this, "Andromeda Shorts is on your desktop and in the Start menu.", "Andromeda Shorts"); }
            else Log("Couldn't make the shortcuts: " + r.LastLine);
        }
    }
}
