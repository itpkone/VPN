using System;
using System.Net.Http;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace MyProxyApp.Gui.Services
{
    public class CheckUserData
    {
        public string user { get; set; } = "";
        public string? url { get; set; }
        public string? server { get; set; }
        public bool status { get; set; }
        public string? start_time { get; set; }
        public string? end_time { get; set; }
        // Optional TZ offset for the shift window, minutes from UTC. Defaults to
        // +07:00 (Bangkok) when not provided — matches historical BE behavior.
        public int? shift_tz_offset_minutes { get; set; }
        // Why the URL was withheld: "OUTSIDE_WORKING_HOURS" | "DEVICE_MISMATCH" | null.
        public string? reason { get; set; }
    }

    public class CheckUserResponse
    {
        public string status { get; set; } = "";
        public CheckUserData? data { get; set; }
    }

    public enum CheckUserErrorKind
    {
        None,
        Network,      // DNS, connection refused, timeout
        HttpError,    // 4xx/5xx
        BadResponse,  // non-JSON or schema mismatch
        Unknown,
    }

    public sealed class CheckUserResult
    {
        public CheckUserResponse? Response { get; init; }
        public CheckUserErrorKind Error { get; init; }
        public int? HttpStatus { get; init; }
        public string? ErrorDetail { get; init; }

        public bool IsSuccess => Error == CheckUserErrorKind.None && Response?.status == "success";
    }

    public class ApiService
    {
        private static readonly string BaseUrl = $"{AppConfig.BeProxyUrl}/users/check-user?";

        private static readonly JsonSerializerOptions _jsonOptions = new()
        {
            PropertyNameCaseInsensitive = true,
        };

        /// <summary>
        /// Calls BE check-user. Differentiates network/HTTP/parse errors so the UI
        /// can display something better than "Invalid user" for every failure mode.
        /// </summary>
        public async Task<CheckUserResult> CheckUserAsync(string username, string? otp = null, bool manual = false)
        {
            var url = $"{BaseUrl}username={Uri.EscapeDataString(username)}";
            // Manual connect (user pressed the power button) → BE demands a fresh
            // 2FA code even when a previous connect session is still open.
            if (manual) url += "&manual=1";
            var deviceId = AppConfig.DeviceId;
            if (!string.IsNullOrEmpty(deviceId))
                url += $"&deviceId={Uri.EscapeDataString(deviceId)}";
            // Fresh Google Authenticator code — only sent on a MANUAL connect. The
            // watchdog refresh omits it and rides the BE-side connect session.
            if (!string.IsNullOrEmpty(otp))
                url += $"&otp={Uri.EscapeDataString(otp)}";

            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(8));
            HttpResponseMessage? response = null;

            // 1) Network/transport failures → CheckUserErrorKind.Network
            try
            {
                response = await AppConfig.SharedHttp.GetAsync(url, cts.Token);
            }
            catch (OperationCanceledException) when (cts.IsCancellationRequested)
            {
                return new CheckUserResult { Error = CheckUserErrorKind.Network, ErrorDetail = "Request timeout (8s)" };
            }
            catch (HttpRequestException ex)
            {
                return new CheckUserResult { Error = CheckUserErrorKind.Network, ErrorDetail = ex.Message };
            }
            catch (Exception ex)
            {
                return new CheckUserResult { Error = CheckUserErrorKind.Unknown, ErrorDetail = ex.Message };
            }

            // 2) HTTP 4xx/5xx → CheckUserErrorKind.HttpError
            if (!response.IsSuccessStatusCode)
            {
                response.Dispose();
                return new CheckUserResult
                {
                    Error = CheckUserErrorKind.HttpError,
                    HttpStatus = (int)response.StatusCode,
                    ErrorDetail = $"HTTP {(int)response.StatusCode}",
                };
            }

            // 3) Body read / JSON parse → CheckUserErrorKind.BadResponse
            try
            {
                var body = await response.Content.ReadAsStringAsync(cts.Token);
                var parsed = JsonSerializer.Deserialize<CheckUserResponse>(body, _jsonOptions);
                if (parsed == null)
                {
                    return new CheckUserResult { Error = CheckUserErrorKind.BadResponse, ErrorDetail = "Empty response" };
                }
                return new CheckUserResult { Response = parsed };
            }
            catch (OperationCanceledException) when (cts.IsCancellationRequested)
            {
                return new CheckUserResult { Error = CheckUserErrorKind.Network, ErrorDetail = "Body read timeout" };
            }
            catch (JsonException ex)
            {
                return new CheckUserResult { Error = CheckUserErrorKind.BadResponse, ErrorDetail = ex.Message };
            }
            catch (Exception ex)
            {
                return new CheckUserResult { Error = CheckUserErrorKind.Unknown, ErrorDetail = ex.Message };
            }
            finally
            {
                response.Dispose();
            }
        }

        /// <summary>
        /// Fetch the Google Authenticator enrollment payload (otpauth URI + secret)
        /// so the client can render a QR. BE only returns this while the account is
        /// enabled-but-not-yet-enrolled. Returns null on any failure.
        /// </summary>
        public async Task<TotpEnrollData?> EnrollTotpAsync(string username)
        {
            var url = $"{AppConfig.BeProxyUrl}/users/totp/enroll?username={Uri.EscapeDataString(username)}";
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(8));
            try
            {
                var response = await AppConfig.SharedHttp.GetAsync(url, cts.Token);
                if (!response.IsSuccessStatusCode) { response.Dispose(); return null; }
                var body = await response.Content.ReadAsStringAsync(cts.Token);
                response.Dispose();
                var parsed = JsonSerializer.Deserialize<TotpEnrollResponse>(body, _jsonOptions);
                return parsed?.data;
            }
            catch
            {
                return null;
            }
        }
    }

    public class TotpEnrollData
    {
        public string? otpauth { get; set; }
        public string? secret { get; set; }
    }

    public class TotpEnrollResponse
    {
        public string status { get; set; } = "";
        public TotpEnrollData? data { get; set; }
    }
}
