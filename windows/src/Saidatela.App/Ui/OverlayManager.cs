using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Saidatela.App.Native;
using Saidatela.App.Resources;
using Saidatela.Core.Data.Model;
using Saidatela.Core.Domain;
using Saidatela.Core.Ipc;
using Forms = System.Windows.Forms;

namespace Saidatela.App.Ui;

internal sealed class OverlayManager(AgentRuntime runtime, MainWindow main) : IDisposable
{
    private readonly List<BlockedWindow> windows = [];
    private bool polling;
    private long lastPoll, pausedUntil;
    private TimeRequest? request;
    private string requestDate = "";
    internal void Update()
    {
        if (((App)Application.Current).Modal) return;
        var view = runtime.View;
        if (!runtime.Connected || !view.Paired || view.IsAdminAccount || !view.Protection.Active || view.Block is null || main.IsActive || Environment.TickCount64 < pausedUntil)
        { Hide(); return; }
        if (windows.Count == 0)
            foreach (var screen in Forms.Screen.AllScreens)
            {
                var window = new BlockedWindow(runtime, this, screen);
                windows.Add(window);
                window.Show();
            }
        if (requestDate != view.Allowance?.Date) { requestDate = view.Allowance?.Date ?? ""; request = null; }
        if (view.TimeRequest is { } current && current.Date == requestDate) request = current;
        foreach (var window in windows) { window.Update(view, request); window.Position(); }
        if (!((App)Application.Current).Modal)
        {
            var target = windows.FirstOrDefault(w => w.Screen.Bounds.Contains(Forms.Cursor.Position)) ?? windows[0];
            target.Activate();
            Desktop.SetForegroundWindow(new WindowInteropHelper(target).Handle);
        }
        if (view.Block.Reason == BlockReason.TimeUp && Environment.TickCount64 - lastPoll >= 10_000 && !polling) _ = Poll();
    }
    private async Task Poll()
    {
        polling = true; lastPoll = Environment.TickCount64;
        try
        {
            request = await runtime.Client.Call<TimeRequest>("currentTimeRequest", new CurrentTimeRequest());
            foreach (var window in windows) window.Update(runtime.View, request);
            if (request?.Status == "approved") await runtime.Heartbeat();
        }
        catch (Exception e) when (e is IOException or OperationCanceledException or ServiceError) { }
        finally { polling = false; }
    }
    internal async Task Ask(int minutes)
    {
        request = await runtime.Client.Call<TimeRequest>("requestTime", new RequestTimeRequest(minutes));
        foreach (var window in windows) window.Update(runtime.View, request);
    }
    internal void Pause() { pausedUntil = Environment.TickCount64 + 1500; Hide(); }
    internal void OpenMain() { Hide(); ((App)Application.Current).Open(); }
    internal void Hide()
    {
        foreach (var window in windows) window.CloseAllowed();
        windows.Clear();
    }
    internal void DisplayChanged() { Hide(); Update(); }
    internal void RefreshLanguage() { Hide(); Update(); }
    public void Dispose() => Hide();
}

internal sealed class BlockedWindow : Window
{
    internal Forms.Screen Screen { get; }
    private readonly AgentRuntime runtime;
    private readonly OverlayManager manager;
    private readonly TextBlock reason = Controls.Value("", 24);
    private readonly TextBlock appName = Controls.Value("", 16);
    private readonly StackPanel requests = new();
    private readonly ComboBox minutes = new();
    private readonly TextBlock status = Controls.Value();
    private readonly TextBlock error = Controls.Error();
    private readonly Button ask;
    private readonly Button unlock;
    private readonly Button restore;
    private readonly Queue<long> taps = new();
    private List<int> presets = [];
    private bool allowClose;

