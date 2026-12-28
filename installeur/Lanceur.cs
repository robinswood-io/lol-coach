// Programme « LoL Coach.exe » : lance l'application sans fenêtre noire, avec le moteur fourni dans app\moteur.
// Avec --desinstaller : retire l'application (appelé par « Applications installées » de Windows).
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("LoL Coach")]
[assembly: AssemblyProduct("LoL Coach")]
[assembly: AssemblyVersion("1.1.0.0")]

static class Lanceur
{
    [STAThread]
    static int Main(string[] args)
    {
        Application.EnableVisualStyles();
        if (Array.IndexOf(args, "--desinstaller") >= 0) return Desinstaller(args);
        string app = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "app");
        string node = Path.Combine(app, "moteur", "node.exe");
        string script = Path.Combine(app, "superviseur.js");
        if (!File.Exists(node) || !File.Exists(script))
        {
            MessageBox.Show("Des fichiers de LoL Coach sont introuvables dans :\n" + app + "\n\nLe programme doit rester à côté de son dossier « app ».", "LoL Coach", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
        string extra = "";
        foreach (string a in args) if (a == "--auto" || a == "--no-open") extra += " " + a;
        try
        {
            // Si l'application tourne déjà, elle rouvre simplement sa fenêtre.
            Process.Start(new ProcessStartInfo(node, "\"" + script + "\"" + extra) { WorkingDirectory = app, UseShellExecute = false, CreateNoWindow = true });
            return 0;
        }
        catch (Exception e)
        {
            MessageBox.Show("LoL Coach n'a pas pu démarrer.\n" + e.Message, "LoL Coach", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    // Liste fermée : un fichier ajouté par l'utilisateur dans ce dossier n'est jamais effacé.
    static readonly string[] Dossiers = { "lib", "public", "moteur", "maj", "avant" };
    static readonly string[] FichiersApp = { "server.js", "superviseur.js", "bandeau.ps1", "package.json", "lolcoach.ico" };
    static readonly string[] FichiersRacine = { "LISEZMOI.md", "A lire d'abord.txt", "Demarrage auto - activer.cmd", "Demarrage auto - desactiver.cmd", "Creer l'icone sur le bureau.cmd" };

    static int Desinstaller(string[] args)
    {
        bool muet = Array.IndexOf(args, "/silencieux") >= 0; bool donnees = Array.IndexOf(args, "/donnees") >= 0;
        foreach (string a in args) if (a.StartsWith("/raccourcis=")) Commun.Raccourcis = a.Substring(12);
        string exe = Application.ExecutablePath; string dir = Path.GetDirectoryName(exe); string app = Path.Combine(dir, "app");
        if (!muet)
        {
            var r = MessageBox.Show("LoL Coach va être désinstallé.\n\nVeux-tu garder tes parties analysées et tes réglages ?\n\nOui : ils restent dans\n" + Path.Combine(app, "data") + "\nNon : ils sont effacés définitivement.", "Désinstaller LoL Coach", MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question);
            if (r == DialogResult.Cancel) return 2; donnees = r == DialogResult.No;
        }
        try
        {
            if (!Commun.Arreter(dir)) throw new Exception("L'application est encore ouverte. Ferme-la, puis réessaie.");
            foreach (string l in new[] { Commun.Bureau, Commun.Demarrage, Commun.Menu }) Commun.Retirer(l, exe);
            foreach (string d in Dossiers) { string p = Path.Combine(app, d); if (Directory.Exists(p)) Directory.Delete(p, true); }
            foreach (string f in FichiersApp) File.Delete(Path.Combine(app, f));
            if (donnees && Directory.Exists(Path.Combine(app, "data"))) Directory.Delete(Path.Combine(app, "data"), true);
            foreach (string f in FichiersRacine) File.Delete(Path.Combine(dir, f));
            if (Directory.Exists(app) && Directory.GetFileSystemEntries(app).Length == 0) Directory.Delete(app);
            Commun.RetirerCache();
            Commun.Desinscrire(exe);
        }
        catch (Exception e)
        {
            if (!muet) MessageBox.Show("La désinstallation n'est pas complète.\n" + e.Message, "LoL Coach", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
        if (!muet) MessageBox.Show("LoL Coach est désinstallé.", "LoL Coach", MessageBoxButtons.OK, MessageBoxIcon.Information);
        // Un programme ne peut pas s'effacer lui-même : cmd le fait juste après. « rd » sans /s ne retire qu'un dossier vide.
        Process.Start(new ProcessStartInfo("cmd.exe", "/d /c \"ping -n 3 127.0.0.1 >nul & del \"" + exe + "\" & rd \"" + dir + "\"\"") { WorkingDirectory = Path.GetTempPath(), UseShellExecute = false, CreateNoWindow = true });
        return 0;
    }
}
