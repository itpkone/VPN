using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Microsoft.Win32;
using MyProxyApp.Gui.Services;
using DrawingIcon = System.Drawing.Icon;

namespace MyProxyApp.Gui
{
    public partial class AppSelectorWindow : Window
    {
        private readonly HashSet<string> _selectedApps = new(StringComparer.OrdinalIgnoreCase);
        private readonly LanguageManager _lang = LanguageManager.Instance;
        private readonly List<SelectableAppInfo> _targets;

        public List<string> SelectedAppNames { get; private set; } = new();

        public AppSelectorWindow(IEnumerable<string> alreadySelected)
        {
            InitializeComponent();

            foreach (var app in alreadySelected ?? Enumerable.Empty<string>())
            {
                var exeName = NormalizeExeName(app);
                if (!string.IsNullOrWhiteSpace(exeName))
                    _selectedApps.Add(exeName);
            }

            _targets = BuildTargetList(_selectedApps);

            _lang.LanguageChanged += OnLanguageChanged;
            UpdateUILanguage();
            BuildTargetListView();
            UpdateSelectionCount();
        }

        private static List<SelectableAppInfo> BuildTargetList(IEnumerable<string> alreadySelected)
        {
            var targets = GetBrowserList()
                .Select(browser => new SelectableAppInfo(browser.Name, browser.ExeName, browser.ExePath, isCustom: false))
                .ToList();

            var knownExeNames = new HashSet<string>(
                targets.Select(target => target.ExeName),
                StringComparer.OrdinalIgnoreCase);

            var customTargets = new List<SelectableAppInfo>();
            foreach (var app in alreadySelected
                .Select(NormalizeExeName)
                .Where(app => !string.IsNullOrWhiteSpace(app))
                .Distinct(StringComparer.OrdinalIgnoreCase))
            {
                if (knownExeNames.Contains(app))
                    continue;

                customTargets.Add(new SelectableAppInfo(GetFriendlyName(app), app, exePath: null, isCustom: true));
                knownExeNames.Add(app);
            }

            customTargets.Sort((left, right) =>
                StringComparer.OrdinalIgnoreCase.Compare(left.Name, right.Name));

            targets.AddRange(customTargets);
            return targets;
        }

        private static List<BrowserInfo> GetBrowserList()
        {
            return new List<BrowserInfo>
            {
                new("Google Chrome", "chrome.exe", FindBrowserPath(@"Google\Chrome\Application\chrome.exe")),
                new("Mozilla Firefox", "firefox.exe", FindBrowserPath(@"Mozilla Firefox\firefox.exe")),
                new("Brave", "brave.exe", FindBrowserPath(@"BraveSoftware\Brave-Browser\Application\brave.exe")),
                new("Microsoft Edge", "msedge.exe", FindBrowserPath(@"Microsoft\Edge\Application\msedge.exe")),
                new("Discord", "discord.exe", FindDiscordPath()),
            };
        }

        private static string? FindBrowserPath(string relativeSubPath)
        {
            var roots = new[]
            {
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            };

            foreach (var root in roots)
            {
                var fullPath = Path.Combine(root, relativeSubPath);
                if (File.Exists(fullPath))
                    return fullPath;
            }

            return null;
        }

        private static string? FindDiscordPath()
        {
            try
            {
                var localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                var discordRoot = Path.Combine(localAppData, "Discord");
                if (!Directory.Exists(discordRoot))
                    return null;

                var appDirs = Directory.GetDirectories(discordRoot, "app-*")
                    .OrderByDescending(path => path, StringComparer.OrdinalIgnoreCase);

                foreach (var appDir in appDirs)
                {
                    var discordExe = Path.Combine(appDir, "Discord.exe");
                    if (File.Exists(discordExe))
                        return discordExe;
                }
            }
            catch
            {
            }

            return null;
        }

        private static string NormalizeExeName(string? value)
        {
            if (string.IsNullOrWhiteSpace(value))
                return string.Empty;

            var exeName = Path.GetFileName(value.Trim());
            if (!exeName.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) &&
                string.IsNullOrWhiteSpace(Path.GetExtension(exeName)))
            {
                exeName += ".exe";
            }

            return exeName.ToLowerInvariant();
        }

        private static string GetFriendlyName(string exeName)
        {
            var fileName = Path.GetFileNameWithoutExtension(exeName);
            return string.IsNullOrWhiteSpace(fileName) ? exeName : fileName;
        }