    internal BlockedWindow(AgentRuntime runtime, OverlayManager manager, Forms.Screen screen)
    {
        this.runtime = runtime; this.manager = manager; Screen = screen;
        Style = (Style)Application.Current.FindResource(typeof(Window));
        Title = Strings.Current.app_name;
        WindowStyle = WindowStyle.None; ResizeMode = ResizeMode.NoResize;
        ShowInTaskbar = false; Topmost = true;
        Background = new SolidColorBrush(Color.FromRgb(16, 24, 40));
        Foreground = Brushes.White;
        error.Foreground = new SolidColorBrush(Color.FromRgb(253, 162, 155));
        var page = new StackPanel { MaxWidth = 480, Margin = new Thickness(32), VerticalAlignment = VerticalAlignment.Center };
        page.Children.Add(new Image { Source = BitmapFrame.Create(new Uri("pack://application:,,,/Resources/Saidatela.ico")), Width = 56, Height = 56, Margin = new Thickness(0, 0, 0, 24) });
        var title = Controls.Text("blocked_title", 56); title.FontWeight = FontWeights.SemiBold; title.TextAlignment = TextAlignment.Center;
        title.Focusable = true;
        title.MouseLeftButtonUp += (_, _) => TapTitle();
        title.KeyDown += (_, args) => { if (args.Key is Key.Space or Key.Enter) { TapTitle(); args.Handled = true; } };
        page.Children.Add(title);
        reason.TextAlignment = TextAlignment.Center;
        reason.Foreground = new SolidColorBrush(Color.FromRgb(226, 232, 240));
        appName.TextAlignment = TextAlignment.Center;
        appName.Foreground = new SolidColorBrush(Color.FromRgb(148, 163, 184));
        page.Children.Add(reason); page.Children.Add(appName);
        restore = Controls.Button("blocked_open_app", manager.OpenMain, true); page.Children.Add(restore);
        var requestTitle = Controls.Text("time_request_title", 20); requestTitle.FontWeight = FontWeights.SemiBold;
        requests.Children.Add(requestTitle);
        var info = Controls.Text("time_request_text", 14); info.Foreground = reason.Foreground; requests.Children.Add(info);
        requests.Children.Add(minutes);
        ask = Controls.Button("time_request_ask", async () =>
        {
            if (minutes.SelectedItem is Choice<int> selected) await manager.Ask(selected.Value);
        }, error, true);
        requests.Children.Add(ask); requests.Children.Add(status); requests.Children.Add(error);
        requests.Margin = new Thickness(0, 24, 0, 0);
        page.Children.Add(requests);
        unlock = Controls.Button("blocked_pause", ShowUnlock);
        unlock.Visibility = Visibility.Collapsed;
        page.Children.Add(unlock);
        minutes.SelectionChanged += (_, _) => UpdateAsk();
        var layout = new Grid { Children = { page } };
        var scroll = new ScrollViewer
        {
            Content = layout,
            VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
            HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled
        };
        scroll.SizeChanged += (_, _) => layout.MinHeight = Math.Max(0, scroll.ActualHeight);
        Content = scroll;
        Closing += (_, args) => args.Cancel = !allowClose;
        PreviewKeyDown += (_, args) => { if ((args.Key == Key.F4 || args.SystemKey == Key.F4) && Keyboard.Modifiers.HasFlag(ModifierKeys.Alt)) args.Handled = true; };
        ContentRendered += (_, _) => Position();
    }
    private void TapTitle()
    {
        var now = Environment.TickCount64;
        taps.Enqueue(now);
        while (taps.Count > 0 && now - taps.Peek() > 2000) taps.Dequeue();
        if (taps.Count < 5) return;
        taps.Clear(); unlock.Visibility = Visibility.Visible;
        ShowUnlock();
    }
    private void ShowUnlock() => ((App)Application.Current).Unlock(this, "unblock", (_, _) => manager.Pause());
    internal void Position()
    {
        var bounds = Screen.Bounds;
        Desktop.SetWindowPos(new WindowInteropHelper(this).Handle, new IntPtr(-1), bounds.X, bounds.Y, bounds.Width, bounds.Height, 0x10);
    }
    internal void Update(AgentView view, TimeRequest? request)
    {
        if (view.Block is not { } block) return;
        Controls.Bind(reason, TextBlock.TextProperty, Controls.Reason(block.Reason));
        appName.Text = block.AppName ?? block.AppId ?? "";
        restore.Visibility = block.Reason == BlockReason.ProtectionIncomplete ? Visibility.Visible : Visibility.Collapsed;
        requests.Visibility = block.Reason == BlockReason.TimeUp && view.ExtraTimePresets.Count > 0 ? Visibility.Visible : Visibility.Collapsed;
        if (!presets.SequenceEqual(view.ExtraTimePresets))
        {
            presets = view.ExtraTimePresets.ToList();
            minutes.Items.Clear();
            foreach (var preset in presets) minutes.Items.Add(new Choice<int>(preset, Strings.Current.Plural("duration_minutes_long", preset)));
            if (minutes.Items.Count > 0) minutes.SelectedIndex = 0;
        }
        var s = Strings.Current;
        status.Text = request?.Status switch
        {
            "pending" => s.time_request_pending,
            "approved" => s.time_request_approved,
            "denied" => s.time_request_denied,
            "expired" => s.time_request_expired,
            _ => ""
        };
        // An approved request on a time-up block means its minutes were already spent, so the child may ask again.
        ask.IsEnabled = request?.Status is not "pending";
        minutes.IsEnabled = ask.IsEnabled;
        UpdateAsk();
    }
    private void UpdateAsk()
    {
        if (minutes.SelectedItem is Choice<int> selected) ask.Content = Strings.Current.Format("time_request_ask", selected.Value);
    }
    internal void CloseAllowed() { allowClose = true; Close(); }
}
