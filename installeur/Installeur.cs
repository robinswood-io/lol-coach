// Installateur de LoL Coach, sans droits administrateur. Le paquet complet (zip) est inclus dans ce programme.
// Les données déjà présentes (app\data) ne sont jamais remplacées. Options pour les essais : /silencieux /dossier= /raccourcis= /demarrage
using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("Installation de LoL Coach")]
[assembly: AssemblyProduct("LoL Coach")]
[assembly: AssemblyVersion("1.1.0.0")]

static class Programme
{
    [STAThread]
    static int Main(string[] args)
    {
        string dossier = null; bool muet = false, auto = false;
        foreach (string a in args)
        {
            if (a == "/silencieux") muet = true; else if (a == "/demarrage") auto = true;
            else if (a.StartsWith("/dossier=")) dossier = a.Substring(9); else if (a.StartsWith("/raccourcis=")) Commun.Raccourcis = a.Substring(12);
        }
        if (dossier == null) dossier = Installation.DossierHabituel();
        if (muet)
        {
            try { Installation.Copier(dossier, delegate { }); Installation.Finir(dossier, true, auto); return 0; }
            catch (Exception e) { File.WriteAllText(Path.Combine(Path.GetTempPath(), "lolcoach-installation.log"), e.ToString()); return 1; }
        }
        Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new Fenetre(dossier)); return 0;
    }
}

static class Installation
{
    public static string Exe(string dossier) { return Path.Combine(dossier, "LoL Coach.exe"); }
    static string Profil { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "LoL Coach"); } }
    public static string DossierHabituel() { return Profil; }

    /// Dossier d'une version précédente (zip extrait ailleurs), d'après l'icône du bureau ou le démarrage automatique.
    static string Ancienne(string dossier)
    {
        foreach (string l in new[] { Commun.Bureau, Commun.Demarrage })
        {
            string c = Commun.Cible(l); if (string.IsNullOrEmpty(c)) continue; string d = Path.GetDirectoryName(c);
            if (!string.Equals(d, dossier, StringComparison.OrdinalIgnoreCase) && Directory.Exists(Path.Combine(d, "app", "data"))) return d;
        }
        return null;
    }

    public static void Copier(string dossier, Action<int> avance)
    {
        dossier = Path.GetFullPath(dossier); string app = Path.Combine(dossier, "app");
        if (Process.GetProcessesByName("League of Legends").Length > 0) throw new Exception("Une partie est en cours. Relance l'installation quand elle sera finie.");
        if (Directory.Exists(dossier) && !File.Exists(Path.Combine(app, "superviseur.js")) && !Directory.Exists(Path.Combine(app, "data")) && Directory.GetFileSystemEntries(dossier).Length > 0) throw new Exception("Ce dossier contient déjà autre chose. Choisis un dossier vide ou nouveau.");
        string avant = Ancienne(dossier);
        if (!Commun.Arreter(dossier) || (avant != null && !Commun.Arreter(avant))) throw new Exception("LoL Coach est encore ouvert. Arrête-le avec le lien en bas de sa page, puis réessaie.");
        Directory.CreateDirectory(app);
        string maj = Path.Combine(app, "maj"); if (Directory.Exists(maj)) Directory.Delete(maj, true);
        using (var flux = Assembly.GetExecutingAssembly().GetManifestResourceStream("paquet.zip"))
        using (var zip = new ZipArchive(flux, ZipArchiveMode.Read))
        {
            long total = 0, fait = 0; foreach (var e in zip.Entries) total += e.Length;
            string racine = dossier.TrimEnd('\\') + "\\"; var bloc = new byte[1 << 17];
            foreach (var e in zip.Entries)
            {
                string nom = e.FullName.Replace('/', '\\'); int i = nom.IndexOf('\\'); nom = nom.Substring(i + 1); // sans le dossier « LoL Coach »
                if (nom.Length == 0 || nom.EndsWith("\\") || nom.StartsWith("Creer l'icone")) continue;
                string vers = Path.GetFullPath(Path.Combine(dossier, nom));
                if (!vers.StartsWith(racine, StringComparison.OrdinalIgnoreCase) || nom.StartsWith("app\\data\\", StringComparison.OrdinalIgnoreCase)) throw new Exception("Paquet incorrect : " + nom);
                Directory.CreateDirectory(Path.GetDirectoryName(vers));
                using (var de = e.Open()) using (var a = File.Create(vers)) { int n; while ((n = de.Read(bloc, 0, bloc.Length)) > 0) { a.Write(bloc, 0, n); fait += n; avance((int)(fait * 100 / total)); } }
            }
        }
        string data = Path.Combine(app, "data");
        if (avant != null && !Directory.Exists(data)) CopierDossier(Path.Combine(avant, "app", "data"), data); // historique repris, l'ancien reste en place
    }
    static void CopierDossier(string de, string a)
    {
        Directory.CreateDirectory(a);
        foreach (string f in Directory.GetFiles(de)) File.Copy(f, Path.Combine(a, Path.GetFileName(f)));
        foreach (string d in Directory.GetDirectories(de)) CopierDossier(d, Path.Combine(a, Path.GetFileName(d)));
    }

    public static void Finir(string dossier, bool bureau, bool demarrage)
    {
        string exe = Exe(Path.GetFullPath(dossier));
        Commun.Creer(Commun.Menu, exe, "");
        if (bureau) Commun.Creer(Commun.Bureau, exe, "");
        if (demarrage) Commun.Creer(Commun.Demarrage, exe, "--auto"); else Commun.Retirer(Commun.Demarrage, exe);
        Commun.Inscrire(exe);
    }
}

