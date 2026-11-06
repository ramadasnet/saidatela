using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using Microsoft.Win32;
using Saidatela.App.Native;

namespace Saidatela.App.Ui;

internal static class Theme
{
    internal static bool Dark { get; private set; }
    internal static void Apply()
    {
        using var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
        Dark = key?.GetValue("AppsUseLightTheme") is int light && light == 0;
        var colors = Dark
            ? new[] { "#0F172A", "#1E293B", "#F1F5F9", "#CBD5E1", "#475569", "#293B57", "#334B70", "#32D583", "#FDB022", "#FDA29B", "#A4BEFF", "#2E5B8DFF", "#425B8DFF", "#575B8DFF", "#3332D583", "#33FDB022" }
            : new[] { "#F8FAFC", "#FFFFFF", "#101828", "#667085", "#E2E8F0", "#EFF4FF", "#DFE9FF", "#067647", "#B54708", "#D92D20", "#174CCC", "#241E5EFF", "#381E5EFF", "#4D1E5EFF", "#3312B76A", "#33F79009" };
        var names = new[]
        {
            "PageBrush", "CardBrush", "TextBrush", "MutedBrush", "LineBrush", "HoverBrush", "PressedBrush", "SuccessBrush", "WarningBrush", "ErrorBrush",
            "AccentTextBrush", "AccentTintBrush", "AccentTintHoverBrush", "AccentTintPressedBrush", "SuccessTintBrush", "WarningTintBrush"
        };
        for (var i = 0; i < names.Length; i++)
        {
            var brush = new SolidColorBrush((Color)ColorConverter.ConvertFromString(colors[i]));
            brush.Freeze();
            Application.Current.Resources[names[i]] = brush;
        }
        foreach (Window window in Application.Current.Windows)
            if (window.IsLoaded) Desktop.DarkTitleBar(new WindowInteropHelper(window).Handle, Dark);
    }
}
