!macro customInstall
  InitPluginsDir
  File "/oname=$PLUGINSDIR\prepare-program-data.ps1" "${BUILD_RESOURCES_DIR}\prepare-program-data.ps1"
  ExecWait '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\prepare-program-data.ps1"' $0
  ${If} $0 != 0
    MessageBox MB_ICONSTOP "No se pudo preparar el almacenamiento de TDTL en ProgramData." /SD IDOK
    Abort
  ${EndIf}
!macroend