class Fenetre : Form
{
    readonly TextBox dossier; readonly CheckBox bureau, demarrage; readonly Button installer, choisir; readonly ProgressBar barre; readonly Label etat; bool fini, occupe;

    public Fenetre(string chemin)
    {
        SuspendLayout();
        AutoScaleDimensions = new SizeF(96, 96); AutoScaleMode = AutoScaleMode.Dpi; Font = new Font("Segoe UI", 9.75f);
        Text = "Installation de LoL Coach"; ClientSize = new Size(500, 336); FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = false; StartPosition = FormStartPosition.CenterScreen; BackColor = Color.White;
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        Controls.Add(new PictureBox { Image = new Icon(Icon, 48, 48).ToBitmap(), SizeMode = PictureBoxSizeMode.Zoom, Bounds = new Rectangle(24, 22, 48, 48) });
        Controls.Add(new Label { Text = "LoL Coach", Font = new Font("Segoe UI Semibold", 17f), AutoSize = true, Location = new Point(82, 16) });
        Controls.Add(new Label { Text = "Picks, runes, conseils en jeu et analyse de tes parties", ForeColor = Color.FromArgb(90, 90, 100), AutoSize = true, Location = new Point(85, 50) });
        Controls.Add(new Label { Text = "Dossier d'installation", AutoSize = true, Location = new Point(21, 92) });
        dossier = new TextBox { Text = chemin, Bounds = new Rectangle(24, 114, 350, 26), AccessibleName = "Dossier d'installation" }; Controls.Add(dossier);
        choisir = new Button { Text = "Parcourir…", Bounds = new Rectangle(382, 112, 94, 29) }; Controls.Add(choisir);
        bureau = new CheckBox { Text = "Créer une icône sur le bureau", Checked = true, AutoSize = true, Location = new Point(24, 156) }; Controls.Add(bureau);
        demarrage = new CheckBox { Text = "Démarrer avec Windows (la page s'ouvre avec League)", Checked = File.Exists(Commun.Demarrage), AutoSize = true, Location = new Point(24, 184) }; Controls.Add(demarrage);
        etat = new Label { Text = "Non approuvé par Riot Games. Le bandeau en jeu n'est pas garanti sans risque pour ton compte ; il se désactive sur l'accueil.", ForeColor = Color.FromArgb(90, 90, 100), Bounds = new Rectangle(21, 220, 456, 42) }; Controls.Add(etat);
        barre = new ProgressBar { Bounds = new Rectangle(24, 290, 300, 18), Visible = false }; Controls.Add(barre);
        installer = new Button { Text = "Installer", Bounds = new Rectangle(356, 282, 120, 34) }; Controls.Add(installer); AcceptButton = installer;
        choisir.Click += delegate
        {
            using (var d = new FolderBrowserDialog { Description = "Où installer LoL Coach ?" })
                if (d.ShowDialog(this) == DialogResult.OK) dossier.Text = Path.GetFileName(d.SelectedPath) == Commun.Nom ? d.SelectedPath : Path.Combine(d.SelectedPath, Commun.Nom);
        };
        installer.Click += delegate { if (fini) { Process.Start(new ProcessStartInfo(Installation.Exe(dossier.Text)) { UseShellExecute = true }); Close(); } else Lancer(); };
        FormClosing += delegate(object s, FormClosingEventArgs e) { if (occupe) e.Cancel = true; };
        ResumeLayout(true);
    }

    void Lancer()
    {
        string vers = dossier.Text.Trim();
        if (vers.Length < 4 || !Path.IsPathRooted(vers)) { etat.Text = "Indique un dossier complet, par exemple C:\\Jeux\\LoL Coach."; return; }
        Bloquer(true); etat.Text = "Installation en cours…"; barre.Visible = true; barre.Value = 0;
        var w = new BackgroundWorker { WorkerReportsProgress = true }; int dernier = -1;
        // Les raccourcis (COM) demandent un fil « STA » : le travail se fait donc dans un fil dédié.
        w.DoWork += delegate
        {
            Exception erreur = null;
            var fil = new System.Threading.Thread(delegate() { try { Installation.Copier(vers, delegate(int p) { if (p != dernier) { dernier = p; w.ReportProgress(p); } }); } catch (Exception e) { erreur = e; } });
            fil.SetApartmentState(System.Threading.ApartmentState.STA); fil.Start(); fil.Join(); if (erreur != null) throw erreur;
        };
        w.ProgressChanged += delegate(object s, ProgressChangedEventArgs e) { barre.Value = Math.Min(100, e.ProgressPercentage); };
        w.RunWorkerCompleted += delegate(object s, RunWorkerCompletedEventArgs e)
        {
            Exception x = e.Error; if (x == null) try { Installation.Finir(vers, bureau.Checked, demarrage.Checked); } catch (Exception y) { x = y; }
            occupe = false; barre.Visible = false;
            if (x != null) { Bloquer(false); etat.ForeColor = Color.FromArgb(176, 42, 32); etat.Text = x.Message; installer.Text = "Réessayer"; return; }
            fini = true; dossier.Text = vers; etat.ForeColor = Color.FromArgb(24, 110, 60); etat.Text = "C'est installé. Ouvre League, puis LoL Coach : l'analyse de tes dernières parties démarre seule."; installer.Text = "Lancer"; installer.Enabled = true; installer.Focus();
        };
        w.RunWorkerAsync();
    }
    void Bloquer(bool oui) { occupe = oui; dossier.Enabled = choisir.Enabled = bureau.Enabled = demarrage.Enabled = installer.Enabled = !oui; }
}