        private void BuildTargetListView()
        {
            BrowserListPanel.Children.Clear();

            foreach (var target in _targets)
            {
                var selectable = target.IsSelectable;
                var itemBorder = new Border
                {
                    Background = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#2A2A2A")),
                    BorderBrush = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#404040")),
                    BorderThickness = new Thickness(1),
                    CornerRadius = new CornerRadius(10),
                    Padding = new Thickness(12, 10, 12, 10),
                    Margin = new Thickness(0, 0, 0, 8),
                    Cursor = selectable ? System.Windows.Input.Cursors.Hand : System.Windows.Input.Cursors.Arrow,
                    Opacity = selectable ? 1.0 : 0.4
                };

                var mainGrid = new Grid();
                mainGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
                mainGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
                mainGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

                var checkBox = new CheckBox
                {
                    Tag = target.ExeName,
                    IsChecked = _selectedApps.Contains(target.ExeName),
                    IsEnabled = selectable,
                    Style = FindResource("AppCheckBox") as Style,
                    VerticalAlignment = VerticalAlignment.Center
                };
                Grid.SetColumn(checkBox, 0);

                var iconBorder = new Border
                {
                    Width = 36,
                    Height = 36,
                    Background = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#1A1A1A")),
                    CornerRadius = new CornerRadius(8),
                    Margin = new Thickness(0, 0, 12, 0),
                    VerticalAlignment = VerticalAlignment.Center
                };
                Grid.SetColumn(iconBorder, 1);

                BitmapSource? icon = null;
                if (!string.IsNullOrWhiteSpace(target.ExePath))
                    icon = ExtractIconFromExecutable(target.ExePath);

                if (icon != null)
                {
                    iconBorder.Child = new Image
                    {
                        Source = icon,
                        Width = 24,
                        Height = 24,
                        Stretch = Stretch.Uniform
                    };
                }
                else
                {
                    iconBorder.Child = new TextBlock
                    {
                        Text = "EXE",
                        FontSize = 11,
                        FontWeight = FontWeights.SemiBold,
                        HorizontalAlignment = HorizontalAlignment.Center,
                        VerticalAlignment = VerticalAlignment.Center,
                        Foreground = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#F5A623"))
                    };
                }

                var textPanel = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
                Grid.SetColumn(textPanel, 2);

                textPanel.Children.Add(new TextBlock
                {
                    Text = target.Name,
                    Foreground = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#F5F5F5")),
                    FontSize = 14,
                    FontWeight = FontWeights.SemiBold
                });

                var detailText = target.IsCustom
                    ? $"{_lang["CustomApp"]}: {target.ExeName}"
                    : selectable
                        ? target.ExeName
                        : _lang["NotInstalled"];

                var detailColor = target.IsCustom || selectable ? "#808080" : "#EF4444";
                textPanel.Children.Add(new TextBlock
                {
                    Text = detailText,
                    Foreground = new SolidColorBrush((Color)ColorConverter.ConvertFromString(detailColor)),
                    FontSize = 11,
                    Margin = new Thickness(0, 2, 0, 0)
                });

                checkBox.Checked += (_, _) =>
                {
                    _selectedApps.Add(target.ExeName);
                    UpdateSelectionCount();
                };

                checkBox.Unchecked += (_, _) =>
                {
                    _selectedApps.Remove(target.ExeName);
                    UpdateSelectionCount();
                };

                if (selectable)
                {
                    itemBorder.MouseLeftButtonDown += (_, eventArgs) =>
                    {
                        if (eventArgs.OriginalSource is DependencyObject source &&
                            FindParent<CheckBox>(source) != null)
                        {
                            return;
                        }

                        checkBox.IsChecked = !(checkBox.IsChecked ?? false);
                    };
                }

                mainGrid.Children.Add(checkBox);
                mainGrid.Children.Add(iconBorder);
                mainGrid.Children.Add(textPanel);

                itemBorder.Child = mainGrid;
                BrowserListPanel.Children.Add(itemBorder);
            }
        }

        private void UpdateSelectionCount()
        {
            TxtSelectionCount.Text = _selectedApps.Count == 0
                ? _lang["NoTargetsSelected"]
                : _lang.Get("TargetsSelectedCount", _selectedApps.Count, _selectedApps.Count > 1 ? "s" : string.Empty);

            BtnApply.IsEnabled = _selectedApps.Count > 0;
        }

