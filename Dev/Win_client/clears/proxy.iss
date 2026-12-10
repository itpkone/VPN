#define MyAppId "OKProxyApp"
#define MyAppName "PKONE Proxy"
#define MyAppVersion "1.1"
#define MyAppExeName "PKONE Proxy.exe"
#ifndef PublishSource
  #define PublishSource "..\publish"
#endif
#define MyAppDirName "PKONE Proxy"
#define CleanupBatName "clear_proxy.bat"
#define InstallLogFileName "install_process.log"

[Setup]
SetupIconFile=..\MyProxyApp.Gui\Assets\icon.ico
AppId={#MyAppId}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
DefaultDirName={autopf}\{#MyAppDirName}
DefaultGroupName={#MyAppName}
OutputDir=..\releases
OutputBaseFilename=PKONE_Proxy_Setup_v{#MyAppVersion}_win-x64
Compression=lzma
SolidCompression=yes
ArchitecturesInstallIn64BitMode=x64
WizardStyle=modern
PrivilegesRequired=admin
UninstallDisplayIcon={app}\{#MyAppExeName}
CloseApplications=yes
CloseApplicationsFilter=PKONE Proxy.exe,OK-Proxy.exe,OKProxy.exe,MyProxyApp.Gui.exe,xray.exe,3proxy.exe,agentservice.exe,gost.exe,nssm.exe,v2ray.exe,v2rayN.exe,clash.exe,sing-box.exe
RestartApplications=no
UsePreviousAppDir=yes
UsePreviousGroup=yes
UsePreviousTasks=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Additional icons:"

[Files]
; Keep this near the top since it's extracted temporarily during setup
Source: "clear_proxy.bat"; Flags: dontcopy

; Main application files
Source: "{#PublishSource}\*"; DestDir: "{app}"; Excludes: "*.pdb,appsettings.Development.json"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon


[UninstallDelete]
Type: filesandordirs; Name: "{localappdata}\OKProxy"
Type: filesandordirs; Name: "{userappdata}\OKProxy"
Type: filesandordirs; Name: "{commonappdata}\OKProxy"

[Code]

var
  TempInstallLogPath: string;
  FinalInstallLogPath: string;

procedure AppendInstallLog(const Msg: string);
var
  Line: string;
begin
  Line := GetDateTimeString('yyyy-mm-dd hh:nn:ss', '-', ':') + ' | ' + Msg + #13#10;

  if TempInstallLogPath <> '' then
    SaveStringToFile(TempInstallLogPath, Line, True);

  Log(Msg);
end;

procedure AppendLogToFile(const FilePath, Msg: string);
var
  Line: string;
begin
  Line := GetDateTimeString('yyyy-mm-dd hh:nn:ss', '-', ':') + ' | ' + Msg + #13#10;
  SaveStringToFile(FilePath, Line, True);
end;

function CopyFileViaCmd(const SourceFile, DestFile: string): Boolean;
var
  ResultCode: Integer;
begin
  Result := Exec(
    ExpandConstant('{cmd}'),
    '/C copy /Y "' + SourceFile + '" "' + DestFile + '"',
    '',
    SW_HIDE,
    ewWaitUntilTerminated,
    ResultCode
  ) and (ResultCode = 0);
end;

procedure FinalizeInstallLogToApp;
begin
  FinalInstallLogPath := ExpandConstant('{app}\{#InstallLogFileName}');

  if CopyFileViaCmd(TempInstallLogPath, FinalInstallLogPath) then
    AppendLogToFile(FinalInstallLogPath, 'Copied installer log to: ' + FinalInstallLogPath)
  else
    Log('Failed to copy temp installer log from: ' + TempInstallLogPath + ' to: ' + FinalInstallLogPath);
end;

function ExecAndTrack(const StepName, FileName, Params, WorkingDir: string): Integer;
var
  ResultCode: Integer;
  Ok: Boolean;
begin
  AppendInstallLog('START: ' + StepName);

  Ok := Exec(
    FileName,
    Params,
    WorkingDir,
    SW_HIDE,
    ewWaitUntilTerminated,
    ResultCode
  );

  if Ok then
    AppendInstallLog('END: ' + StepName + ' | Exec returned OK | ExitCode=' + IntToStr(ResultCode))
  else
    AppendInstallLog('END: ' + StepName + ' | Exec failed to start | ExitCode=' + IntToStr(ResultCode));

  Result := ResultCode;
end;

function KillTask(const ExeName: string): Boolean;
var
  ResultCode: Integer;
begin
  ResultCode := ExecAndTrack(
    'Kill process [' + ExeName + ']',
    ExpandConstant('{cmd}'),
    '/C taskkill /F /T /IM "' + ExeName + '"',
    ''
  );
  Result := (ResultCode = 0);
end;

function StopService(const ServiceName: string): Boolean;
var
  ResultCode: Integer;
begin
  ResultCode := ExecAndTrack(
    'Stop service [' + ServiceName + ']',
    ExpandConstant('{cmd}'),
    '/C sc stop "' + ServiceName + '"',
    ''
  );
  Result := (ResultCode = 0);
end;

function RemoveService(const ServiceName: string): Boolean;
var
  ResultCode: Integer;
begin
  ResultCode := ExecAndTrack(
    'Delete service [' + ServiceName + ']',
    ExpandConstant('{cmd}'),
    '/C sc delete "' + ServiceName + '"',
    ''
  );
  Result := (ResultCode = 0);
end;

function DeleteScheduledTask(const TaskName: string): Boolean;
var
  ResultCode: Integer;
begin
  ResultCode := ExecAndTrack(
    'Delete scheduled task [' + TaskName + ']',
    ExpandConstant('{cmd}'),
    '/C schtasks /Delete /TN "' + TaskName + '" /F',
    ''
  );
  Result := (ResultCode = 0);
end;

procedure KillAllRelatedProcesses;
begin
  AppendInstallLog('=== KILL RELATED PROCESSES ===');
  KillTask('OK-Proxy.exe');
  KillTask('OKProxy.exe');
  KillTask('MyProxyApp.Gui.exe');
  KillTask('xray.exe');
  KillTask('3proxy.exe');
  KillTask('agentservice.exe');
  KillTask('gost.exe');
  KillTask('nssm.exe');
  KillTask('v2ray.exe');
  KillTask('v2rayN.exe');
  KillTask('clash.exe');
  KillTask('sing-box.exe');
end;

procedure StopAllRelatedServices;
begin
  AppendInstallLog('=== STOP RELATED SERVICES ===');
  StopService('agentservice');
  StopService('xray');
  StopService('3proxy');
  StopService('gost');
end;

procedure RemoveAllRelatedServices;
begin
  AppendInstallLog('=== REMOVE RELATED SERVICES ===');
  RemoveService('agentservice');
  RemoveService('xray');
  RemoveService('3proxy');
  RemoveService('gost');
end;

procedure DeleteAllScheduledTasks;
begin
  AppendInstallLog('=== DELETE RELATED SCHEDULED TASKS ===');
  DeleteScheduledTask('OKProxyJanitorLogon');
  DeleteScheduledTask('INTEL Auto Update');
end;

function QueryUninstallString(const UninstallKey: string): string;
begin
  Result := '';
  if not RegQueryStringValue(HKLM, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\' + UninstallKey, 'UninstallString', Result) then
    RegQueryStringValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\' + UninstallKey, 'UninstallString', Result);
end;

function GetQuietUninstallString(const UninstallKey: string): string;
begin
  Result := '';
  if not RegQueryStringValue(HKLM, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\' + UninstallKey, 'QuietUninstallString', Result) then
    RegQueryStringValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\' + UninstallKey, 'QuietUninstallString', Result);
end;

procedure RunUninstallByKey(const UninstallKey: string);
var
  UninstallCmd: string;
  ResultCode: Integer;
  LowerCmd: string;
begin
  AppendInstallLog('=== CHECK OLD UNINSTALL KEY [' + UninstallKey + '] ===');

  UninstallCmd := GetQuietUninstallString(UninstallKey);
  if UninstallCmd = '' then
    UninstallCmd := QueryUninstallString(UninstallKey);

  if UninstallCmd = '' then
  begin
    AppendInstallLog('No uninstall entry found for [' + UninstallKey + ']');
    Exit;
  end;

  UninstallCmd := Trim(UninstallCmd);
  LowerCmd := LowerCase(UninstallCmd);

  AppendInstallLog('Found uninstall command for [' + UninstallKey + ']: ' + UninstallCmd);

  if Pos('unins', LowerCmd) > 0 then
  begin
    AppendInstallLog('Running Inno uninstaller for [' + UninstallKey + ']');
    Exec(
      RemoveQuotes(UninstallCmd),
      '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART',
      '',
      SW_HIDE,
      ewWaitUntilTerminated,
      ResultCode
    );
    AppendInstallLog('Uninstall finished for [' + UninstallKey + '] with ExitCode=' + IntToStr(ResultCode));
  end
  else
  begin
    AppendInstallLog('Running generic uninstall command for [' + UninstallKey + ']');
    Exec(
      ExpandConstant('{cmd}'),
      '/C ' + UninstallCmd,
      '',
      SW_HIDE,
      ewWaitUntilTerminated,
      ResultCode
    );
    AppendInstallLog('Generic uninstall finished for [' + UninstallKey + '] with ExitCode=' + IntToStr(ResultCode));
  end;
end;

procedure UninstallOldVersions;
begin
  AppendInstallLog('=== UNINSTALL OLD VERSIONS ===');
  RunUninstallByKey('OKProxyApp_is1');
  RunUninstallByKey('MyProxyApp_is1');
  RunUninstallByKey('MyProxyApp.Gui_is1');
end;

function RunCleanupBat: Boolean;
var
  ResultCode: Integer;
  BatPath: string;
begin
  Result := False;

  AppendInstallLog('=== RUN CLEANUP BAT ===');

  try
    ExtractTemporaryFile('{#CleanupBatName}');
    AppendInstallLog('Extracted cleanup BAT to temp successfully');
  except
    AppendInstallLog('Failed to extract cleanup BAT');
    MsgBox('Failed to extract cleanup BAT file.', mbError, MB_OK);
    Exit;
  end;

  BatPath := ExpandConstant('{tmp}\{#CleanupBatName}');
  AppendInstallLog('Cleanup BAT path: ' + BatPath);

  Result := Exec(
    ExpandConstant('{cmd}'),
    '/C "' + BatPath + '"',
    '',
    SW_HIDE,
    ewWaitUntilTerminated,
    ResultCode
  ) and (ResultCode = 0);

  if Result then
    AppendInstallLog('Cleanup BAT completed successfully with ExitCode=' + IntToStr(ResultCode))
  else
    AppendInstallLog('Cleanup BAT failed or returned non-zero. ExitCode=' + IntToStr(ResultCode));
end;

function IsInPlaceUpdate: Boolean;
begin
  Result := ExpandConstant('{param:OKPROXYUPDATE|0}') = '1';
end;

function OpenProcess(Access: LongWord; Inherit: Boolean; PID: LongWord): THandle;
  external 'OpenProcess@kernel32.dll stdcall';
function WaitForSingleObject(Handle: THandle; Milliseconds: LongWord): LongWord;
  external 'WaitForSingleObject@kernel32.dll stdcall';
function CloseHandle(Handle: THandle): Boolean;
  external 'CloseHandle@kernel32.dll stdcall';

function WaitForClientExit: Boolean;
var
  PID: Integer;
  Client: THandle;
begin
  Result := True;
  PID := StrToIntDef(ExpandConstant('{param:CLIENTPID|0}'), 0);
  if PID <= 0 then Exit;
  Client := OpenProcess($00100000, False, PID);
  if Client = 0 then Exit;  // Usually already closed. Restart Manager also checks locked files.
  try
    Result := WaitForSingleObject(Client, 30000) = 0;
  finally
    CloseHandle(Client);
  end;
  if not Result then
    MsgBox('PKONE Proxy is still running. Close it and retry the update.', mbError, MB_OK);
end;

function InitializeSetup: Boolean;
begin
  Result := True;

  TempInstallLogPath := ExpandConstant('{tmp}\{#InstallLogFileName}');
  SaveStringToFile(TempInstallLogPath, '', False);

  AppendInstallLog('==================================================');
  AppendInstallLog('SETUP STARTED');
  AppendInstallLog('Temp log path: ' + TempInstallLogPath);
  AppendInstallLog('Target app path not available yet during InitializeSetup');
  AppendInstallLog('==================================================');

  if IsInPlaceUpdate then
  begin
    Result := WaitForClientExit;
    Exit;
  end;

  AppendInstallLog('STEP 1: Stop old services / processes / tasks');
  StopAllRelatedServices;
  KillAllRelatedProcesses;
  DeleteAllScheduledTasks;

  AppendInstallLog('STEP 2: Uninstall old versions');
  UninstallOldVersions;

  AppendInstallLog('STEP 3: Cleanup after uninstall');
  StopAllRelatedServices;
  KillAllRelatedProcesses;
  DeleteAllScheduledTasks;

  AppendInstallLog('STEP 4: Run cleanup BAT');
  if not RunCleanupBat then
  begin
    AppendInstallLog('SETUP ABORTED because cleanup BAT failed');
    Result := False;
    Exit;
  end;

  AppendInstallLog('InitializeSetup completed successfully');
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssInstall then
  begin
    AppendInstallLog('=== ssInstall STARTED ===');
    AppendInstallLog('Resolved app path: ' + ExpandConstant('{app}'));
    AppendInstallLog('File installation phase is starting');
    if not IsInPlaceUpdate then
    begin
      StopAllRelatedServices;
      KillAllRelatedProcesses;
      DeleteAllScheduledTasks;
    end;
  end
  else if CurStep = ssPostInstall then
  begin
    AppendInstallLog('=== ssPostInstall STARTED ===');
    AppendInstallLog('File installation phase completed successfully');

    FinalizeInstallLogToApp;
    AppendLogToFile(ExpandConstant('{app}\{#InstallLogFileName}'), 'Final app log written successfully');
  end
  else if CurStep = ssDone then
  begin
    AppendInstallLog('=== ssDone ===');
    AppendInstallLog('Setup finished successfully');
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  UninstallLogPath: string;
begin
  UninstallLogPath := ExpandConstant('{app}\{#InstallLogFileName}');

  if CurUninstallStep = usUninstall then
  begin
    SaveStringToFile(UninstallLogPath, #13#10 + '==================================================' + #13#10, True);
    AppendLogToFile(UninstallLogPath, 'UNINSTALL STARTED');

    AppendLogToFile(UninstallLogPath, 'Stopping services');
    StopAllRelatedServices;

    AppendLogToFile(UninstallLogPath, 'Killing processes');
    KillAllRelatedProcesses;

    AppendLogToFile(UninstallLogPath, 'Deleting scheduled tasks');
    DeleteAllScheduledTasks;

    AppendLogToFile(UninstallLogPath, 'Removing services');
    RemoveAllRelatedServices;

    AppendLogToFile(UninstallLogPath, 'Uninstall cleanup completed');
  end;
end;
