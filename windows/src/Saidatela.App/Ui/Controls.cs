using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Data;
using System.Windows.Documents;
using System.Windows.Media;
using Saidatela.App.Resources;
using Saidatela.Core.Domain;

namespace Saidatela.App.Ui;

internal static class Controls
{
    /// <summary>Affiliate link used wherever the UI mentions NextDNS.</summary>
    internal const string NextDnsUrl = "https://nextdns.io/?from=rwtvvhda";

    internal static readonly Strings S = Strings.Current;
    internal static void Bind(FrameworkElement element, DependencyProperty property, string key) => element.SetBinding(property, new Binding($"[{key}]") { Source = S });
    internal static TextBlock Text(string key, double size = 14, bool muted = false)
    {
        var text = new TextBlock { FontSize = size, Margin = new Thickness(0, 0, 0, 8), LineHeight = size * 1.45 };
        Bind(text, TextBlock.TextProperty, key);
        if (muted) text.SetResourceReference(TextBlock.ForegroundProperty, "MutedBrush");
        return text;
    }
    internal static TextBlock Value(string value = "", double size = 14)
        => new() { Text = value, FontSize = size, Margin = new Thickness(0, 0, 0, 8), TextWrapping = TextWrapping.Wrap, LineHeight = size * 1.45 };
    /// <summary>Like Value, but every <paramref name="link"/> substring becomes a clickable hyperlink to <paramref name="url"/>.</summary>
    internal static TextBlock LinkedValue(string value, string link, string url, double size = 14)
    {
        var text = new TextBlock { FontSize = size, Margin = new Thickness(0, 0, 0, 8), TextWrapping = TextWrapping.Wrap, LineHeight = size * 1.45 };
        var rest = value;
        int at;
        while ((at = rest.IndexOf(link, StringComparison.Ordinal)) >= 0)
        {
            text.Inlines.Add(new Run(rest[..at]));
            var hyper = new Hyperlink(new Run(link));
            hyper.Click += (_, _) => OpenLink(url);
            text.Inlines.Add(hyper);
            rest = rest[(at + link.Length)..];
        }
        text.Inlines.Add(new Run(rest));
        return text;
    }
    /// <summary>Opens a link in the default browser; shows the address when no browser can be launched, instead of crashing the app.</summary>
    private static void OpenLink(string url)
    {
        try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); }
        catch (Exception e) when (e is Win32Exception or InvalidOperationException)
        { MessageBox.Show(url, S.app_name, MessageBoxButton.OK, MessageBoxImage.Information); }
    }
    internal static StackPanel Page(string title, string? subtitle = null)
    {
        var page = new StackPanel();
        var heading = Text(title, 28); heading.FontWeight = FontWeights.SemiBold; page.Children.Add(heading);
        if (subtitle is not null) page.Children.Add(Text(subtitle, 14, true));
        return page;
    }
    internal static Border Card(params UIElement[] children)
    {
        var stack = new StackPanel();
        foreach (var child in children) stack.Children.Add(child);
        var card = new Border { CornerRadius = new CornerRadius(8), Padding = new Thickness(16), Margin = new Thickness(0, 8, 0, 8), BorderThickness = new Thickness(1), Child = stack };
        card.SetResourceReference(Border.BackgroundProperty, "CardBrush");
        card.SetResourceReference(Border.BorderBrushProperty, "LineBrush");
        return card;
    }
    internal static TextBlock Error()
    {
        var text = Value();
        text.SetResourceReference(TextBlock.ForegroundProperty, "ErrorBrush");
        AutomationProperties.SetLiveSetting(text, AutomationLiveSetting.Polite);
        return text;
    }
    internal static FrameworkElement Field(string key, Control input)
    {
        var stack = new StackPanel { Margin = new Thickness(0, 8, 0, 8) };
        var label = new Label { Target = input, Padding = new Thickness(0, 0, 0, 8) };
        Bind(label, ContentControl.ContentProperty, key);
        Bind(input, AutomationProperties.NameProperty, key);
        stack.Children.Add(label); stack.Children.Add(input);
        return stack;
    }
    internal static Button Button(string key, Func<Task> action, TextBlock? error = null, bool primary = false)
    {
        var button = new Button { Margin = new Thickness(0, 8, 0, 0), HorizontalContentAlignment = HorizontalAlignment.Center };
        Bind(button, ContentControl.ContentProperty, key);
        if (primary) button.SetResourceReference(FrameworkElement.StyleProperty, "PrimaryButton");
        button.Click += async (_, _) =>
        {
            button.IsEnabled = false;
            if (error is not null) error.Text = "";
            try { await action(); }
            catch (Exception e)
            {
                if (error is not null) error.Text = ErrorText(e);
                else MessageBox.Show(ErrorText(e), S.app_name, MessageBoxButton.OK, MessageBoxImage.Information);
            }
            finally { button.IsEnabled = true; }
        };
        return button;
    }
    internal static Button Button(string key, Action action, bool primary = false) => Button(key, () => { action(); return Task.CompletedTask; }, primary: primary);
    /// <summary>Tonal "Guardian area" button with a lock icon; <paramref name="overlay"/> selects the dark blocked-screen variant.</summary>
    internal static Button GuardianButton(Action action, bool overlay = false)
    {
        var button = Button("parent_area_title", action);
        var label = new TextBlock { VerticalAlignment = VerticalAlignment.Center };
        Bind(label, TextBlock.TextProperty, "parent_area_title");
        var icon = new TextBlock { Text = "\uE72E", FontFamily = new FontFamily("Segoe Fluent Icons, Segoe MDL2 Assets"), FontWeight = FontWeights.Normal, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 8, 0) };
        button.Content = new StackPanel { Orientation = Orientation.Horizontal, Children = { icon, label } };
        Bind(button, AutomationProperties.NameProperty, "parent_area_title");
        button.SetResourceReference(FrameworkElement.StyleProperty, overlay ? "OverlayTonalButton" : "TonalButton");
        return button;
    }
    /// <summary>Card whose background is tinted with a status colour (SuccessTintBrush, WarningTintBrush).</summary>
    internal static void Tint(Border card, string brush)
    {
        card.SetResourceReference(Border.BackgroundProperty, brush);
        card.SetResourceReference(Border.BorderBrushProperty, brush);
    }
    internal static string ErrorText(Exception error) => error switch
    {
        ServiceError e => e.Message switch
        {
            "wrong_guardian_code" => S.error_guardian_code_wrong,
            "guardian_code_missing" => S.error_guardian_code_missing,
            "guardian_code_locked" or "retry_later" => S.error_too_many_attempts,
            "parent_token_required" => S.parent_session_expired,
            "invalid_origin" => S.pairing_invalid_server,
            "invalid_code" => S.error_invalid_code,
            "not_paired" => S.error_service,
            "network_error" => S.error_network,
            "already_paired" or "invalid_duration" or "invalid_purpose" or "invalid_onboarding_step" or "unknown_request" or "invalid_payload" => S.error_generic,
            _ => e.Message
        },
        IOException or OperationCanceledException => S.error_service,
        _ => S.error_generic
    };
    internal static string Duration(int? seconds)
    {
        if (seconds is null) return S.duration_unlimited;
        var value = Math.Max(0, seconds.Value);
        return value >= 3600 ? S.Format("duration_hours_minutes", value / 3600, value % 3600 / 60)
            : value >= 60 ? S.Format("duration_minutes", value / 60) : S.Format("duration_seconds", value);
    }
    /// <summary>Formats a time bonus text in its "_week" or "_month" variant.</summary>
    internal static string Bonus(string key, string period, params object?[] args) => S.Format(key + (period == "week" ? "_week" : "_month"), args);
    internal static string Clock(string clock) => TimeRules.ParseClock(clock) is { } time
        ? (time == TimeOnly.MaxValue ? TimeOnly.MinValue : time).ToString("t", S.Culture) : clock;
    internal static string Reactivation(string? instant, string zone) => TimeRules.ParseInstant(instant) is { } parsed
        ? TimeRules.Now(zone, parsed).ToString("g", S.Culture) : S.loading_value;
    internal static string Reason(BlockReason reason) => reason switch
    {
        BlockReason.ManualBlock => "blocked_reason_manual",
        BlockReason.OutsideWindow => "blocked_reason_outside_window",
        BlockReason.Schedule => "blocked_reason_schedule",
        BlockReason.AppBlocked => "blocked_reason_app_blocked",
        BlockReason.SettingsBlocked => "blocked_reason_settings",
        BlockReason.StoreBlocked => "blocked_reason_store",
        BlockReason.TimeUp => "blocked_reason_time_up",
        BlockReason.ProtectedScreen => "blocked_reason_protected",
        _ => "blocked_reason_incomplete"
    };
}
