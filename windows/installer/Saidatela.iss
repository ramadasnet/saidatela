#ifndef MyAppVersion
  #define MyAppVersion "1.0.0"
#endif

[Setup]
AppId={{DC808CCE-9D6E-470F-B357-14417DE192FB}
AppName=Saidatela
AppVersion={#MyAppVersion}
AppPublisher=Saidatela
DefaultDirName={autopf}\Saidatela
DisableProgramGroupPage=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.19041
OutputDir=..\publish\installer
OutputBaseFilename=Saidatela-{#MyAppVersion}-win-x64-setup
SetupIconFile=..\src\Saidatela.App\Resources\Saidatela.ico
UninstallDisplayIcon={app}\Saidatela.exe
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
CloseApplicationsFilter=Saidatela.exe
RestartApplications=no

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"
Name: "de"; MessagesFile: "compiler:Languages\German.isl"
Name: "pt-BR"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[CustomMessages]
en.ServiceDescription=Enforces Saidatela screen time, app policies and NextDNS protection for standard Windows accounts.
de.ServiceDescription=Setzt Saidatela-Bildschirmzeit, App-Regeln und NextDNS-Schutz für Windows-Standardkonten durch.
pt-BR.ServiceDescription=Aplica os limites de tempo de tela, as regras de aplicativos e a proteção NextDNS do Saidatela para contas padrão do Windows.
en.ServiceFailed=Could not configure the Saidatela service (exit code %1). Please check Windows Services and try again.
de.ServiceFailed=Der Saidatela-Dienst konnte nicht eingerichtet werden (Fehlercode %1). Bitte prüfe die Windows-Dienste und versuche es erneut.
pt-BR.ServiceFailed=Não foi possível configurar o serviço do Saidatela (código %1). Verifique os Serviços do Windows e tente novamente.
en.StopFailed=The Saidatela service did not stop within two minutes. Setup will not continue, so DNS restoration is not interrupted. Check Windows Services and try again.
de.StopFailed=Der Saidatela-Dienst wurde nicht innerhalb von zwei Minuten beendet. Die Installation wird nicht fortgesetzt, damit die DNS-Wiederherstellung nicht unterbrochen wird. Prüfe die Windows-Dienste und versuche es erneut.
pt-BR.StopFailed=O serviço do Saidatela não parou em dois minutos. A instalação não continuará para não interromper a restauração do DNS. Verifique os Serviços do Windows e tente novamente.
en.StartFailed=The Saidatela service did not start within one minute. Check Windows Services and the Windows Application event log.
de.StartFailed=Der Saidatela-Dienst wurde nicht innerhalb einer Minute gestartet. Prüfe die Windows-Dienste und das Windows-Anwendungsprotokoll.
pt-BR.StartFailed=O serviço do Saidatela não iniciou em um minuto. Verifique os Serviços do Windows e o log de Aplicativos do Windows.
en.ProtocolDescription=Saidatela pairing link
de.ProtocolDescription=Saidatela-Kopplungslink
pt-BR.ProtocolDescription=Link de vinculação do Saidatela
en.LaunchApp=Open Saidatela
de.LaunchApp=Saidatela öffnen
pt-BR.LaunchApp=Abrir Saidatela

[Files]
Source: "..\publish\win-x64\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Registry]
Root: HKLM; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "Saidatela"; ValueData: """{app}\Saidatela.exe"" --background"; Flags: uninsdeletevalue
Root: HKLM; Subkey: "Software\Classes\saidatela"; ValueType: string; ValueData: "{cm:ProtocolDescription}"; Flags: uninsdeletekey
Root: HKLM; Subkey: "Software\Classes\saidatela"; ValueType: string; ValueName: "URL Protocol"; ValueData: ""
Root: HKLM; Subkey: "Software\Classes\saidatela\DefaultIcon"; ValueType: string; ValueData: """{app}\Saidatela.exe"",0"
Root: HKLM; Subkey: "Software\Classes\saidatela\shell\open\command"; ValueType: string; ValueData: """{app}\Saidatela.exe"" ""%1"""

[Icons]
Name: "{commonprograms}\Saidatela"; Filename: "{app}\Saidatela.exe"

[Run]
Filename: "{app}\Saidatela.exe"; Description: "{cm:LaunchApp}"; Flags: nowait postinstall skipifsilent runasoriginaluser

[Code]
type
  TServiceStatus = record
    ServiceType, CurrentState, ControlsAccepted, Win32ExitCode,
    ServiceSpecificExitCode, CheckPoint, WaitHint: LongWord;
  end;

function OpenSCManager(MachineName, DatabaseName, Access: LongWord): THandle;
  external 'OpenSCManagerW@advapi32.dll stdcall';
function OpenService(Manager: THandle; Name: string; Access: LongWord): THandle;
  external 'OpenServiceW@advapi32.dll stdcall';
function QueryServiceStatus(Service: THandle; var Status: TServiceStatus): Boolean;
  external 'QueryServiceStatus@advapi32.dll stdcall';
function CloseServiceHandle(Handle: THandle): Boolean;
  external 'CloseServiceHandle@advapi32.dll stdcall';

function ServiceState(): LongWord;
var
  Manager, Service: THandle;
  Status: TServiceStatus;
begin
  Result := 0;
  Manager := OpenSCManager(0, 0, 1);
  if Manager = 0 then
    RaiseException(FmtMessage(CustomMessage('ServiceFailed'), [IntToStr(DLLGetLastError)]));
  try
    Service := OpenService(Manager, 'Saidatela', 4);
    if Service = 0 then begin
      if DLLGetLastError <> 1060 then
        RaiseException(FmtMessage(CustomMessage('ServiceFailed'), [IntToStr(DLLGetLastError)]));
      Exit;
    end;
    try
      if not QueryServiceStatus(Service, Status) then
        RaiseException(FmtMessage(CustomMessage('ServiceFailed'), [IntToStr(DLLGetLastError)]));
      Result := Status.CurrentState;
    finally
      CloseServiceHandle(Service);
    end;
  finally
    CloseServiceHandle(Manager);
  end;
end;

procedure RunSC(Arguments: string);
var
  Code: Integer;
begin
  if not Exec(ExpandConstant('{sys}\sc.exe'), Arguments, '', SW_HIDE, ewWaitUntilTerminated, Code) then
    RaiseException(FmtMessage(CustomMessage('ServiceFailed'), [IntToStr(Code)]));
  if Code <> 0 then
    RaiseException(FmtMessage(CustomMessage('ServiceFailed'), [IntToStr(Code)]));
end;

procedure StopServiceAndAgent();
var
  State: LongWord;
  Attempt, Code: Integer;
begin
  for Attempt := 0 to 119 do begin
    State := ServiceState();
    if (State = 0) or (State = 1) then Break;
    if State <> 3 then
      Exec(ExpandConstant('{sys}\sc.exe'), 'stop Saidatela', '', SW_HIDE, ewWaitUntilTerminated, Code);
    Sleep(1000);
  end;
  State := ServiceState();
  if (State <> 0) and (State <> 1) then RaiseException(CustomMessage('StopFailed'));
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/IM Saidatela.exe /F', '', SW_HIDE, ewWaitUntilTerminated, Code);
end;

function PrepareToInstall(var NeedsRestart: Boolean): string;
begin
  Result := '';
  try
    StopServiceAndAgent();
  except
    Result := GetExceptionMessage;
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Config: string;
  Attempt: Integer;
begin
  if CurStep <> ssPostInstall then Exit;
  Config := ' Saidatela binPath= "\"' + ExpandConstant('{app}\Saidatela.Service.exe') +
    '\"" start= auto obj= LocalSystem DisplayName= "Saidatela"';
  if ServiceState() = 0 then RunSC('create' + Config)
  else RunSC('config' + Config);
  RunSC('description Saidatela "' + CustomMessage('ServiceDescription') + '"');
  RunSC('failure Saidatela reset= 86400 actions= restart/5000/restart/15000/restart/60000');
  RunSC('failureflag Saidatela 1');
  RunSC('start Saidatela');
  for Attempt := 0 to 59 do begin
    if ServiceState() = 4 then Exit;
    Sleep(1000);
  end;
  RaiseException(CustomMessage('StartFailed'));
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep <> usUninstall then Exit;
  StopServiceAndAgent();
  if ServiceState() <> 0 then RunSC('delete Saidatela');
end;
