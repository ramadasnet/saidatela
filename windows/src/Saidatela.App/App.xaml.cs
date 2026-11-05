using System.ComponentModel;
using System.Drawing;
using System.Windows;
using System.Windows.Interop;
using Microsoft.Win32;
using Saidatela.App.Resources;
using Saidatela.App.Ui;
using Saidatela.Core;
using Saidatela.Core.Ipc;
using Forms = System.Windows.Forms;

namespace Saidatela.App;

public partial class App : Application
{
    private Mutex? instance;
    private readonly CancellationTokenSource stopping = new();
    private AgentRuntime? runtime;
    private MainWindow? window;
    private OverlayManager? overlays;
    private Forms.NotifyIcon? tray;
    private Icon? trayIcon;
    internal bool Modal { get; private set; }
    private bool? trayAdmin;
    protected override async void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);
        Settings.Load();
        instance = new Mutex(true, @"Local\Saidatela.App", out var first);
        if (!first)
        {
            try { await InstanceRelay.Forward(e.Args); }
            catch (Exception error) when (error is IOException or OperationCanceledException or UnauthorizedAccessException)
            { MessageBox.Show(Strings.Current.error_service, Strings.Current.app_name, MessageBoxButton.OK, MessageBoxImage.Information); }
            Shutdown(); return;
        }
        Theme.Apply();
        runtime = new(Dispatcher);
        window = new(runtime); MainWindow = window;
        overlays = new(runtime, window);
        using (var stream = typeof(App).Assembly.GetManifestResourceStream("Saidatela.App.Resources.Saidatela.ico")!)
        using (var icon = new Icon(stream)) trayIcon = (Icon)icon.Clone();
        tray = new Forms.NotifyIcon { Icon = trayIcon, Text = Strings.Current.app_name, Visible = true };
        tray.MouseClick += (_, args) => { if (args.Button == Forms.MouseButtons.Left) Open(); };
        tray.BalloonTipClicked += (_, _) => Open();
        UpdateMenu();
        runtime.Updated += Updated;
        Strings.Current.PropertyChanged += LanguageChanged;
        SystemEvents.UserPreferenceChanged += PreferenceChanged;
        SystemEvents.DisplaySettingsChanged += DisplayChanged;
        SessionEnding += (_, _) => ExitWindows();
        _ = InstanceRelay.Listen(args => Dispatcher.InvokeAsync(() => Arguments(args)), stopping.Token);
        runtime.Start();
        Arguments(e.Args, !e.Args.Contains("--background", StringComparer.OrdinalIgnoreCase));
    }
    private void Arguments(string[] args, bool show = true)
    {
        foreach (var arg in args)
            if (Uri.TryCreate(arg, UriKind.Absolute, out var uri) && uri.Scheme.Equals(BuildConfig.PairScheme, StringComparison.OrdinalIgnoreCase) && uri.Host.Equals("pair", StringComparison.OrdinalIgnoreCase))
            { window?.Prefill(uri); show = true; }
        if (show) Open();
    }
    internal void Open() { overlays?.Hide(); window?.Open(); }
    private void Updated()
    {
        if (runtime is null) return;
        window?.Updated();
        overlays?.Update();
        if (trayAdmin != runtime.View.IsAdminAccount) UpdateMenu();
        if (runtime.Connected) foreach (var notice in runtime.View.Notifications) Notify(notice);
    }
    private void Notify(AgentNotification notice)
    {
        if (tray is null) return;
        var s = Strings.Current;
        var minutes = notice.Args.TryGetValue("minutes", out var text) && int.TryParse(text, out var parsed) ? parsed : 0;
        var (title, body) = notice.Kind switch
        {
            "allowance_warning" => (s[minutes <= 5 ? "notification_allowance_5_title" : "notification_allowance_15_title"], s[minutes <= 5 ? "notification_allowance_5_text" : "notification_allowance_15_text"]),
            "window_warning" => (s[minutes <= 5 ? "notification_window_5_title" : "notification_window_15_title"], s[minutes <= 5 ? "notification_window_5_text" : "notification_window_15_text"]),
            "extra_time" => (s.notification_extra_time_title, s.Plural("notification_extra_time_text", minutes)),
            _ => (s.notification_incomplete_title, s.notification_incomplete_text)
        };
        tray.ShowBalloonTip(8000, title, body, Forms.ToolTipIcon.Info);
    }
    private void UpdateMenu()
    {
        if (tray is null) return;
        var menu = new Forms.ContextMenuStrip();
        menu.Items.Add(Strings.Current.tray_open, null, (_, _) => Open());
        trayAdmin = runtime?.View.IsAdminAccount == true;
        if (trayAdmin == true)
        {
            menu.Items.Add(new Forms.ToolStripSeparator());
            menu.Items.Add(Strings.Current.tray_exit, null, async (_, _) => { if (window is not null) await window.LeaveParent(); ExitWindows(); Shutdown(); });
        }
        var previous = tray.ContextMenuStrip; tray.ContextMenuStrip = menu; previous?.Dispose();
    }
    internal void Unlock(Window owner, string purpose, Action<string?, bool> unlocked)
    {
        if (runtime is null || Modal) return;
        Modal = true;
        try
        {
            var dialog = new UnlockWindow(runtime, purpose, (token, code) => { overlays?.Pause(); unlocked(token, code); }) { Owner = owner };
            dialog.ShowDialog();
        }
        finally { Modal = false; }
    }
    private void LanguageChanged(object? sender, PropertyChangedEventArgs args) { UpdateMenu(); overlays?.RefreshLanguage(); }
    private void PreferenceChanged(object sender, UserPreferenceChangedEventArgs args) => Dispatcher.InvokeAsync(Theme.Apply);
    private void DisplayChanged(object? sender, EventArgs args) => Dispatcher.InvokeAsync(() => overlays?.DisplayChanged());
    private void ExitWindows()
    {
        overlays?.Dispose();
        if (window is not null) window.AllowClose = true;
    }
    protected override void OnExit(ExitEventArgs e)
    {
        ExitWindows();
        stopping.Cancel(); runtime?.Dispose();
        SystemEvents.UserPreferenceChanged -= PreferenceChanged;
        SystemEvents.DisplaySettingsChanged -= DisplayChanged;
        Strings.Current.PropertyChanged -= LanguageChanged;
        tray?.Dispose(); trayIcon?.Dispose();
        instance?.Dispose();
        base.OnExit(e);
    }
}
