using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Reflection;
using System.Security.Cryptography;
using System.Text.Json;
using System.Windows;

namespace MyProxyApp.Gui.Services;

internal static class UpdateService
{
    private const long InstallerLimit = 512L * 1024 * 1024;
    private sealed record Settings(string ManifestUrl, string PublicKeyPem);
    private sealed record SignedRelease(string Payload, string Signature);
    private sealed record Release(string Version, string Installer, string Sha256, long Size, string? MinimumVersion, string? Notes);

    private static Version? minimumSeen;

    internal static async Task<bool> CanConnectAsync(Window owner)
    {
        var installed = Assembly.GetExecutingAssembly().GetName().Version!;
        var current = new Version(installed.Major, installed.Minor, installed.Build);
        bool CanConnect() => minimumSeen is null || current >= minimumSeen;
        try
        {
            using var config = JsonDocument.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "appsettings.json")));
            if (!config.RootElement.TryGetProperty("Updates", out var section)) return CanConnect();
            var settings = section.Deserialize<Settings>();
            if (settings is null || string.IsNullOrWhiteSpace(settings.PublicKeyPem) ||
                !Uri.TryCreate(settings.ManifestUrl, UriKind.Absolute, out var url) ||
                url.Scheme != Uri.UriSchemeHttps || url.UserInfo.Length != 0) return CanConnect();

            using var http = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false });
            using var check = new CancellationTokenSource(TimeSpan.FromSeconds(15));
            using var response = await http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, check.Token);
            response.EnsureSuccessStatusCode();
            await using var input = await response.Content.ReadAsStreamAsync(check.Token);
            using var json = new MemoryStream();
            await CopyBoundedAsync(input, json, 32 * 1024, check.Token);
            var signed = JsonSerializer.Deserialize<SignedRelease>(json.ToArray());
            if (signed is null) return CanConnect();
            var payload = Convert.FromBase64String(signed.Payload);
            using var rsa = RSA.Create();
            rsa.ImportFromPem(settings.PublicKeyPem);
            if (!rsa.VerifyData(payload, Convert.FromBase64String(signed.Signature), HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1))
                throw new InvalidDataException("Release signature is invalid.");

            var release = JsonSerializer.Deserialize<Release>(payload);
            if (release is null || !Version.TryParse(release.Version, out var version) ||
                version.Build < 0 || version.Revision >= 0) return CanConnect();
            if (release.MinimumVersion is not null)
            {
                if (!Version.TryParse(release.MinimumVersion, out var minimum) || minimum.Build < 0 ||
                    minimum.Revision >= 0 || minimum > version)
                    throw new InvalidDataException("Invalid minimum version.");
                if (minimumSeen is null || minimum > minimumSeen) minimumSeen = minimum;
            }
            if (version <= current) return CanConnect();
            if (release.Size <= 0 || release.Size > InstallerLimit ||
                !System.Text.RegularExpressions.Regex.IsMatch(release.Installer, @"\A[A-Za-z0-9][A-Za-z0-9._-]*\.exe\z"))
                throw new InvalidDataException("Invalid release installer.");
            var expectedHash = Convert.FromHexString(release.Sha256);
            if (expectedHash.Length != 32) throw new InvalidDataException("Invalid release checksum.");

            var display = version.Build == 0 ? version.ToString(2) : version.ToString();
            var prompt = CanConnect()
                ? $"PKONE Proxy {display} is available. Download and install it now?"
                : $"PKONE Proxy {display} is required to connect. Download and install it now?";
            if (!string.IsNullOrWhiteSpace(release.Notes)) prompt += "\n\n" + release.Notes;
            if (!owner.IsLoaded || MessageBox.Show(owner, prompt,
                "PKONE Proxy update", MessageBoxButton.YesNo, MessageBoxImage.Information) != MessageBoxResult.Yes) return CanConnect();

            var directory = Directory.CreateTempSubdirectory("PKONE Proxy-update-");
            var path = Path.Combine(directory.FullName, release.Installer);
            var started = false;
            try
            {
                using var download = new CancellationTokenSource(TimeSpan.FromMinutes(10));
                using var installer = await http.GetAsync(new Uri(url, release.Installer),
                    HttpCompletionOption.ResponseHeadersRead, download.Token);
                installer.EnsureSuccessStatusCode();
                await using var stream = await installer.Content.ReadAsStreamAsync(download.Token);
                await using (var output = new FileStream(path, FileMode.CreateNew, FileAccess.ReadWrite, FileShare.None))
                {
                    await CopyBoundedAsync(stream, output, release.Size, download.Token);
                    output.Position = 0;
                    if (output.Length != release.Size ||
                        !CryptographicOperations.FixedTimeEquals(await SHA256.HashDataAsync(output, download.Token), expectedHash))
                        throw new InvalidDataException("Installer verification failed.");
                }
                if (!owner.IsLoaded) return CanConnect();
                using var process = Process.Start(new ProcessStartInfo(path, $"/OKPROXYUPDATE=1 /CLIENTPID={System.Environment.ProcessId}") { UseShellExecute = true });
                if (process is null) throw new InvalidOperationException("Installer did not start.");
                started = true;
                // Let the connect handler release its engine lock before OnClosed disposes it.
                _ = owner.Dispatcher.BeginInvoke(new System.Action(() => Application.Current.Shutdown()));
                return false;
            }
            catch (Exception)
            {
                if (owner.IsLoaded)
                    MessageBox.Show(owner, "The update could not be installed. PKONE Proxy will keep running.",
                        "PKONE Proxy update", MessageBoxButton.OK, MessageBoxImage.Warning);
            }
            finally
            {
                if (!started) directory.Delete(recursive: true);
            }
        }
        catch (Exception error)
        {
            Debug.WriteLine($"[Update] {error.GetType().Name}: {error.Message}");
        }
        return CanConnect();
    }

    private static async Task CopyBoundedAsync(Stream source, Stream destination, long limit, CancellationToken token)
    {
        var buffer = new byte[81920];
        long copied = 0;
        int count;
        while ((count = await source.ReadAsync(buffer.AsMemory(), token)) > 0)
        {
            copied += count;
            if (copied > limit) throw new InvalidDataException("Download exceeds the expected size.");
            await destination.WriteAsync(buffer.AsMemory(0, count), token);
        }
    }
}
