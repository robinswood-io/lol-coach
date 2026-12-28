// Partagé par l'installateur et par LoL Coach.exe : raccourcis, arrêt de l'application, entrée « Applications installées ».
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Threading;
using Microsoft.Win32;

static class Commun
{
    public const string Nom = "LoL Coach";
    const string Cle = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\LoL Coach";
    public static string Raccourcis; // dossier de remplacement, pour les essais

    static string Lien(Environment.SpecialFolder dossier)
    {
        string d = Raccourcis == null ? Environment.GetFolderPath(dossier) : Path.Combine(Raccourcis, dossier.ToString());
        Directory.CreateDirectory(d); return Path.Combine(d, Nom + ".lnk");
    }
    public static string Bureau { get { return Lien(Environment.SpecialFolder.DesktopDirectory); } }
    public static string Demarrage { get { return Lien(Environment.SpecialFolder.Startup); } }
    public static string Menu { get { return Lien(Environment.SpecialFolder.Programs); } }

    static dynamic Shell() { return Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell")); }
    public static string Cible(string lien) { try { return File.Exists(lien) ? (string)Shell().CreateShortcut(lien).TargetPath : null; } catch { return null; } }
    public static void Creer(string lien, string exe, string args)
    {
        dynamic l = Shell().CreateShortcut(lien);
        l.TargetPath = exe; l.Arguments = args; l.WorkingDirectory = Path.GetDirectoryName(exe); l.IconLocation = exe + ",0"; l.Description = "Coach League of Legends"; l.Save();
    }
    /// Retire un raccourci seulement s'il ouvre cette installation.
    public static void Retirer(string lien, string exe) { if (string.Equals(Cible(lien), exe, StringComparison.OrdinalIgnoreCase)) File.Delete(lien); }

    public static string Port { get { string p = Environment.GetEnvironmentVariable("PORT"); return string.IsNullOrEmpty(p) ? "5177" : p; } }
    /// Fichiers d'affichage de la fenêtre (cache, place à l'écran). Windows peut les garder ouverts un instant.
    public static void RetirerCache()
    {
        string racine = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), Nom); string d = Path.Combine(racine, "fenetre-" + Port);
        for (int i = 0; i < 10 && Directory.Exists(d); i++) try { Directory.Delete(d, true); } catch { Thread.Sleep(500); }
        try { if (Directory.Exists(racine) && Directory.GetFileSystemEntries(racine).Length == 0) Directory.Delete(racine); } catch { }
    }

    /// Demande à l'application de s'arrêter, puis attend que le moteur de ce dossier soit libéré.
    public static bool Arreter(string dossier)
    {
        try
        {
            var q = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + Port + "/api/quit"); q.Method = "POST"; q.ContentLength = 0; q.Timeout = 4000; q.Proxy = null;
            q.GetResponse().Close();
        }
        catch { }
        string moteur = Path.Combine(dossier, "app", "moteur", "node.exe"); string fenetre = Path.Combine(dossier, "app", "moteur", "fenetre", "LoL Coach.exe");
        for (int i = 0; i < 40; i++) { if (Libre(moteur) && Libre(fenetre)) return true; Thread.Sleep(300); }
        return false;
    }
    static bool Libre(string f)
    {
        if (!File.Exists(f)) return true;
        try { using (File.Open(f, FileMode.Open, FileAccess.ReadWrite, FileShare.None)) return true; } catch { return false; }
    }

    public static void Inscrire(string exe)
    {
        using (var k = Registry.CurrentUser.CreateSubKey(Cle))
        {
            k.SetValue("DisplayName", Nom); k.SetValue("DisplayIcon", exe); k.SetValue("Publisher", "robinswood-io"); k.SetValue("InstallLocation", Path.GetDirectoryName(exe));
            k.SetValue("URLInfoAbout", "https://github.com/robinswood-io/lol-coach"); k.SetValue("UninstallString", "\"" + exe + "\" --desinstaller"); k.SetValue("NoModify", 1); k.SetValue("NoRepair", 1); k.SetValue("EstimatedSize", 75000);
        }
    }
    public static void Desinscrire(string exe)
    {
        string v; using (var k = Registry.CurrentUser.OpenSubKey(Cle)) v = k == null ? null : k.GetValue("DisplayIcon") as string;
        if (string.Equals(v, exe, StringComparison.OrdinalIgnoreCase)) Registry.CurrentUser.DeleteSubKeyTree(Cle, false);
    }
}
