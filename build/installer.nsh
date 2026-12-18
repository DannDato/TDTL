!macro customInstall
  ; Use the packaged ICO so Start does not reuse a cached executable icon.
  ${If} ${FileExists} "$newStartMenuLink"
    CreateShortCut "$newStartMenuLink" "$appExe" "" "$INSTDIR\resources\tdt-icon.ico" 0 "" "" "${APP_DESCRIPTION}"
    WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
    System::Call 'Shell32::SHChangeNotify(i 0x2000, i 0x1005, w "$newStartMenuLink", p 0)'
  ${EndIf}
  InitPluginsDir
  File "/oname=$PLUGINSDIR\prepare-program-data.ps1" "${BUILD_RESOURCES_DIR}\prepare-program-data.ps1"
  ExecWait '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\prepare-program-data.ps1"' $0
  ${If} $0 != 0
    MessageBox MB_ICONSTOP "No se pudo preparar el almacenamiento de TDT en ProgramData." /SD IDOK
    Abort
  ${EndIf}
!macroend
