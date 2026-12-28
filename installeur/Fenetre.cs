// Fenêtre de LoL Coach : affiche l'interface locale avec WebView2, sans navigateur. Installée dans app\moteur\fenetre.
// Usage : "LoL Coach.exe" <port>. Code de sortie 3 : WebView2 indisponible, server.js ouvre alors un navigateur.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("LoL Coach")]
[assembly: AssemblyProduct("LoL Coach")]
[assembly: AssemblyVersion("1.1.0.0")]

static class Programme
{
    [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int pid);

    [STAThread]
    static int Main(string[] args)
    {
        int port; if (args.Length == 0 || !int.TryParse(args[0], out port)) port = 5177;
        bool premier;
        // Une seule fenêtre par application : la deuxième ouverture ramène la première devant.
        using (var montrer = new EventWaitHandle(false, EventResetMode.AutoReset, "LoLCoach.Fenetre." + port, out premier))
        {
            if (!premier) { AllowSetForegroundWindow(-1); montrer.Set(); return 0; }
            Application.EnableVisualStyles();
            var f = new Fenetre(port);
            var creee = f.Handle; // nécessaire avant le premier BeginInvoke
            var attente = new Thread(delegate () { while (true) { montrer.WaitOne(); try { f.BeginInvoke((Action)f.Montrer); } catch { return; } } });
            attente.IsBackground = true; attente.Start();
            Application.Run(f);
            return 0;
        }
    }
}

