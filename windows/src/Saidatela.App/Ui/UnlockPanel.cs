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
    internal UnlockPanel(AgentRuntime runtime, string purpose, Action<string?, bool> unlocked)
    {
        var s = Strings.Current;
        var mode = new ComboBox();
        if (runtime.View.HasPin) mode.Items.Add(new Choice<bool>(true, s.pin_label));
        mode.Items.Add(new Choice<bool>(false, s.unlock_online_code));
        var body = new StackPanel();
        Children.Add(mode); Children.Add(body);
        mode.SelectionChanged += (_, _) =>
        {
            body.Children.Clear();
            var pinMode = ((Choice<bool>)mode.SelectedItem).Value;
            var pin = NewPinBox();
            var code = new TextBox { MaxLength = 10, CharacterCasing = CharacterCasing.Upper };
            code.TextChanged += (_, _) => NormalizeCode(code);
            body.Children.Add(Controls.Field(pinMode ? "pin_label_digits" : "unlock_code_label", pinMode ? pin : code));
            if (!pinMode && purpose == "parentArea") body.Children.Add(Controls.Text("unlock_code_hint", 13, true));
            var minutes = new ComboBox();
            minutes.Items.Add(new Choice<int?>(10, s.Format("duration_minutes", 10)));
            minutes.Items.Add(new Choice<int?>(60, s.Format("duration_hours", 1)));
            if (!pinMode)
            {
                minutes.Items.Add(new Choice<int?>(1440, s.Format("duration_hours", 24)));
                minutes.Items.Add(new Choice<int?>(null, s.duration_never));
            }
            minutes.SelectedIndex = pinMode ? 0 : 3;
            if (!pinMode || purpose != "parentArea") body.Children.Add(Controls.Field(pinMode ? "unlock_pin_resumes_after" : "unlock_resume_after", minutes));
            var error = Controls.Error();
            var submit = Controls.Button("unlock_submit", async () =>
            {
                UnlockResponse? response;
                var duration = ((Choice<int?>)minutes.SelectedItem).Value;
                if (pinMode) response = await runtime.Client.Call<UnlockResponse>("unlockWithPin", new UnlockWithPinRequest(pin.Password, duration ?? 10, purpose));
                else response = await runtime.Client.Call<UnlockResponse>("unlockWithCode", new UnlockWithCodeRequest(code.Text, purpose, duration));
                pin.Clear(); code.Clear();
                unlocked(response?.ParentToken, !pinMode);
            }, error, true);
            body.Children.Add(submit); body.Children.Add(error);
        };
        mode.SelectedIndex = 0;
    }

    internal static PasswordBox NewPinBox()
    {
        var box = new PasswordBox { MaxLength = 8 };
        box.PreviewTextInput += (_, args) => args.Handled = args.Text.Any(c => c is < '0' or > '9');
        DataObject.AddPastingHandler(box, (_, args) =>
        {
            if (!args.DataObject.GetDataPresent(DataFormats.UnicodeText) || args.DataObject.GetData(DataFormats.UnicodeText) is not string text || text.Any(c => c is < '0' or > '9')) args.CancelCommand();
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
    internal UnlockWindow(AgentRuntime runtime, string purpose, Action<string?, bool> unlocked)
    {
        Style = (Style)Application.Current.FindResource(typeof(Window));
        Title = Strings.Current.parent_area_title;
        Width = 400; SizeToContent = SizeToContent.Height; MaxHeight = 640;
        ResizeMode = ResizeMode.NoResize; WindowStartupLocation = WindowStartupLocation.CenterOwner;
        ShowInTaskbar = false;
        var page = Controls.Page(purpose == "parentArea" ? "parent_area_title" : "blocked_pause");
        page.Margin = new Thickness(24);
        page.Children.Add(new UnlockPanel(runtime, purpose, (token, code) => { unlocked(token, code); Close(); }));
        page.Children.Add(Controls.Button("action_cancel", Close));
        Content = new ScrollViewer { Content = page, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
        PreviewKeyDown += (_, args) => { if (args.Key == Key.Escape) Close(); };
    }
}