        private void BtnAddApp_Click(object sender, RoutedEventArgs e)
        {
            var dialog = new OpenFileDialog
            {
                CheckFileExists = true,
                Multiselect = false,
                Filter = "Executable files (*.exe)|*.exe",
                Title = _lang["BrowseForApp"]
            };

            if (dialog.ShowDialog(this) != true)
                return;

            var exeName = NormalizeExeName(dialog.FileName);
            if (string.IsNullOrWhiteSpace(exeName))
                return;

            var target = _targets.FirstOrDefault(item =>
                string.Equals(item.ExeName, exeName, StringComparison.OrdinalIgnoreCase));

            if (target == null)
            {
                _targets.Add(new SelectableAppInfo(GetFriendlyName(exeName), exeName, dialog.FileName, isCustom: true));
                SortTargets();
            }
            else if (string.IsNullOrWhiteSpace(target.ExePath))
            {
                target.ExePath = dialog.FileName;
            }

            _selectedApps.Add(exeName);
            BuildTargetListView();
            UpdateSelectionCount();
        }

        private void SortTargets()
        {
            var browsers = _targets.Where(target => !target.IsCustom).ToList();
            var customApps = _targets
                .Where(target => target.IsCustom)
                .OrderBy(target => target.Name, StringComparer.OrdinalIgnoreCase)
                .ToList();

            _targets.Clear();
            _targets.AddRange(browsers);
            _targets.AddRange(customApps);
        }

        private void BtnOk_Click(object sender, RoutedEventArgs e)
        {
            if (_selectedApps.Count == 0)
            {
                MessageBox.Show(
                    _lang["SelectAtLeastOneTargetApp"],
                    _lang["ErrorTitle"],
                    MessageBoxButton.OK,
                    MessageBoxImage.Warning);
                return;
            }

            SelectedAppNames = _selectedApps
                .OrderBy(app => app, StringComparer.OrdinalIgnoreCase)
                .ToList();

            DialogResult = true;
            Close();
        }

        private void BtnCancel_Click(object sender, RoutedEventArgs e)
        {
            DialogResult = false;
            Close();
        }

        protected override void OnClosed(EventArgs e)
        {
            _lang.LanguageChanged -= OnLanguageChanged;
            base.OnClosed(e);
        }

        private void OnLanguageChanged(object? sender, EventArgs e)
        {
            UpdateUILanguage();
            BuildTargetListView();
            UpdateSelectionCount();
        }

        private void UpdateUILanguage()
        {
            Title = _lang["SelectTargets"];
            TxtHeader.Text = _lang["SelectTargets"];
            TxtSubtitle.Text = _lang["ChooseTargets"];
            TxtHint.Text = _lang["OnlySelectedTargets"];
            BtnAddApp.Content = _lang["AddApp"];
            BtnCancel.Content = _lang["Cancel"];
            BtnApply.Content = _lang["Apply"];
        }

        private static BitmapSource? ExtractIconFromExecutable(string executablePath)
        {
            try
            {
                if (string.IsNullOrWhiteSpace(executablePath) || !File.Exists(executablePath))
                    return null;

                using var icon = DrawingIcon.ExtractAssociatedIcon(executablePath);
                if (icon == null)
                    return null;

                using var bitmap = icon.ToBitmap();
                var hBitmap = bitmap.GetHbitmap();

                try
                {
                    return System.Windows.Interop.Imaging.CreateBitmapSourceFromHBitmap(
                        hBitmap,
                        IntPtr.Zero,
                        Int32Rect.Empty,
                        BitmapSizeOptions.FromEmptyOptions());
                }
                finally
                {
                    DeleteObject(hBitmap);
                }
            }
            catch
            {
                return null;
            }
        }

        private static T? FindParent<T>(DependencyObject child) where T : DependencyObject
        {
            DependencyObject? current = child;
            while (current != null)
            {
                if (current is T match)
                    return match;

                current = current switch
                {
                    FrameworkContentElement frameworkContentElement => frameworkContentElement.Parent,
                    Visual => VisualTreeHelper.GetParent(current),
                    System.Windows.Media.Media3D.Visual3D => VisualTreeHelper.GetParent(current),
                    _ => LogicalTreeHelper.GetParent(current)
                };
            }

            return null;
        }

        [System.Runtime.InteropServices.DllImport("gdi32.dll")]
        private static extern bool DeleteObject(IntPtr hObject);
    }

    internal sealed class SelectableAppInfo
    {
        public SelectableAppInfo(string name, string exeName, string? exePath, bool isCustom)
        {
            Name = name;
            ExeName = exeName;
            ExePath = exePath;
            IsCustom = isCustom;
        }

        public string Name { get; }
        public string ExeName { get; }
        public string? ExePath { get; set; }
        public bool IsCustom { get; }
        public bool IsSelectable => IsCustom || !string.IsNullOrWhiteSpace(ExePath);
    }

    public record BrowserInfo(string Name, string ExeName, string? ExePath);
}
