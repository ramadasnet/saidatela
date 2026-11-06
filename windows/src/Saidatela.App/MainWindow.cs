using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Saidatela.App.Native;
using Saidatela.App.Resources;
using Saidatela.App.Ui;
using Saidatela.Core;
using Saidatela.Core.Domain;
using Saidatela.Core.Ipc;

namespace Saidatela.App;

internal sealed class MainWindow : Window
{
    private readonly AgentRuntime runtime;
    private readonly ContentControl host = new();
    private readonly ComboBox languages = new() { MinWidth = 176 };
    private readonly TextBlock connection = Controls.Value();
    private string screen = "", subpage = "";
    private Action<AgentView>? updatePage;
    private string pairCode = "", pairServer = BuildConfig.ApiBaseUrl, pairName = Environment.MachineName;
    private string? parentToken;
    private bool parentCode, pendingReactivation, reactivating, selectingLanguage;
    private long parentExpiry;
    internal bool AllowClose { get; set; }

    internal MainWindow(AgentRuntime runtime)
    {
        this.runtime = runtime;
        Style = (Style)Application.Current.FindResource(typeof(Window));
        Width = 440; Height = 680; MinWidth = 440; MinHeight = 680;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        Icon = BitmapFrame.Create(new Uri("pack://application:,,,/Resources/Saidatela.ico"));
        Controls.Bind(this, TitleProperty, "app_name");
        var root = new DockPanel();
        var brand = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(24, 16, 24, 16) };
        brand.Children.Add(new Image { Source = Icon, Width = 32, Height = 32, Margin = new Thickness(0, 0, 12, 0) });
        var name = Controls.Text("app_name", 22); name.FontWeight = FontWeights.SemiBold; name.Margin = new Thickness(0); name.VerticalAlignment = VerticalAlignment.Center;
        brand.Children.Add(name);
        var header = new Border { BorderThickness = new Thickness(0, 0, 0, 1), Child = brand };
        header.SetResourceReference(Border.BorderBrushProperty, "LineBrush");
        DockPanel.SetDock(header, Dock.Top); root.Children.Add(header);
        var footer = new StackPanel { Margin = new Thickness(24, 8, 24, 16) };
        connection.FontSize = 12; connection.SetResourceReference(TextBlock.ForegroundProperty, "MutedBrush");
        footer.Children.Add(connection);
        footer.Children.Add(Controls.Field("language_label", languages));
        DockPanel.SetDock(footer, Dock.Bottom); root.Children.Add(footer);
        host.Margin = new Thickness(24, 24, 24, 8);
        root.Children.Add(new ScrollViewer { Content = host, VerticalScrollBarVisibility = ScrollBarVisibility.Auto, HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled });
        Content = root;
        FillLanguages();
        languages.SelectionChanged += (_, _) =>
        {
            if (!selectingLanguage && languages.SelectedItem is Choice<string?> choice) Settings.SetLanguage(choice.Value);
        };
        Strings.Current.PropertyChanged += LanguageChanged;
        SourceInitialized += (_, _) => Desktop.DarkTitleBar(new WindowInteropHelper(this).Handle, Theme.Dark);
        Activated += (_, _) => { runtime.RefreshPermissions(); Updated(); _ = runtime.Heartbeat(); };
        Closing += (_, args) =>
        {
            if (AllowClose) return;
            args.Cancel = true;
            Hide();
            _ = LeaveParent();
        };
        Render("service");
    }

    private void FillLanguages()
    {
        selectingLanguage = true;
        languages.Items.Clear();
        var s = Strings.Current;
        foreach (var choice in new[] { new Choice<string?>(null, s.language_system), new("en", s.language_en), new("de", s.language_de), new("pt-BR", s.language_pt) }) languages.Items.Add(choice);
        languages.SelectedItem = languages.Items.Cast<Choice<string?>>().First(c => c.Value == Settings.Current.Language);
        selectingLanguage = false;
    }
    private void LanguageChanged(object? sender, PropertyChangedEventArgs args) { FillLanguages(); Render(screen); }
    internal void Open()
    {
        Show();
        if (WindowState == WindowState.Minimized) WindowState = WindowState.Normal;
        Activate();
        Desktop.SetForegroundWindow(new WindowInteropHelper(this).Handle);
        _ = runtime.Heartbeat();
    }
    internal void Prefill(Uri uri)
    {
        if (!uri.Scheme.Equals(BuildConfig.PairScheme, StringComparison.OrdinalIgnoreCase) || !uri.Host.Equals("pair", StringComparison.OrdinalIgnoreCase)) return;
        try
        {
            var values = uri.Query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries)
                .Select(item => item.Split('=', 2)).Where(item => item.Length == 2)
                .GroupBy(item => Uri.UnescapeDataString(item[0]), StringComparer.OrdinalIgnoreCase)
                .ToDictionary(g => g.Key, g => Uri.UnescapeDataString(g.Last()[1].Replace('+', ' ')), StringComparer.OrdinalIgnoreCase);
            if (values.TryGetValue("code", out var code)) pairCode = UnlockPanel.Code(code);
            if (values.TryGetValue("api", out var api)) pairServer = api;
            if (!runtime.View.Paired) Render(runtime.Connected ? "pair" : "service");
        }
        catch (UriFormatException) { }
    }
    internal void Updated()
    {
        var s = Strings.Current;
        connection.Text = runtime.Connected ? s.service_running : s.service_reconnecting;
        if (parentToken is not null && Environment.TickCount64 >= parentExpiry) _ = LeaveParent();
        if (runtime.Connected && pendingReactivation && !reactivating) _ = RetryReactivation();
        if (runtime.Connected && !runtime.View.Paired) { parentToken = null; parentCode = false; pendingReactivation = false; subpage = ""; }
        var route = !runtime.Connected ? "service" : !runtime.View.Paired ? "pair"
            : runtime.View.OnboardingStep == "permissions" ? "setup" : runtime.View.OnboardingStep == "pin" ? "pin"
            : subpage.Length > 0 ? subpage : parentToken is not null ? "parent" : "home";
        if (route != screen) Render(route);
        updatePage?.Invoke(runtime.View);
    }
    private void Render(string route)
    {
        screen = route; updatePage = null;
        host.Content = route switch
        {
            "pair" => Pairing(),
            "setup" or "review" => Setup(),
            "pin" or "editPin" => Pin(),
            "parent" => ParentArea(),
            "home" => Home(),
            _ => Unavailable()
        };
        updatePage?.Invoke(runtime.View);
    }
    private UIElement Unavailable()
    {
        var page = Controls.Page("service_unavailable_title", "service_unavailable_text");
        page.Children.Add(Controls.Card(Controls.Text("service_reconnecting", 14, true)));
        return page;
    }
    private UIElement Pairing()
    {
        var page = Controls.Page("pairing_title", "pairing_subtitle");
        var code = new TextBox { Text = pairCode, MaxLength = 10, CharacterCasing = CharacterCasing.Upper, FontSize = 24, FontWeight = FontWeights.SemiBold };
        code.TextChanged += (_, _) => { UnlockPanel.NormalizeCode(code); pairCode = code.Text; };
        page.Children.Add(Controls.Field("pairing_code_label", code));
        var advanced = new Expander { Margin = new Thickness(0, 8, 0, 8), IsExpanded = pairServer != BuildConfig.ApiBaseUrl };
        Controls.Bind(advanced, HeaderedContentControl.HeaderProperty, "pairing_advanced");
        var fields = new StackPanel();
        var server = new TextBox { Text = pairServer }; server.TextChanged += (_, _) => pairServer = server.Text;
        var name = new TextBox { Text = pairName, MaxLength = 100 }; name.TextChanged += (_, _) => pairName = name.Text;
        fields.Children.Add(Controls.Field("pairing_server_label", server)); fields.Children.Add(Controls.Field("pairing_device_label", name));
        advanced.Content = fields; page.Children.Add(advanced);
        var error = Controls.Error();
        page.Children.Add(Controls.Button("pairing_submit", async () =>
        {
            if (code.Text.Length != 10) { error.Text = Strings.Current.pairing_code_format; code.Focus(); return; }
            if (!Uri.TryCreate(server.Text.Trim(), UriKind.Absolute, out var origin) || !BuildConfig.IsAllowedOrigin(origin) || origin.UserInfo.Length != 0 || origin.AbsolutePath != "/" || origin.Query.Length != 0 || origin.Fragment.Length != 0)
            { error.Text = Strings.Current.pairing_invalid_server; advanced.IsExpanded = true; server.Focus(); return; }
            await runtime.Client.Call<object>("pair", new PairIpcRequest(code.Text, origin.GetLeftPart(UriPartial.Authority), string.IsNullOrWhiteSpace(name.Text) ? Environment.MachineName : name.Text.Trim()));
            code.Clear(); pairCode = "";
            await runtime.Heartbeat();
        }, error, true));
        page.Children.Add(error);
        return page;
    }
    private UIElement Setup()
    {
        var page = Controls.Page("setup_title", "setup_subtitle");
        var account = Controls.Value(); account.FontWeight = FontWeights.SemiBold;
        var service = Controls.Text("service_running"); service.SetResourceReference(TextBlock.ForegroundProperty, "SuccessBrush");
        page.Children.Add(Controls.Card(service));
        page.Children.Add(Controls.Card(Controls.Text("setup_account_title", 16), account, Controls.Text("setup_account_text", 13, true)));
        var location = Controls.Value();
        page.Children.Add(Controls.Card(Controls.Text("permission_location_title", 16), Controls.Text("setup_location_text", 13, true), location,
            Controls.Button("setup_open_settings", () => OpenSettings("ms-settings:privacy-location"))));
        var notifications = Controls.Value();
        page.Children.Add(Controls.Card(Controls.Text("permission_notifications_title", 16), Controls.Text("permission_notifications_text", 13, true), notifications,
            Controls.Button("setup_open_settings", () => OpenSettings("ms-settings:notifications"))));
        var error = Controls.Error();
        page.Children.Add(Controls.Button(screen == "review" ? "action_back" : "action_continue", async () =>
        {
            if (screen == "review") { subpage = ""; Updated(); return; }
            runtime.RefreshPermissions();
            var missing = new List<string>(runtime.MissingPermissions ?? []);
            if (runtime.View.IsAdminAccount) missing.Add("standard_account");
            if (missing.Count > 0 && !ConfirmMissing(missing)) return;
            await runtime.Client.Call<object>("setOnboardingStep", new SetOnboardingStepRequest("pin"));
            await runtime.Heartbeat();
        }, error, true));
        page.Children.Add(error);
        updatePage = view =>
        {
            account.Text = view.IsAdminAccount ? Strings.Current.setup_account_admin : Strings.Current.setup_account_ok;
            account.SetResourceReference(TextBlock.ForegroundProperty, view.IsAdminAccount ? "WarningBrush" : "SuccessBrush");
            var missing = runtime.MissingPermissions;
            location.Text = missing is null ? Strings.Current.loading_value : missing.Contains("location") ? Strings.Current.setup_location_off : Strings.Current.setup_location_on;
            notifications.Text = missing is null ? Strings.Current.loading_value : missing.Contains("notifications") ? Strings.Current.setup_notifications_off : Strings.Current.setup_notifications_on;
        };
        return page;
    }

    private bool ConfirmMissing(List<string> missing)
    {
        var s = Strings.Current;
        var dialog = new Window
        {
            Owner = this,
            Width = 420,
            SizeToContent = SizeToContent.Height,
            ResizeMode = ResizeMode.NoResize,
            WindowStartupLocation = WindowStartupLocation.CenterOwner,
            Title = s.permissions_missing_optional_title,
            Style = (Style)Application.Current.FindResource(typeof(Window))
        };
        dialog.SourceInitialized += (_, _) => Desktop.DarkTitleBar(new WindowInteropHelper(dialog).Handle, Theme.Dark);
        var scroll = new ScrollViewer { MaxHeight = 480, VerticalScrollBarVisibility = ScrollBarVisibility.Auto, HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled };
        var content = new StackPanel { Margin = new Thickness(24) };
        var heading = new TextBlock { Text = s.permissions_missing_optional_title, FontSize = 18, FontWeight = FontWeights.SemiBold, Margin = new Thickness(0, 0, 0, 12) };
        content.Children.Add(heading);
        foreach (var id in missing)
        {
            var text = Controls.Value(s["permission_consequence_" + id]);
            text.SetResourceReference(TextBlock.ForegroundProperty, "WarningBrush");
            content.Children.Add(text);
        }
        var buttons = new StackPanel { Margin = new Thickness(0, 8, 0, 0) };
        var confirm = new Button { Content = s.permissions_continue_anyway, Margin = new Thickness(0, 0, 0, 8) };
        confirm.SetResourceReference(FrameworkElement.StyleProperty, "PrimaryButton");
        var review = new Button { Content = s.permissions_review, IsDefault = true, IsCancel = true };
        confirm.Click += (_, _) => { dialog.DialogResult = true; };
        review.Click += (_, _) => { dialog.DialogResult = false; };
        buttons.Children.Add(confirm); buttons.Children.Add(review);
        content.Children.Add(buttons);
        scroll.Content = content;
        dialog.Content = scroll;
        return dialog.ShowDialog() == true;
    }
    private static void OpenSettings(string uri) => Process.Start(new ProcessStartInfo(uri) { UseShellExecute = true });
    private UIElement Pin()
    {
        var page = Controls.Page("pin_title", "pin_subtitle");
        var pin = UnlockPanel.NewPinBox(); var confirm = UnlockPanel.NewPinBox();
        page.Children.Add(Controls.Field("pin_label_digits", pin)); page.Children.Add(Controls.Field("pin_confirm", confirm));
        var error = Controls.Error();
        page.Children.Add(Controls.Button("pin_save", async () =>
        {
            if (!PinHasher.IsValidPin(pin.Password)) { error.Text = Strings.Current.pin_error_invalid; pin.Focus(); return; }
            if (pin.Password != confirm.Password) { error.Text = Strings.Current.pin_error_mismatch; confirm.Focus(); return; }
            await runtime.Client.Call<object>("setPin", new SetPinRequest(pin.Password, parentToken));
            pin.Clear(); confirm.Clear(); subpage = ""; Updated();
        }, error, true));
        page.Children.Add(error);
        page.Children.Add(Controls.Button(screen == "pin" ? "pin_skip" : "action_back", async () =>
        {
            if (screen == "pin") await runtime.Client.Call<object>("setOnboardingStep", new SetOnboardingStepRequest("done"));
            else { subpage = ""; Updated(); }
        }, error));
        return page;
    }
    private UIElement Home()
    {
        var page = new StackPanel();
        var title = Controls.Value("", 28); title.FontWeight = FontWeights.SemiBold;
        var device = Controls.Value(); device.SetResourceReference(TextBlock.ForegroundProperty, "MutedBrush");
        page.Children.Add(title); page.Children.Add(device);
        var warning = Controls.Card(Controls.Text("notification_incomplete_title", 16), Controls.Text("home_incomplete_text", 13, true), Controls.Button("home_fix_permissions", () => { subpage = "review"; Updated(); }));
        warning.SetResourceReference(Border.BorderBrushProperty, "WarningBrush"); page.Children.Add(warning);
        var remaining = Controls.Value("", 40); remaining.FontWeight = FontWeights.SemiBold;
        var used = Controls.Value(); used.SetResourceReference(TextBlock.ForegroundProperty, "MutedBrush");
        var holiday = Controls.Text("home_holiday", 13); holiday.SetResourceReference(TextBlock.ForegroundProperty, "AccentBrush");
        page.Children.Add(Controls.Card(Controls.Text("home_time_left", 13, true), remaining, used, holiday));
        var hours = Controls.Value("", 20); var schedules = Controls.Value(); schedules.SetResourceReference(TextBlock.ForegroundProperty, "MutedBrush");
        page.Children.Add(Controls.Card(Controls.Text("home_allowed_hours", 13, true), hours, schedules));
        var protection = Controls.Value("", 20);
        var reactivate = Controls.Button("protection_reactivate", async () => await runtime.Client.Call<object>("reactivate", new ReactivateRequest()));
        page.Children.Add(Controls.Card(Controls.Text("home_protection", 13, true), protection, reactivate));
        page.Children.Add(Controls.Button("parent_area_title", () => ((App)Application.Current).Unlock(this, "parentArea", (token, code) =>
        {
            if (token is null) return;
            parentToken = token; parentCode = code; parentExpiry = Environment.TickCount64 + 15 * 60_000; subpage = ""; Updated();
        })));
        updatePage = view =>
        {
            var s = Strings.Current; var a = view.Allowance;
            title.Text = view.ChildName.Length == 0 ? s.home_title_anonymous : s.Format("home_title", view.ChildName);
            device.Text = s.Format("home_device", view.DeviceName);
            warning.Visibility = view.ProtectionIncomplete ? Visibility.Visible : Visibility.Collapsed;
            remaining.Text = a is null ? s.loading_value : Controls.Duration(a.RemainingSeconds);
            used.Text = a is null ? "" : a.ExtraSeconds > 0
                ? s.Format("home_used_with_extra", Controls.Duration(a.UsedSeconds), Controls.Duration(a.LimitSeconds + a.ExtraSeconds), Controls.Duration(a.ExtraSeconds))
                : s.Format("home_used", Controls.Duration(a.UsedSeconds), Controls.Duration(a.LimitSeconds));
            holiday.Visibility = a?.Holiday == true ? Visibility.Visible : Visibility.Collapsed;
            hours.Text = a?.Window is { } w ? s.Format("time_range", Controls.Clock(w.Start), Controls.Clock(w.End)) : s.home_any_time;
            schedules.Text = view.ActiveSchedules.Count == 0 ? "" : s.Format("home_active_schedule", string.Join(", ", view.ActiveSchedules));
            protection.Text = view.Protection.Active ? view.ProtectionIncomplete ? s.home_protection_incomplete : s.home_protection_active
                : view.Protection.ReactivateAt is { } at ? s.Format("home_protection_paused_until", Controls.Reactivation(at, view.Timezone)) : s.home_protection_paused;
            protection.SetResourceReference(TextBlock.ForegroundProperty, view.Protection.Active && !view.ProtectionIncomplete ? "SuccessBrush" : "WarningBrush");
            reactivate.Visibility = view.Protection.Active ? Visibility.Collapsed : Visibility.Visible;
        };
        return page;
    }
    private UIElement ParentArea()
    {
        var page = Controls.Page("parent_area_title", "parent_area_subtitle");
        page.Children.Add(Controls.Card(Controls.Text("parent_permissions_text", 14, true), Controls.Button("parent_permissions_review", () => { subpage = "review"; Updated(); })));
        var pinStatus = Controls.Value();
        var error = Controls.Error();
        var changePin = Controls.Button(runtime.View.HasPin ? "pin_change" : "pin_set", () => { subpage = "editPin"; Updated(); });
        var clearPin = Controls.Button("pin_remove", async () =>
        {
            await runtime.Client.Call<object>("clearPin", new ClearPinRequest(parentToken!));
            error.Text = Strings.Current.pin_removed;
        }, error);
        page.Children.Add(Controls.Card(pinStatus, changePin, clearPin));
        var syncStatus = Controls.Error();
        page.Children.Add(Controls.Card(Controls.Text("parent_sync_title", 16), Controls.Text("parent_sync_text", 13, true), Controls.Button("parent_sync_force", async () =>
        {
            syncStatus.Text = Strings.Current.parent_sync_busy;
            await runtime.Client.Call<object>("syncNow", new SyncNowRequest(parentToken!));
            syncStatus.Text = Strings.Current.parent_sync_ok;
        }, syncStatus), syncStatus));
        page.Children.Add(Controls.Card(Controls.Text("parent_unlink_title", 16), Controls.Text("parent_unlink_text", 13, true)));
        page.Children.Add(error);
        page.Children.Add(Controls.Button("parent_area_close", LeaveParent, error, true));
        updatePage = view =>
        {
            pinStatus.Text = view.HasPin ? Strings.Current.parent_pin_configured : Strings.Current.parent_pin_none;
            clearPin.Visibility = view.HasPin ? Visibility.Visible : Visibility.Collapsed;
            Controls.Bind(changePin, ContentControl.ContentProperty, view.HasPin ? "pin_change" : "pin_set");
        };
        return page;
    }
    internal async Task LeaveParent()
    {
        var token = parentToken;
        parentToken = null; subpage = "";
        pendingReactivation |= parentCode;
        parentCode = false;
        if (token is not null)
        {
            try { await runtime.Client.Call<object>("leaveParentArea", new LeaveParentAreaRequest(token)); pendingReactivation = false; }
            catch (Exception e) when (e is IOException or OperationCanceledException or ServiceError) { }
        }
        if (runtime.Connected && pendingReactivation) await RetryReactivation();
        Updated();
    }
    private async Task RetryReactivation()
    {
        reactivating = true;
        try { await runtime.Client.Call<object>("reactivate", new ReactivateRequest()); pendingReactivation = false; }
        catch (Exception e) when (e is IOException or OperationCanceledException or ServiceError) { }
        finally { reactivating = false; }
    }
}
