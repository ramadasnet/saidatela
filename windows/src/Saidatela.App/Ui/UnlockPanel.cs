using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using Saidatela.App.Resources;
using Saidatela.Core.Ipc;

namespace Saidatela.App.Ui;

internal sealed record Choice<T>(T Value, string Label)
{
    public override string ToString() => Label;
}

internal sealed class UnlockPanel : StackPanel
{
    internal UnlockPanel(AgentRuntime runtime, string purpose, Action<string?> unlocked)
    {
        var s = Strings.Current;
        var code = NewDigitsBox(runtime.View.GuardianCodeDigits);
        Children.Add(Controls.Field("guardian_code_label", code));
        Children.Add(Controls.Text("guardian_code_hint", 13, true));
        var minutes = new ComboBox();
        minutes.Items.Add(new Choice<int>(10, s.Format("duration_minutes", 10)));
        minutes.Items.Add(new Choice<int>(60, s.Format("duration_hours", 1)));
        minutes.Items.Add(new Choice<int>(1440, s.Format("duration_hours", 24)));
        minutes.SelectedIndex = 0;
        Children.Add(Controls.Field("unlock_pause_for", minutes));
        var error = Controls.Error();
        Children.Add(Controls.Button(purpose == "parentArea" ? "unlock_submit" : "blocked_pause", async () =>
        {
            var response = await runtime.Client.Call<UnlockResponse>("unlockWithGuardianCode", new UnlockWithGuardianCodeRequest(code.Text, ((Choice<int>)minutes.SelectedItem).Value, purpose));
            code.Clear();
            unlocked(response?.ParentToken);
        }, error, true));
        Children.Add(error);
        Loaded += (_, _) => code.Focus();
    }

    internal static TextBox NewDigitsBox(int digits)
    {
        var box = new TextBox { MaxLength = digits, FontSize = 24, FontWeight = FontWeights.SemiBold };
        InputMethod.SetIsInputMethodEnabled(box, false);
        box.PreviewTextInput += (_, args) => args.Handled = args.Text.Any(c => c is < '0' or > '9');
        DataObject.AddPastingHandler(box, (_, args) =>
        {
            if (!args.DataObject.GetDataPresent(DataFormats.UnicodeText) || args.DataObject.GetData(DataFormats.UnicodeText) is not string text) { args.CancelCommand(); return; }
            var digits = new string(text.Where(c => c is not (' ' or '-')).ToArray());
            if (digits.Length == 0 || digits.Any(c => c is < '0' or > '9')) { args.CancelCommand(); return; }
            args.DataObject = new DataObject(DataFormats.UnicodeText, digits);
        });
        return box;
    }
    internal static string Code(string value) => new(value.ToUpperInvariant().Where(c => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789".Contains(c)).Take(10).ToArray());
    internal static void NormalizeCode(TextBox box)
    {
        var filtered = Code(box.Text);
        if (box.Text == filtered) return;
        var caret = box.CaretIndex;
        box.Text = filtered;
        box.CaretIndex = Math.Min(caret, filtered.Length);
    }
}

internal sealed class UnlockWindow : Window
{
    internal UnlockWindow(AgentRuntime runtime, string purpose, Action<string?> unlocked)
    {
        Style = (Style)Application.Current.FindResource(typeof(Window));
        Title = Strings.Current.parent_area_title;
        Width = 400; SizeToContent = SizeToContent.Height; MaxHeight = 640;
        ResizeMode = ResizeMode.NoResize; WindowStartupLocation = WindowStartupLocation.CenterOwner;
        ShowInTaskbar = false;
        var page = Controls.Page(purpose == "parentArea" ? "parent_area_title" : "blocked_pause");
        page.Margin = new Thickness(24);
        page.Children.Add(new UnlockPanel(runtime, purpose, token => { unlocked(token); Close(); }));
        page.Children.Add(Controls.Button(purpose == "parentArea" ? "action_cancel" : "blocked_hide", Close));
        Content = new ScrollViewer { Content = page, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
        PreviewKeyDown += (_, args) => { if (args.Key == Key.Escape) Close(); };
    }
}