class Fenetre : Form
{
    readonly int port; readonly string adresse; readonly string cache;
    readonly WebView2 vue = new WebView2();
    readonly Label message = new Label();
    readonly System.Windows.Forms.Timer essai = new System.Windows.Forms.Timer { Interval = 1000 };

    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int attribut, ref int valeur, int taille);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);

    public Fenetre(int p)
    {
        port = p; adresse = "http://127.0.0.1:" + p + "/";
        cache = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "LoL Coach", "fenetre-" + p);
        var fond = Color.FromArgb(0x17, 0x15, 0x1f);
        Text = "LoL Coach"; Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); BackColor = fond;
        using (var g = CreateGraphics()) { float z = g.DpiX / 96f; Size = new Size((int)(1180 * z), (int)(860 * z)); MinimumSize = new Size((int)(420 * z), (int)(420 * z)); }
        var ecran = Screen.PrimaryScreen.WorkingArea; Size = new Size(Math.Min(Width, ecran.Width), Math.Min(Height, ecran.Height));
        StartPosition = FormStartPosition.CenterScreen; Replacer();
        message.Dock = DockStyle.Fill; message.TextAlign = ContentAlignment.MiddleCenter; message.ForeColor = Color.FromArgb(0xae, 0xa7, 0xbe); message.Font = new Font("Segoe UI", 12); message.Text = "Démarrage de LoL Coach…";
        vue.Dock = DockStyle.Fill; vue.DefaultBackgroundColor = fond; vue.Visible = false;
        Controls.Add(vue); Controls.Add(message);
        essai.Tick += delegate { essai.Stop(); Charger(); };
        Load += delegate { Preparer(); };
        FormClosing += delegate { Retenir(); };
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e); int oui = 1; try { DwmSetWindowAttribute(Handle, 20, ref oui, 4); } catch { } // barre de titre sombre
    }

    public void Montrer() { if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal; Activate(); SetForegroundWindow(Handle); }

    async void Preparer()
    {
        try
        {
            // WebView2 peut rester bloqué sans signaler d'erreur : au-delà de ce délai, on passe au navigateur.
            var pret = Ouvrir();
            if (await Task.WhenAny(pret, Task.Delay(20000)) != pret) throw new TimeoutException("WebView2 ne répond pas.");
            await pret;
        }
        catch (Exception e)
        {
            if (IsDisposed) return;
            Console.Error.WriteLine(e.Message); Environment.Exit(3);
        }
        var c = vue.CoreWebView2; var s = c.Settings;
        s.AreDevToolsEnabled = false; s.AreDefaultContextMenusEnabled = false; s.IsStatusBarEnabled = false; s.AreBrowserAcceleratorKeysEnabled = false;
        s.IsPasswordAutosaveEnabled = false; s.IsGeneralAutofillEnabled = false; s.AreHostObjectsAllowed = false;
        // La fenêtre ne montre que l'interface locale : tout autre lien s'ouvre dans le navigateur habituel.
        c.NewWindowRequested += delegate (object o, CoreWebView2NewWindowRequestedEventArgs a) { a.Handled = true; Dehors(a.Uri); };
        c.NavigationStarting += delegate (object o, CoreWebView2NavigationStartingEventArgs a) { if (!a.Uri.StartsWith(adresse, StringComparison.Ordinal)) { a.Cancel = true; if (a.IsUserInitiated) Dehors(a.Uri); } };
        c.PermissionRequested += delegate (object o, CoreWebView2PermissionRequestedEventArgs a) { a.State = CoreWebView2PermissionState.Deny; };
        c.NavigationCompleted += delegate (object o, CoreWebView2NavigationCompletedEventArgs a) { if (a.IsSuccess) { vue.Visible = true; message.Visible = false; } else Attendre(); };
        c.ProcessFailed += delegate { Attendre(); };
        c.WebMessageReceived += delegate (object o, CoreWebView2WebMessageReceivedEventArgs a) { if (a.Source.StartsWith(adresse, StringComparison.Ordinal) && a.WebMessageAsJson == "\"fermer\"") Close(); };
        // Fenêtre épinglée à la barre des tâches et ouverte seule : elle lance l'application.
        if (!Repond()) Lancer();
        Charger();
    }
    async Task Ouvrir() { var env = await CoreWebView2Environment.CreateAsync(null, cache); await vue.EnsureCoreWebView2Async(env); }
    void Charger() { try { vue.CoreWebView2.Navigate(adresse); } catch { Attendre(); } }
    void Attendre() { if (IsDisposed) return; vue.Visible = false; message.Visible = true; essai.Start(); }

    bool Repond() { try { using (var t = new TcpClient()) return t.ConnectAsync("127.0.0.1", port).Wait(1500); } catch { return false; } }
    void Lancer()
    {
        string exe = Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, @"..\..\..\LoL Coach.exe"));
        try { if (File.Exists(exe)) Process.Start(new ProcessStartInfo(exe, "--no-open") { UseShellExecute = false }); } catch { }
    }
    static void Dehors(string lien)
    {
        Uri u; if (Uri.TryCreate(lien, UriKind.Absolute, out u) && u.Scheme == "https") try { Process.Start(new ProcessStartInfo(u.AbsoluteUri) { UseShellExecute = true }); } catch { }
    }

    // ---------- place et taille d'une ouverture à l'autre ----------
    string Fichier { get { return Path.Combine(cache, "place.txt"); } }
    void Replacer()
    {
        try
        {
            string[] v = File.ReadAllText(Fichier).Split(' ');
            var r = new Rectangle(int.Parse(v[0]), int.Parse(v[1]), int.Parse(v[2]), int.Parse(v[3]));
            // Écran débranché depuis : la barre de titre doit rester atteignable.
            bool visible = false; foreach (Screen e in Screen.AllScreens) { var t = Rectangle.Intersect(e.WorkingArea, new Rectangle(r.X, r.Y, r.Width, 40)); if (t.Width > 120 && t.Height > 20) visible = true; }
            if (visible) { StartPosition = FormStartPosition.Manual; Bounds = r; }
            if (v[4] == "1") WindowState = FormWindowState.Maximized;
        }
        catch { }
    }
    void Retenir()
    {
        try
        {
            var r = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds; Directory.CreateDirectory(cache);
            File.WriteAllText(Fichier, string.Join(" ", r.X, r.Y, r.Width, r.Height, WindowState == FormWindowState.Maximized ? 1 : 0));
        }
        catch { }
    }
}
