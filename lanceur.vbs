' Lance LoL Coach sans fenetre. Utilise par "Lancer LoL Coach.cmd" et par le demarrage automatique.
Dim sh, fso, dir, extra, a
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = dir
For Each a In WScript.Arguments
  extra = extra & " " & a
Next
sh.Run "node """ & dir & "\superviseur.js""" & extra, 0, False
