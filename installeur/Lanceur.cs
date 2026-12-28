// Programme "LoL Coach.exe" : lance l'application sans fenetre noire, avec le moteur fourni dans app\moteur.
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("LoL Coach")]
[assembly: AssemblyProduct("LoL Coach")]
[assembly: AssemblyVersion("1.0.0.0")]

static class Lanceur
{
    [STAThread]
    static void Main(string[] args)
    {
        string app = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "app");
        string node = Path.Combine(app, "moteur", "node.exe");
        string script = Path.Combine(app, "superviseur.js");
        if (!File.Exists(node) || !File.Exists(script))
        {
            MessageBox.Show("Des fichiers de LoL Coach sont introuvables dans :\n" + app + "\n\nLe programme doit rester a cote de son dossier \"app\".", "LoL Coach", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }
        string extra = "";
        foreach (string a in args) if (a == "--auto" || a == "--no-open") extra += " " + a;
        try
        {
            // Si l'application tourne deja, elle rouvre simplement sa page.
            Process.Start(new ProcessStartInfo(node, "\"" + script + "\"" + extra) { WorkingDirectory = app, UseShellExecute = false, CreateNoWindow = true });
        }
        catch (Exception e)
        {
            MessageBox.Show("LoL Coach n'a pas pu demarrer.\n" + e.Message, "LoL Coach", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}
