!macro customInstall
  ; Register TailstrikeBrowser ProgIDs under HKCU (per-user, no admin required)
  WriteRegStr HKCU "Software\Classes\TailstrikeBrowserURL" "" "TailstrikeBrowser URL"
  WriteRegStr HKCU "Software\Classes\TailstrikeBrowserURL" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\TailstrikeBrowserURL\DefaultIcon" "" "$INSTDIR\TailstrikeBrowser.exe,0"
  WriteRegStr HKCU "Software\Classes\TailstrikeBrowserURL\shell\open\command" "" '"$INSTDIR\TailstrikeBrowser.exe" "%1"'

  WriteRegStr HKCU "Software\Classes\TailstrikeBrowserMailto" "" "TailstrikeBrowser Mailto Link"
  WriteRegStr HKCU "Software\Classes\TailstrikeBrowserMailto" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\TailstrikeBrowserMailto\DefaultIcon" "" "$INSTDIR\TailstrikeBrowser.exe,0"
  WriteRegStr HKCU "Software\Classes\TailstrikeBrowserMailto\shell\open\command" "" '"$INSTDIR\TailstrikeBrowser.exe" "%1"'

  WriteRegStr HKCU "Software\Classes\TailstrikeBrowserHTML" "" "TailstrikeBrowser HTML Document"
  WriteRegStr HKCU "Software\Classes\TailstrikeBrowserHTML\DefaultIcon" "" "$INSTDIR\TailstrikeBrowser.exe,0"
  WriteRegStr HKCU "Software\Classes\TailstrikeBrowserHTML\shell\open\command" "" '"$INSTDIR\TailstrikeBrowser.exe" "%1"'

  WriteRegStr HKCU "Software\Classes\TailstrikeBrowserPDF" "" "TailstrikeBrowser PDF Document"
  WriteRegStr HKCU "Software\Classes\TailstrikeBrowserPDF\DefaultIcon" "" "$INSTDIR\TailstrikeBrowser.exe,0"
  WriteRegStr HKCU "Software\Classes\TailstrikeBrowserPDF\shell\open\command" "" '"$INSTDIR\TailstrikeBrowser.exe" "%1"'

  WriteRegStr HKCU "Software\Classes\TailstrikeBrowserText" "" "TailstrikeBrowser Text Document"
  WriteRegStr HKCU "Software\Classes\TailstrikeBrowserText\DefaultIcon" "" "$INSTDIR\TailstrikeBrowser.exe,0"
  WriteRegStr HKCU "Software\Classes\TailstrikeBrowserText\shell\open\command" "" '"$INSTDIR\TailstrikeBrowser.exe" "%1"'

  ; Register StartMenuInternet client & Capabilities for Windows Default Apps
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\TailstrikeBrowser" "" "TailstrikeBrowser"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\TailstrikeBrowser\DefaultIcon" "" "$INSTDIR\TailstrikeBrowser.exe,0"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\TailstrikeBrowser\shell\open\command" "" '"$INSTDIR\TailstrikeBrowser.exe"'

  WriteRegStr HKCU "Software\Clients\StartMenuInternet\TailstrikeBrowser\Capabilities" "ApplicationName" "TailstrikeBrowser"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\TailstrikeBrowser\Capabilities" "ApplicationDescription" "TailstrikeBrowser - Futuristic Chromium web browser with WebOS desktop"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\TailstrikeBrowser\Capabilities" "ApplicationIcon" "$INSTDIR\TailstrikeBrowser.exe,0"

  WriteRegStr HKCU "Software\Clients\StartMenuInternet\TailstrikeBrowser\Capabilities\URLAssociations" "http" "TailstrikeBrowserURL"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\TailstrikeBrowser\Capabilities\URLAssociations" "https" "TailstrikeBrowserURL"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\TailstrikeBrowser\Capabilities\URLAssociations" "mailto" "TailstrikeBrowserMailto"

  WriteRegStr HKCU "Software\Clients\StartMenuInternet\TailstrikeBrowser\Capabilities\FileAssociations" ".htm" "TailstrikeBrowserHTML"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\TailstrikeBrowser\Capabilities\FileAssociations" ".html" "TailstrikeBrowserHTML"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\TailstrikeBrowser\Capabilities\FileAssociations" ".xhtml" "TailstrikeBrowserHTML"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\TailstrikeBrowser\Capabilities\FileAssociations" ".pdf" "TailstrikeBrowserPDF"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\TailstrikeBrowser\Capabilities\FileAssociations" ".txt" "TailstrikeBrowserText"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\TailstrikeBrowser\Capabilities\FileAssociations" ".md" "TailstrikeBrowserText"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\TailstrikeBrowser\Capabilities\FileAssociations" ".json" "TailstrikeBrowserText"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\TailstrikeBrowser\Capabilities\FileAssociations" ".xml" "TailstrikeBrowserText"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\TailstrikeBrowser\Capabilities\FileAssociations" ".csv" "TailstrikeBrowserText"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\TailstrikeBrowser\Capabilities\FileAssociations" ".log" "TailstrikeBrowserText"

  ; Register under RegisteredApplications so Windows Settings -> Default apps lists TailstrikeBrowser
  WriteRegStr HKCU "Software\RegisteredApplications" "TailstrikeBrowser" "Software\Clients\StartMenuInternet\TailstrikeBrowser\Capabilities"
!macroend

!macro customUnInstall
  DeleteRegValue HKCU "Software\RegisteredApplications" "TailstrikeBrowser"
  DeleteRegKey HKCU "Software\Clients\StartMenuInternet\TailstrikeBrowser"
  DeleteRegKey HKCU "Software\Classes\TailstrikeBrowserURL"
  DeleteRegKey HKCU "Software\Classes\TailstrikeBrowserMailto"
  DeleteRegKey HKCU "Software\Classes\TailstrikeBrowserHTML"
  DeleteRegKey HKCU "Software\Classes\TailstrikeBrowserPDF"
  DeleteRegKey HKCU "Software\Classes\TailstrikeBrowserText"
!macroend
