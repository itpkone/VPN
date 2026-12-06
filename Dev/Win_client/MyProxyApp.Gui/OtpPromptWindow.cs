using System;
using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using QRCoder;
using MyProxyApp.Gui.Services;

namespace MyProxyApp.Gui
{
    /// <summary>
    /// Modal 2FA prompt. Two modes:
    ///   - Enroll  (otpauthUri != null): shows a QR to scan with Google Authenticator
    ///     plus the manual key, then a code box to confirm.
    ///   - Verify  (otpauthUri == null): just the code box.
    /// Returns the entered 6-digit code via <see cref="EnteredCode"/> (null = cancelled).
    /// Built in code (no XAML) so it needs no extra build wiring.
    /// </summary>
    public class OtpPromptWindow : Window
    {
        public string? EnteredCode { get; private set; }

        private readonly TextBox _codeBox;

        public OtpPromptWindow(LanguageManager lang, string? otpauthUri, string? secret, string? errorMessage)
        {
            Title = lang["OtpTitle"];
            Width = 380;
            SizeToContent = SizeToContent.Height;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            ResizeMode = ResizeMode.NoResize;
            Background = new SolidColorBrush(Color.FromRgb(0x1a, 0x1a, 0x1f));
            Foreground = Brushes.White;

            var root = new StackPanel { Margin = new Thickness(24) };

            bool enrolling = !string.IsNullOrEmpty(otpauthUri);

            var instruction = new TextBlock
            {
                Text = enrolling ? lang["OtpScanInstruction"] : lang["OtpEnterInstruction"],
                TextWrapping = TextWrapping.Wrap,
                Foreground = Brushes.White,
                FontSize = 13,
                Margin = new Thickness(0, 0, 0, 14),
            };
            root.Children.Add(instruction);

            if (enrolling)
            {
                try
                {
                    var img = new Image
                    {
                        Source = MakeQr(otpauthUri!),
                        Width = 200,
                        Height = 200,
                        HorizontalAlignment = HorizontalAlignment.Center,
                        Margin = new Thickness(0, 0, 0, 12),
                    };
                    root.Children.Add(img);
                }
                catch { /* QR render failure → fall back to the manual key below */ }

                if (!string.IsNullOrEmpty(secret))
                {
                    root.Children.Add(new TextBlock
                    {
                        Text = lang["OtpSecretLabel"],
                        Foreground = new SolidColorBrush(Color.FromRgb(0xaa, 0xaa, 0xaa)),
                        FontSize = 11,
                        Margin = new Thickness(0, 0, 0, 2),
                    });
                    root.Children.Add(new TextBox
                    {
                        Text = secret,
                        IsReadOnly = true,
                        FontFamily = new FontFamily("Consolas"),
                        Background = new SolidColorBrush(Color.FromRgb(0x2a, 0x2a, 0x30)),
                        Foreground = Brushes.White,
                        BorderThickness = new Thickness(0),
                        Margin = new Thickness(0, 0, 0, 14),
                        TextAlignment = TextAlignment.Center,
                    });
                }
            }

            _codeBox = new TextBox
            {
                MaxLength = 6,
                FontSize = 22,
                FontFamily = new FontFamily("Consolas"),
                TextAlignment = TextAlignment.Center,
                Background = new SolidColorBrush(Color.FromRgb(0x2a, 0x2a, 0x30)),
                Foreground = Brushes.White,
                CaretBrush = Brushes.White,
                BorderBrush = new SolidColorBrush(Color.FromRgb(0x44, 0x44, 0x4c)),
                Padding = new Thickness(6),
                Margin = new Thickness(0, 0, 0, 6),
            };
            // digits only
            _codeBox.PreviewTextInput += (s, e) => { e.Handled = !IsAllDigits(e.Text); };
            _codeBox.KeyDown += (s, e) => { if (e.Key == Key.Enter) Confirm(); };
            root.Children.Add(_codeBox);

            var error = new TextBlock
            {
                Text = errorMessage ?? "",
                Foreground = new SolidColorBrush(Color.FromRgb(0xff, 0x6b, 0x6b)),
                FontSize = 12,
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 0, 0, 12),
                Visibility = string.IsNullOrEmpty(errorMessage) ? Visibility.Collapsed : Visibility.Visible,
            };
            root.Children.Add(error);

            var buttons = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right };
            var cancel = new Button
            {
                Content = lang["Cancel"],
                Width = 90,
                Height = 34,
                Margin = new Thickness(0, 0, 8, 0),
                IsCancel = true,
            };
            cancel.Click += (s, e) => { EnteredCode = null; DialogResult = false; };
            var ok = new Button
            {
                Content = lang["OtpConnect"],
                Width = 110,
                Height = 34,
                IsDefault = true,
                Background = new SolidColorBrush(Color.FromRgb(0xf5, 0xa6, 0x23)),
                Foreground = Brushes.Black,
                FontWeight = FontWeights.SemiBold,
            };
            ok.Click += (s, e) => Confirm();
            buttons.Children.Add(cancel);
            buttons.Children.Add(ok);
            root.Children.Add(buttons);

            Content = root;
            Loaded += (s, e) => { _codeBox.Focus(); };
        }

        private void Confirm()
        {
            var code = (_codeBox.Text ?? "").Trim();
            if (code.Length != 6) { _codeBox.Focus(); return; }
            EnteredCode = code;
            DialogResult = true;
        }

        private static bool IsAllDigits(string s)
        {
            foreach (var c in s) if (c < '0' || c > '9') return false;
            return s.Length > 0;
        }

        private static BitmapImage MakeQr(string text)
        {
            using var gen = new QRCodeGenerator();
            var data = gen.CreateQrCode(text, QRCodeGenerator.ECCLevel.Q);
            var png = new PngByteQRCode(data).GetGraphic(8);
            var bmp = new BitmapImage();
            using var ms = new MemoryStream(png);
            bmp.BeginInit();
            bmp.CacheOption = BitmapCacheOption.OnLoad;
            bmp.StreamSource = ms;
            bmp.EndInit();
            bmp.Freeze();
            return bmp;
        }
    }
}
