# TailstrikeBrowser Native Windows GUI Builder (WPF / XAML — zero external dependencies)
# Double-click "TailstrikeBrowser Builder.vbs" (silent) or "TailstrikeBrowser Builder.bat" (fallback).

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $ScriptDir) { $ScriptDir = (Get-Location).Path }
$ErrorLogPath = Join-Path $ScriptDir 'builder-error.log'

function Show-FatalError {
  param([string]$Message)
  try {
    $stamp = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
    Add-Content -Path $ErrorLogPath -Value "[$stamp] $Message`r`n" -Encoding UTF8
  } catch {}
  try {
    Add-Type -AssemblyName System.Windows.Forms -ErrorAction Stop
    [System.Windows.Forms.MessageBox]::Show($Message, 'TailstrikeBrowser Builder Error', [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Error) | Out-Null
  } catch {
    try {
      $ws = New-Object -ComObject WScript.Shell
      $ws.Popup($Message, 0, 'TailstrikeBrowser Builder Error', 16) | Out-Null
    } catch {}
  }
}

try {
  $ErrorActionPreference = 'Stop'

  # Require STA for WPF
  if ([System.Threading.Thread]::CurrentThread.ApartmentState -ne 'STA') {
    Show-FatalError "TailstrikeBrowser Builder must run in STA mode.`r`nPlease launch using 'TailstrikeBrowser Builder.vbs' or 'TailstrikeBrowser Builder.bat' (which pass -STA)."
    exit 1
  }

  Add-Type -AssemblyName PresentationFramework
  Add-Type -AssemblyName PresentationCore
  Add-Type -AssemblyName WindowsBase
  Add-Type -AssemblyName System.Windows.Forms

  Set-Location -Path $ScriptDir

  $InstallerPath = Join-Path $ScriptDir 'dist\TailstrikeBrowser-Setup-1.0.0.exe'
  $script:ActiveProcess = $null
  $script:ActiveLabel = ''
  $script:LastExitSignaled = $false
  $script:LogQueue = New-Object 'System.Collections.Concurrent.ConcurrentQueue[string]'
  $script:StdoutReader = $null
  $script:StderrReader = $null

  [xml]$Xaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="TailstrikeBrowser Builder"
        Width="780" Height="680"
        MinWidth="680" MinHeight="560"
        WindowStartupLocation="CenterScreen"
        Background="#061418"
        Foreground="#E6FBF9"
        FontFamily="Segoe UI">
  <Window.Resources>
    <Style TargetType="Button" x:Key="CbBtn">
      <Setter Property="Background" Value="#0A3A3E"/>
      <Setter Property="Foreground" Value="#F0FDFA"/>
      <Setter Property="BorderBrush" Value="#14FFE8"/>
      <Setter Property="BorderThickness" Value="1"/>
      <Setter Property="Padding" Value="14,9"/>
      <Setter Property="FontSize" Value="12.5"/>
      <Setter Property="FontWeight" Value="SemiBold"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="bdr"
                    Background="{TemplateBinding Background}"
                    BorderBrush="{TemplateBinding BorderBrush}"
                    BorderThickness="{TemplateBinding BorderThickness}"
                    CornerRadius="8"
                    Padding="{TemplateBinding Padding}">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="bdr" Property="Background" Value="#116066"/>
                <Setter TargetName="bdr" Property="BorderBrush" Value="#7FFFF4"/>
              </Trigger>
              <Trigger Property="IsPressed" Value="True">
                <Setter TargetName="bdr" Property="Background" Value="#168A8E"/>
              </Trigger>
              <Trigger Property="IsEnabled" Value="False">
                <Setter TargetName="bdr" Property="Opacity" Value="0.42"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <Style TargetType="Button" x:Key="CbPrimaryBtn" BasedOn="{StaticResource CbBtn}">
      <Setter Property="Background">
        <Setter.Value>
          <LinearGradientBrush StartPoint="0,0" EndPoint="0,1">
            <GradientStop Color="#16A8A8" Offset="0"/>
            <GradientStop Color="#0D7A7D" Offset="1"/>
          </LinearGradientBrush>
        </Setter.Value>
      </Setter>
      <Setter Property="BorderBrush" Value="#5AFFF2"/>
      <Setter Property="Foreground" Value="#FFFFFF"/>
    </Style>

    <Style TargetType="TextBox" x:Key="CbInput">
      <Setter Property="Background" Value="#042226"/>
      <Setter Property="Foreground" Value="#E6FBF9"/>
      <Setter Property="BorderBrush" Value="#1F7E82"/>
      <Setter Property="BorderThickness" Value="1"/>
      <Setter Property="Padding" Value="8,5"/>
      <Setter Property="FontSize" Value="12"/>
      <Setter Property="CaretBrush" Value="#14FFE8"/>
    </Style>

    <Style TargetType="PasswordBox" x:Key="CbPass">
      <Setter Property="Background" Value="#042226"/>
      <Setter Property="Foreground" Value="#E6FBF9"/>
      <Setter Property="BorderBrush" Value="#1F7E82"/>
      <Setter Property="BorderThickness" Value="1"/>
      <Setter Property="Padding" Value="8,5"/>
      <Setter Property="FontSize" Value="12"/>
      <Setter Property="CaretBrush" Value="#14FFE8"/>
    </Style>
  </Window.Resources>

  <Grid>
    <Grid.RowDefinitions>
      <RowDefinition Height="Auto"/>
      <RowDefinition Height="*"/>
      <RowDefinition Height="Auto"/>
    </Grid.RowDefinitions>

    <Border Grid.Row="0" Padding="20,14" BorderBrush="#14FFE8" BorderThickness="0,0,0,1">
      <Border.Background>
        <LinearGradientBrush StartPoint="0,0" EndPoint="0,1">
          <GradientStop Color="#0E7C82" Offset="0"/>
          <GradientStop Color="#0A6368" Offset="1"/>
        </LinearGradientBrush>
      </Border.Background>
      <Grid>
        <Grid.ColumnDefinitions>
          <ColumnDefinition Width="*"/>
          <ColumnDefinition Width="Auto"/>
        </Grid.ColumnDefinitions>
        <StackPanel>
          <TextBlock Text="TailstrikeBrowser Builder" FontSize="20" FontWeight="Bold" Foreground="#FFFFFF"/>
          <TextBlock Text="One-click Castlabs ECS build, VMP signing &amp; launcher (Windows)" FontSize="11.5" Foreground="#CCFBF1" Margin="0,2,0,0"/>
        </StackPanel>
        <StackPanel Grid.Column="1" Orientation="Horizontal" VerticalAlignment="Center">
          <Border Background="#053439" BorderBrush="#26FFF0" BorderThickness="1" CornerRadius="12" Padding="10,4" Margin="0,0,10,0">
            <TextBlock Text="v1.0.0" FontSize="11" FontWeight="Bold" Foreground="#26FFF0"/>
          </Border>
          <Button x:Name="BtnRefresh" Style="{StaticResource CbBtn}" Content="Refresh Checks" Padding="12,6" FontSize="11.5"/>
        </StackPanel>
      </Grid>
    </Border>

    <ScrollViewer Grid.Row="1" VerticalScrollBarVisibility="Auto" Padding="18,14">
      <StackPanel>

        <TextBlock Text="ENVIRONMENT STATUS" FontSize="10.5" FontWeight="Bold" Foreground="#26FFF0" Margin="0,0,0,8"/>
        <UniformGrid Columns="3" Margin="0,0,0,14">
          <Border x:Name="PillNode" Background="#092126" BorderBrush="#1F7E82" BorderThickness="1" CornerRadius="8" Padding="10,8" Margin="0,0,8,8">
            <StackPanel>
              <TextBlock Text="Node.js" FontSize="11" Foreground="#94A3B8"/>
              <TextBlock x:Name="TxtNode" Text="Checking..." FontSize="12" FontWeight="Bold" Foreground="#E6FBF9" Margin="0,2,0,0"/>
            </StackPanel>
          </Border>
          <Border x:Name="PillNpm" Background="#092126" BorderBrush="#1F7E82" BorderThickness="1" CornerRadius="8" Padding="10,8" Margin="0,0,8,8">
            <StackPanel>
              <TextBlock Text="npm" FontSize="11" Foreground="#94A3B8"/>
              <TextBlock x:Name="TxtNpm" Text="Checking..." FontSize="12" FontWeight="Bold" Foreground="#E6FBF9" Margin="0,2,0,0"/>
            </StackPanel>
          </Border>
          <Border x:Name="PillModules" Background="#092126" BorderBrush="#1F7E82" BorderThickness="1" CornerRadius="8" Padding="10,8" Margin="0,0,0,8">
            <StackPanel>
              <TextBlock Text="Dependencies (node_modules)" FontSize="11" Foreground="#94A3B8"/>
              <TextBlock x:Name="TxtModules" Text="Checking..." FontSize="12" FontWeight="Bold" Foreground="#E6FBF9" Margin="0,2,0,0"/>
            </StackPanel>
          </Border>
          <Border x:Name="PillPython" Background="#092126" BorderBrush="#1F7E82" BorderThickness="1" CornerRadius="8" Padding="10,8" Margin="0,0,8,0">
            <StackPanel>
              <TextBlock Text="Python 3" FontSize="11" Foreground="#94A3B8"/>
              <TextBlock x:Name="TxtPython" Text="Checking..." FontSize="12" FontWeight="Bold" Foreground="#E6FBF9" Margin="0,2,0,0"/>
            </StackPanel>
          </Border>
          <Border x:Name="PillEvs" Background="#092126" BorderBrush="#1F7E82" BorderThickness="1" CornerRadius="8" Padding="10,8" Margin="0,0,8,0">
            <StackPanel>
              <TextBlock Text="Castlabs EVS" FontSize="11" Foreground="#94A3B8"/>
              <TextBlock x:Name="TxtEvs" Text="Checking..." FontSize="12" FontWeight="Bold" Foreground="#E6FBF9" Margin="0,2,0,0"/>
            </StackPanel>
          </Border>
          <Border x:Name="PillInstaller" Background="#092126" BorderBrush="#1F7E82" BorderThickness="1" CornerRadius="8" Padding="10,8">
            <StackPanel>
              <TextBlock Text="Built Installer (.exe)" FontSize="11" Foreground="#94A3B8"/>
              <TextBlock x:Name="TxtInstaller" Text="Checking..." FontSize="12" FontWeight="Bold" Foreground="#E6FBF9" Margin="0,2,0,0"/>
            </StackPanel>
          </Border>
        </UniformGrid>

        <TextBlock Text="BUILD &amp; RUN ACTIONS" FontSize="10.5" FontWeight="Bold" Foreground="#26FFF0" Margin="0,4,0,8"/>
        <UniformGrid Columns="2" Margin="0,0,0,8">
          <Button x:Name="BtnInstall" Style="{StaticResource CbBtn}" Content="1. Install Dependencies (npm install)" Margin="0,0,8,8"/>
          <Button x:Name="BtnBuild" Style="{StaticResource CbPrimaryBtn}" Content="2. Build Installer (.exe + VMP Sign)" Margin="0,0,0,8"/>
          <Button x:Name="BtnBuildNoSign" Style="{StaticResource CbBtn}" Content="Build Without Signing (SKIP_VMP_SIGN)" Margin="0,0,8,8"/>
          <Button x:Name="BtnRunDev" Style="{StaticResource CbBtn}" Content="Run TailstrikeBrowser (Dev Mode)" Margin="0,0,0,8"/>
          <Button x:Name="BtnOpenDist" Style="{StaticResource CbBtn}" Content="Open dist\ Folder" Margin="0,0,8,0"/>
          <Button x:Name="BtnLaunchInstaller" Style="{StaticResource CbPrimaryBtn}" Content="Launch Installer (.exe)" Margin="0,0,0,0"/>
        </UniformGrid>

        <Border Background="#092126" BorderBrush="#1F7E82" BorderThickness="1" CornerRadius="8" Padding="12,10" Margin="0,8,0,12">
          <StackPanel>
            <Grid Margin="0,0,0,6">
              <TextBlock x:Name="TxtStatus" Text="Ready. Select an action above." FontSize="12" Foreground="#CCFBF1" VerticalAlignment="Center"/>
              <Button x:Name="BtnStop" Style="{StaticResource CbBtn}" Content="Stop Task" HorizontalAlignment="Right" Padding="10,3" FontSize="11" Visibility="Collapsed"/>
            </Grid>
            <ProgressBar x:Name="BuildProgress" Height="7" Minimum="0" Maximum="100" Value="0" Background="#042226" Foreground="#14FFE8" BorderThickness="0"/>
          </StackPanel>
        </Border>

        <Expander Header="  Castlabs EVS Account Signup / Re-auth (for VMP Signing)" IsExpanded="False"
                  Foreground="#26FFF0" FontWeight="SemiBold" FontSize="12.5"
                  Background="#081E23" BorderBrush="#1F7E82" BorderThickness="1" Padding="10" Margin="0,0,0,12">
          <StackPanel Margin="4,10,4,4">
            <TextBlock Text="Username must NOT contain spaces (e.g. gavin_young, not Gavin Young)." FontSize="11" Foreground="#FCD34D" Margin="0,0,0,8"/>
            <UniformGrid Columns="2" Margin="0,0,0,6">
              <StackPanel Margin="0,0,8,6">
                <TextBlock Text="Email Address" FontSize="11" Foreground="#94A3B8" Margin="0,0,0,3"/>
                <TextBox x:Name="EvsEmail" Style="{StaticResource CbInput}"/>
              </StackPanel>
              <StackPanel Margin="0,0,0,6">
                <TextBlock Text="Username (no spaces!)" FontSize="11" Foreground="#94A3B8" Margin="0,0,0,3"/>
                <TextBox x:Name="EvsUser" Style="{StaticResource CbInput}"/>
              </StackPanel>
              <StackPanel Margin="0,0,8,6">
                <TextBlock Text="First Name" FontSize="11" Foreground="#94A3B8" Margin="0,0,0,3"/>
                <TextBox x:Name="EvsFirst" Style="{StaticResource CbInput}"/>
              </StackPanel>
              <StackPanel Margin="0,0,0,6">
                <TextBlock Text="Last Name" FontSize="11" Foreground="#94A3B8" Margin="0,0,0,3"/>
                <TextBox x:Name="EvsLast" Style="{StaticResource CbInput}"/>
              </StackPanel>
              <StackPanel Margin="0,0,8,6">
                <TextBlock Text="Organization" FontSize="11" Foreground="#94A3B8" Margin="0,0,0,3"/>
                <TextBox x:Name="EvsOrg" Style="{StaticResource CbInput}"/>
              </StackPanel>
              <StackPanel Margin="0,0,0,6">
                <TextBlock Text="Password" FontSize="11" Foreground="#94A3B8" Margin="0,0,0,3"/>
                <PasswordBox x:Name="EvsPass" Style="{StaticResource CbPass}"/>
              </StackPanel>
            </UniformGrid>
            <TextBlock x:Name="EvsValidation" Text="" FontSize="11" Foreground="#FDA4AF" Margin="0,0,0,6"/>
            <StackPanel Orientation="Horizontal">
              <Button x:Name="BtnEvsSignup" Style="{StaticResource CbPrimaryBtn}" Content="Sign Up (EVS)" Margin="0,0,8,0"/>
              <Button x:Name="BtnEvsReauth" Style="{StaticResource CbBtn}" Content="Re-auth (EVS)" Margin="0,0,8,0"/>
              <Button x:Name="BtnEvsInstall" Style="{StaticResource CbBtn}" Content="Install / Upgrade castlabs-evs"/>
            </StackPanel>
          </StackPanel>
        </Expander>

        <Expander x:Name="LogExpander" Header="  Build Log" IsExpanded="False"
                  Foreground="#26FFF0" FontWeight="SemiBold" FontSize="12.5"
                  Background="#081E23" BorderBrush="#1F7E82" BorderThickness="1" Padding="8">
          <StackPanel>
            <StackPanel Orientation="Horizontal" HorizontalAlignment="Right" Margin="0,4,0,6">
              <Button x:Name="BtnClearLog" Style="{StaticResource CbBtn}" Content="Clear Log" Padding="10,4" FontSize="11"/>
            </StackPanel>
            <TextBox x:Name="TxtLog" IsReadOnly="True" TextWrapping="Wrap" VerticalScrollBarVisibility="Auto"
                     Height="200" Background="#031114" Foreground="#D1FAE5" BorderBrush="#145E63"
                     FontFamily="Consolas" FontSize="11.5" Padding="8"/>
          </StackPanel>
        </Expander>

      </StackPanel>
    </ScrollViewer>

    <Border Grid.Row="2" Background="#04191D" BorderBrush="#145E63" BorderThickness="0,1,0,0" Padding="18,8">
      <Grid>
        <TextBlock x:Name="TxtPath" Text="" FontSize="10.5" Foreground="#64748B" VerticalAlignment="Center"/>
        <TextBlock Text="TailstrikeBrowser - Electron + Castlabs ECS" FontSize="10.5" Foreground="#4FD1C5" HorizontalAlignment="Right" VerticalAlignment="Center"/>
      </Grid>
    </Border>
  </Grid>
</Window>
'@

  $Reader = New-Object System.Xml.XmlNodeReader $Xaml
  $Window = [Windows.Markup.XamlReader]::Load($Reader)

  $Names = @(
    'BtnRefresh','PillNode','TxtNode','PillNpm','TxtNpm','PillModules','TxtModules',
    'PillPython','TxtPython','PillEvs','TxtEvs','PillInstaller','TxtInstaller',
    'BtnInstall','BtnBuild','BtnBuildNoSign','BtnRunDev','BtnOpenDist','BtnLaunchInstaller',
    'TxtStatus','BtnStop','BuildProgress','EvsEmail','EvsUser','EvsFirst','EvsLast',
    'EvsOrg','EvsPass','EvsValidation','BtnEvsSignup','BtnEvsReauth','BtnEvsInstall',
    'LogExpander','BtnClearLog','TxtLog','TxtPath'
  )
  $UI = @{}
  foreach ($n in $Names) { $UI[$n] = $Window.FindName($n) }
  $UI.TxtPath.Text = $ScriptDir

  function Set-Pill {
    param($Border, $Label, [string]$Text, [string]$State)
    $Label.Text = $Text
    switch ($State) {
      'ok'    { $Border.BorderBrush = '#10B981'; $Label.Foreground = '#6EE7B7' }
      'warn'  { $Border.BorderBrush = '#F59E0B'; $Label.Foreground = '#FCD34D' }
      'error' { $Border.BorderBrush = '#EF4444'; $Label.Foreground = '#FCA5A5' }
      default { $Border.BorderBrush = '#1F7E82'; $Label.Foreground = '#E6FBF9' }
    }
  }

  function Append-Log {
    param([string]$Line)
    if ([string]::IsNullOrEmpty($Line)) { return }
    $UI.TxtLog.AppendText($Line + [Environment]::NewLine)
    $UI.TxtLog.ScrollToEnd()
  }

  function Set-Busy {
    param([bool]$Busy, [string]$StatusText)
    $UI.BtnInstall.IsEnabled = -not $Busy
    $UI.BtnBuild.IsEnabled = -not $Busy
    $UI.BtnBuildNoSign.IsEnabled = -not $Busy
    $UI.BtnRunDev.IsEnabled = -not $Busy
    $UI.BtnEvsSignup.IsEnabled = -not $Busy
    $UI.BtnEvsReauth.IsEnabled = -not $Busy
    $UI.BtnEvsInstall.IsEnabled = -not $Busy
    $UI.BuildProgress.IsIndeterminate = $Busy
    if (-not $Busy) { $UI.BuildProgress.Value = 0 }
    if ($Busy) { $UI.BtnStop.Visibility = 'Visible' } else { $UI.BtnStop.Visibility = 'Collapsed' }
    if ($StatusText) { $UI.TxtStatus.Text = $StatusText }
  }

  function Get-PythonCmd {
    foreach ($c in @('python', 'py', 'python3')) {
      if (Get-Command $c -ErrorAction SilentlyContinue) { return $c }
    }
    return $null
  }

  function Update-Checks {
    $ErrorActionPreference = 'Continue'
    $nodeVer = ''
    try { $nodeVer = (& node -v 2>$null | Out-String).Trim() } catch {}
    if ($nodeVer) { Set-Pill $UI.PillNode $UI.TxtNode "OK ($nodeVer)" 'ok' }
    else { Set-Pill $UI.PillNode $UI.TxtNode 'Missing' 'error' }

    $npmVer = ''
    try { $npmVer = (& npm -v 2>$null | Out-String).Trim() } catch {}
    if ($npmVer) { Set-Pill $UI.PillNpm $UI.TxtNpm "OK (v$npmVer)" 'ok' }
    else { Set-Pill $UI.PillNpm $UI.TxtNpm 'Missing' 'error' }

    if (Test-Path (Join-Path $ScriptDir 'node_modules')) {
      Set-Pill $UI.PillModules $UI.TxtModules 'Installed' 'ok'
    } else {
      Set-Pill $UI.PillModules $UI.TxtModules 'Not installed' 'warn'
    }

    $pyCmd = Get-PythonCmd
    $pyVer = ''
    if ($pyCmd) {
      try { $pyVer = (& $pyCmd --version 2>&1 | Out-String).Trim() } catch {}
    }
    if ($pyVer) { Set-Pill $UI.PillPython $UI.TxtPython $pyVer 'ok' }
    else { Set-Pill $UI.PillPython $UI.TxtPython 'Not found' 'warn' }

    $evsOk = $false
    if ($pyCmd) {
      try {
        & $pyCmd -c "import castlabs_evs" 2>$null | Out-Null
        if ($LASTEXITCODE -eq 0) { $evsOk = $true }
      } catch {}
    }
    if ($evsOk) { Set-Pill $UI.PillEvs $UI.TxtEvs 'Ready' 'ok' }
    else { Set-Pill $UI.PillEvs $UI.TxtEvs 'Not installed' 'warn' }

    if (Test-Path $InstallerPath) {
      $szMb = [Math]::Round(((Get-Item $InstallerPath).Length / 1MB), 1)
      Set-Pill $UI.PillInstaller $UI.TxtInstaller "Ready ($szMb MB)" 'ok'
      $UI.BtnLaunchInstaller.IsEnabled = $true
    } else {
      Set-Pill $UI.PillInstaller $UI.TxtInstaller 'Not built yet' 'warn'
      $UI.BtnLaunchInstaller.IsEnabled = $false
    }
  }

  # Thread-safe DispatcherTimer polls stdout/stderr on UI thread (avoids PS5.1 ThreadPool Runspace crashes!)
  $script:StdoutTask = $null
  $script:StderrTask = $null
  $PollTimer = New-Object System.Windows.Threading.DispatcherTimer
  $PollTimer.Interval = [TimeSpan]::FromMilliseconds(120)
  $PollTimer.Add_Tick({
    if ($null -eq $script:ActiveProcess) { return }

    if ($null -ne $script:StdoutTask -and $script:StdoutTask.IsCompleted) {
      try {
        $line = $script:StdoutTask.Result
        if ($null -ne $line) {
          Append-Log $line
          $script:StdoutTask = $script:ActiveProcess.StandardOutput.ReadLineAsync()
        } else {
          $script:StdoutTask = $null
        }
      } catch {
        $script:StdoutTask = $null
      }
    }

    if ($null -ne $script:StderrTask -and $script:StderrTask.IsCompleted) {
      try {
        $line = $script:StderrTask.Result
        if ($null -ne $line) {
          Append-Log $line
          $script:StderrTask = $script:ActiveProcess.StandardError.ReadLineAsync()
        } else {
          $script:StderrTask = $null
        }
      } catch {
        $script:StderrTask = $null
      }
    }

    if ($script:ActiveProcess.HasExited -and $null -eq $script:StdoutTask -and $null -eq $script:StderrTask) {
      $code = $script:ActiveProcess.ExitCode
      $lbl = $script:ActiveLabel
      $script:ActiveProcess.Dispose()
      $script:ActiveProcess = $null
      $UI.EvsPass.Clear()
      if ($code -eq 0) {
        Set-Busy $false "$lbl finished successfully."
        Append-Log "=== Done (exit 0) ==="
      } else {
        Set-Busy $false "$lbl exited with code $code."
        Append-Log "=== Failed (exit $code) ==="
      }
      Update-Checks
    }
  })

  function Run-AsyncCommand {
    param([string]$Label, [string]$CommandLine)
    if ($null -ne $script:ActiveProcess -and -not $script:ActiveProcess.HasExited) {
      Append-Log '[Busy] Another command is already running.'
      return
    }
    $UI.LogExpander.IsExpanded = $true
    $script:ActiveLabel = $Label
    Set-Busy $true "$Label..."
    Append-Log "=== $Label ==="
    Append-Log "> $CommandLine"

    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = 'cmd.exe'
    $psi.Arguments = "/c $CommandLine"
    $psi.WorkingDirectory = $ScriptDir
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.CreateNoWindow = $true

    try {
      $proc = [System.Diagnostics.Process]::Start($psi)
      $script:ActiveProcess = $proc
      $script:StdoutTask = $proc.StandardOutput.ReadLineAsync()
      $script:StderrTask = $proc.StandardError.ReadLineAsync()
    } catch {
      $script:ActiveProcess = $null
      Append-Log "Error: $($_.Exception.Message)"
      Set-Busy $false "Failed to start: $Label"
    }
  }

  $UI.BtnRefresh.Add_Click({ Update-Checks })
  $UI.BtnInstall.Add_Click({ Run-AsyncCommand 'Install Dependencies' 'npm install' })
  $UI.BtnBuild.Add_Click({ Run-AsyncCommand 'Build Installer (.exe + VMP Sign)' 'npm run build' })
  $UI.BtnBuildNoSign.Add_Click({ Run-AsyncCommand 'Build Without Signing' 'npm run build:nosign' })
  $UI.BtnRunDev.Add_Click({ Run-AsyncCommand 'Run TailstrikeBrowser (Dev)' 'npm start' })

  $UI.BtnOpenDist.Add_Click({
    $dist = Join-Path $ScriptDir 'dist'
    if (-not (Test-Path $dist)) { New-Item -ItemType Directory -Path $dist | Out-Null }
    Start-Process 'explorer.exe' -ArgumentList "`"$dist`""
  })

  $UI.BtnLaunchInstaller.Add_Click({
    if (Test-Path $InstallerPath) {
      Start-Process -FilePath $InstallerPath
    } else {
      Update-Checks
    }
  })

  $UI.BtnClearLog.Add_Click({ $UI.TxtLog.Clear() })

  $UI.BtnStop.Add_Click({
    if ($null -ne $script:ActiveProcess -and -not $script:ActiveProcess.HasExited) {
      try {
        & taskkill /T /F /PID $script:ActiveProcess.Id 2>$null | Out-Null
      } catch {}
      Append-Log '[Stopped by user]'
    }
  })

  $UI.EvsUser.Add_TextChanged({
    if ($UI.EvsUser.Text -match '\s') {
      $UI.EvsValidation.Text = 'Username cannot contain spaces! Use letters, numbers, or underscores (e.g. gavin_young).'
    } else {
      $UI.EvsValidation.Text = ''
    }
  })

  $UI.BtnEvsInstall.Add_Click({
    $py = Get-PythonCmd
    if (-not $py) {
      $UI.EvsValidation.Text = 'Python 3 not found. Please install Python 3 first.'
      return
    }
    Run-AsyncCommand 'Install / Upgrade castlabs-evs' "$py -m pip install --upgrade castlabs-evs"
  })

  $UI.BtnEvsReauth.Add_Click({
    $py = Get-PythonCmd
    if (-not $py) {
      $UI.EvsValidation.Text = 'Python 3 not found. Please install Python 3 first.'
      return
    }
    Start-Process 'cmd.exe' -ArgumentList "/k $py -m castlabs_evs.account reauth" -WorkingDirectory $ScriptDir
    Append-Log 'Opened EVS re-auth prompt.'
  })

  $UI.BtnEvsSignup.Add_Click({
    $py = Get-PythonCmd
    if (-not $py) {
      $UI.EvsValidation.Text = 'Python 3 not found. Please install Python 3 first.'
      return
    }
    $email = $UI.EvsEmail.Text.Trim()
    $user  = $UI.EvsUser.Text.Trim()
    $first = $UI.EvsFirst.Text.Trim()
    $last  = $UI.EvsLast.Text.Trim()
    $org   = $UI.EvsOrg.Text.Trim()
    $pass  = $UI.EvsPass.Password

    if (-not $email -or -not $user -or -not $first -or -not $last -or -not $pass) {
      $UI.EvsValidation.Text = 'Please fill in Email, Username, First Name, Last Name, and Password.'
      return
    }
    if ($user -match '\s') {
      $UI.EvsValidation.Text = 'Username cannot contain spaces! Remove spaces and try again.'
      return
    }
    $UI.EvsValidation.Text = ''
    $UI.LogExpander.IsExpanded = $true
    $script:ActiveLabel = 'EVS Account Signup'
    Set-Busy $true 'Submitting Castlabs EVS signup...'
    Append-Log "=== EVS Account Signup (username: $user) ==="

    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $py
    $psi.Arguments = '-m castlabs_evs.account signup'
    $psi.WorkingDirectory = $ScriptDir
    $psi.UseShellExecute = $false
    $psi.RedirectStandardInput = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.CreateNoWindow = $true

    try {
      $proc = [System.Diagnostics.Process]::Start($psi)
      $script:ActiveProcess = $proc
      $script:StdoutTask = $proc.StandardOutput.ReadLineAsync()
      $script:StderrTask = $proc.StandardError.ReadLineAsync()
      $sw = $proc.StandardInput
      $sw.WriteLine($email)
      $sw.WriteLine($first)
      $sw.WriteLine($last)
      if ($org) { $sw.WriteLine($org) } else { $sw.WriteLine('N/A') }
      $sw.WriteLine($user)
      $sw.WriteLine($pass)
      $sw.WriteLine($pass)
      $sw.Close()
    } catch {
      $script:ActiveProcess = $null
      Append-Log "Error: $($_.Exception.Message)"
      Set-Busy $false 'EVS signup failed to start.'
    }
  })

  $Window.Add_Loaded({
    Update-Checks
    $PollTimer.Start()
  })
  $Window.Add_Closing({
    $PollTimer.Stop()
  })

  [void]$Window.ShowDialog()
} catch {
  $line = ''
  if ($_.InvocationInfo -and $_.InvocationInfo.ScriptLineNumber) {
    $line = " (Line $($_.InvocationInfo.ScriptLineNumber))"
  }
  $detail = "$($_.Exception.GetType().FullName): $($_.Exception.Message)$line`r`n$($_.ScriptStackTrace)"
  Show-FatalError $detail
  exit 1
}
