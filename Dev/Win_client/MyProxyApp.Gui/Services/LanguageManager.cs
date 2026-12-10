using System;
using System.Collections.Generic;
using System.ComponentModel;

namespace MyProxyApp.Gui.Services
{
    public class LanguageManager : INotifyPropertyChanged
    {
        private static LanguageManager? _instance;
        public static LanguageManager Instance => _instance ??= new LanguageManager();

        private Dictionary<string, string> _strings = new();
        private string _currentLanguage = "EN";

        public event PropertyChangedEventHandler? PropertyChanged;
        public event EventHandler? LanguageChanged;

        public string CurrentLanguage => _currentLanguage;

        public string this[string key]
        {
            get
            {
                if (_strings.TryGetValue(key, out var value))
                    return value;
                return key;
            }
        }

        private LanguageManager()
        {
            LoadLanguage(_currentLanguage);
        }

        public void SetLanguage(string languageCode)
        {
            if (_currentLanguage == languageCode)
                return;

            _currentLanguage = languageCode;
            LoadLanguage(languageCode);
            PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(null));
            LanguageChanged?.Invoke(this, EventArgs.Empty);
        }

        private void LoadLanguage(string languageCode)
        {
            _strings = languageCode.ToUpperInvariant() switch
            {
                "TH" => GetThaiStrings(),
                "ZH" => GetChineseStrings(),
                "ID" => GetIndonesianStrings(),
                _ => GetEnglishStrings()
            };
        }

        private static Dictionary<string, string> GetEnglishStrings()
        {
            return new Dictionary<string, string>
            {
                { "AppName", "PKONE Proxy" },
                { "Username", "Username" },
                { "PleaseWait", "Please wait..." },

                { "Connected", "Connected" },
                { "Disconnected", "Disconnected" },
                { "Connecting", "Connecting..." },
                { "WaitingForNetwork", "Waiting for network..." },

                { "EnterUsernamePrompt", "Please enter your username" },
                { "InvalidUser", "Invalid user" },
                { "OutsideWorkingHours", "Outside working hours" },
                { "DeviceMismatch", "This account is locked to another device — contact admin" },
                { "ServerNotFound", "Server not found" },
                { "InvalidProxyUrl", "Invalid proxy URL" },
                { "ErrorTitle", "Error" },
                { "FailedToStartProxy", "Failed to start proxy: {0}" },
                { "ErrorStopping", "Error stopping: {0}" },
                { "CannotReachServer", "Cannot reach server - check internet" },
                { "ServerError", "Server error ({0})" },
                { "BadServerResponse", "Invalid server response" },

                { "OtpTitle", "Two-factor authentication" },
                { "OtpScanInstruction", "Scan this QR with Google Authenticator, then enter the 6-digit code." },
                { "OtpEnterInstruction", "Enter the 6-digit code from Google Authenticator." },
                { "OtpSecretLabel", "Or enter this key manually:" },
                { "OtpConnect", "Verify & Connect" },
                { "OtpInvalid", "Invalid or expired code. Try again." },
                { "OtpReused", "That code was already used. Wait for the next one (about 30s)." },
                { "OtpLocked", "Too many wrong codes. Wait a few minutes and try again." },

                { "SelectApps", "Select Browsers" },
                { "AllAppsUseProxy", "All browsers use proxy" },
                { "AppsSelected", "{0} browsers selected" },
                { "SelectBrowsers", "Select Browsers" },
                { "ChooseBrowsers", "Choose which browsers should use proxy" },
                { "NoAppsSelected", "No browsers selected" },
                { "AppsSelectedCount", "{0} browser{1} selected" },
                { "OnlySelectedBrowsers", "Only selected browsers will use proxy" },
                { "SelectAtLeastOneApp", "Please select at least one browser to route through proxy" },
                { "Apply", "Apply" },
                { "Cancel", "Cancel" },

                { "SelectTargets", "Select Browsers / Apps" },
                { "ChooseTargets", "Choose at least one browser or app to use the proxy" },
                { "NoTargetsSelected", "Select at least one browser or app" },
                { "TargetsSelectedCount", "{0} item{1} selected" },
                { "OnlySelectedTargets", "Only selected browsers and apps will use proxy" },
                { "SelectAtLeastOneTargetApp", "Please select at least one browser or app before connecting" },
                { "AddApp", "Add App" },
                { "CustomApp", "Custom app" },
                { "NotInstalled", "Not installed" },
                { "BrowseForApp", "Select application" },

                { "Language", "Language" },
                { "English", "English" },
                { "Thai", "Thai" },
                { "Chinese", "Chinese" }
            };
        }

        private static Dictionary<string, string> GetIndonesianStrings()
        {
            return new Dictionary<string, string>
            {
                { "AppName", "PKONE Proxy" },
                { "Username", "Nama pengguna" },
                { "PleaseWait", "Mohon tunggu..." },
                { "Connected", "Terhubung" },
                { "Disconnected", "Terputus" },
                { "Connecting", "Menghubungkan..." },
                { "WaitingForNetwork", "Menunggu jaringan..." },
                { "EnterUsernamePrompt", "Masukkan nama pengguna Anda" },
                { "InvalidUser", "Pengguna tidak valid" },
                { "OutsideWorkingHours", "Di luar jam kerja" },
                { "DeviceMismatch", "Akun ini terikat ke perangkat lain. Hubungi admin." },
                { "ServerNotFound", "Server tidak ditemukan" },
                { "InvalidProxyUrl", "URL proksi tidak valid" },
                { "ErrorTitle", "Kesalahan" },
                { "FailedToStartProxy", "Gagal memulai proksi: {0}" },
                { "ErrorStopping", "Gagal menghentikan proksi: {0}" },
                { "CannotReachServer", "Server tidak dapat dihubungi. Periksa koneksi internet." },
                { "ServerError", "Kesalahan server ({0})" },
                { "BadServerResponse", "Respons server tidak valid" },
                { "OtpTitle", "Autentikasi dua faktor" },
                { "OtpScanInstruction", "Pindai kode QR ini dengan Google Authenticator, lalu masukkan kode 6 digit." },
                { "OtpEnterInstruction", "Masukkan kode 6 digit dari Google Authenticator." },
                { "OtpSecretLabel", "Atau masukkan kunci ini secara manual:" },
                { "OtpConnect", "Verifikasi dan hubungkan" },
                { "OtpInvalid", "Kode tidak valid atau sudah kedaluwarsa. Coba lagi." },
                { "OtpReused", "Kode ini sudah digunakan. Tunggu kode berikutnya (sekitar 30 detik)." },
                { "OtpLocked", "Terlalu banyak percobaan gagal. Tunggu beberapa menit, lalu coba lagi." },
                { "SelectApps", "Pilih browser" },
                { "AllAppsUseProxy", "Semua browser menggunakan proksi" },
                { "AppsSelected", "{0} browser dipilih" },
                { "SelectBrowsers", "Pilih browser" },
                { "ChooseBrowsers", "Pilih browser yang akan menggunakan proksi" },
                { "NoAppsSelected", "Belum ada browser yang dipilih" },
                { "AppsSelectedCount", "{0} browser dipilih" },
                { "OnlySelectedBrowsers", "Hanya browser yang dipilih akan menggunakan proksi" },
                { "SelectAtLeastOneApp", "Pilih setidaknya satu browser untuk menggunakan proksi" },
                { "Apply", "Terapkan" },
                { "Cancel", "Batal" },
                { "SelectTargets", "Pilih browser atau aplikasi" },
                { "ChooseTargets", "Pilih setidaknya satu browser atau aplikasi untuk menggunakan proksi" },
                { "NoTargetsSelected", "Pilih setidaknya satu browser atau aplikasi" },
                { "TargetsSelectedCount", "{0} item dipilih" },
                { "OnlySelectedTargets", "Hanya browser dan aplikasi yang dipilih akan menggunakan proksi" },
                { "SelectAtLeastOneTargetApp", "Pilih setidaknya satu browser atau aplikasi sebelum menghubungkan" },
                { "AddApp", "Tambah aplikasi" },
                { "CustomApp", "Aplikasi lain" },
                { "NotInstalled", "Belum terpasang" },
                { "BrowseForApp", "Pilih aplikasi" },
                { "Language", "Bahasa" },
                { "English", "Inggris" },
                { "Thai", "Thai" },
                { "Chinese", "Mandarin" },
            };
        }

        private static Dictionary<string, string> GetThaiStrings()
        {
            return new Dictionary<string, string>
            {
                { "AppName", "PKONE Proxy" },
                { "Username", "ชื่อผู้ใช้" },
                { "PleaseWait", "กรุณารอสักครู่..." },

                { "Connected", "เชื่อมต่อแล้ว" },
                { "Disconnected", "ตัดการเชื่อมต่อ" },
                { "Connecting", "กำลังเชื่อมต่อ..." },
                { "WaitingForNetwork", "รอเครือข่าย..." },

                { "EnterUsernamePrompt", "กรุณากรอกชื่อผู้ใช้" },
                { "InvalidUser", "ชื่อผู้ใช้ไม่ถูกต้อง" },
                { "OutsideWorkingHours", "นอกเวลาทำงาน" },
                { "DeviceMismatch", "บัญชีนี้ผูกกับอีกเครื่อง — ติดต่อแอดมินให้รีเซ็ต" },
                { "ServerNotFound", "ไม่พบเซิร์ฟเวอร์" },
                { "InvalidProxyUrl", "URL พร็อกซีไม่ถูกต้อง" },
                { "ErrorTitle", "ข้อผิดพลาด" },
                { "FailedToStartProxy", "เริ่มพร็อกซีไม่สำเร็จ: {0}" },
                { "ErrorStopping", "เกิดข้อผิดพลาดขณะหยุด: {0}" },
                { "CannotReachServer", "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ - ตรวจสอบอินเทอร์เน็ต" },
                { "ServerError", "เซิร์ฟเวอร์ผิดพลาด ({0})" },
                { "BadServerResponse", "เซิร์ฟเวอร์ตอบกลับไม่ถูกต้อง" },

                { "OtpTitle", "การยืนยันตัวตนสองชั้น" },
                { "OtpScanInstruction", "สแกน QR นี้ด้วย Google Authenticator แล้วกรอกรหัส 6 หลัก" },
                { "OtpEnterInstruction", "กรอกรหัส 6 หลักจาก Google Authenticator" },
                { "OtpSecretLabel", "หรือกรอกคีย์นี้เอง:" },
                { "OtpConnect", "ยืนยัน & เชื่อมต่อ" },
                { "OtpInvalid", "รหัสไม่ถูกต้องหรือหมดอายุ ลองใหม่อีกครั้ง" },
                { "OtpReused", "รหัสนี้ใช้ไปแล้ว รอเลขชุดถัดไป (~30 วินาที)" },
                { "OtpLocked", "กรอกผิดหลายครั้งเกินไป รอสักครู่แล้วลองใหม่" },

                { "SelectApps", "เลือกเบราว์เซอร์" },
                { "AllAppsUseProxy", "ทุกเบราว์เซอร์ใช้พร็อกซี" },
                { "AppsSelected", "เลือกแล้ว {0} เบราว์เซอร์" },
                { "SelectBrowsers", "เลือกเบราว์เซอร์" },
                { "ChooseBrowsers", "เลือกเบราว์เซอร์ที่ต้องการใช้พร็อกซี" },
                { "NoAppsSelected", "ยังไม่ได้เลือกเบราว์เซอร์" },
                { "AppsSelectedCount", "เลือกแล้ว {0} เบราว์เซอร์" },
                { "OnlySelectedBrowsers", "เฉพาะเบราว์เซอร์ที่เลือกจะใช้พร็อกซี" },
                { "SelectAtLeastOneApp", "กรุณาเลือกอย่างน้อย 1 เบราว์เซอร์เพื่อใช้พร็อกซี" },
                { "Apply", "ตกลง" },
                { "Cancel", "ยกเลิก" },

                { "SelectTargets", "เลือก Browser / App" },
                { "ChooseTargets", "เลือกอย่างน้อย 1 browser หรือ app ที่จะใช้พร็อกซี" },
                { "NoTargetsSelected", "กรุณาเลือกอย่างน้อย 1 browser หรือ app" },
                { "TargetsSelectedCount", "เลือกแล้ว {0} รายการ" },
                { "OnlySelectedTargets", "เฉพาะ browser และ app ที่เลือกจะใช้พร็อกซี" },
                { "SelectAtLeastOneTargetApp", "กรุณาเลือก browser หรือ app อย่างน้อย 1 รายการก่อนเชื่อมต่อ" },
                { "AddApp", "เพิ่ม App" },
                { "CustomApp", "App ที่เพิ่มเอง" },
                { "NotInstalled", "ยังไม่ติดตั้ง" },
                { "BrowseForApp", "เลือกแอปพลิเคชัน" },

                { "Language", "ภาษา" },
                { "English", "English" },
                { "Thai", "ไทย" },
                { "Chinese", "จีน" }
            };
        }

        private static Dictionary<string, string> GetChineseStrings()
        {
            return new Dictionary<string, string>
            {
                { "AppName", "PKONE Proxy" },
                { "Username", "用户名" },
                { "PleaseWait", "请稍候..." },

                { "Connected", "已连接" },
                { "Disconnected", "已断开" },
                { "Connecting", "连接中..." },
                { "WaitingForNetwork", "等待网络..." },

                { "EnterUsernamePrompt", "请输入用户名" },
                { "InvalidUser", "用户名无效" },
                { "OutsideWorkingHours", "非工作时间" },
                { "DeviceMismatch", "此账号已绑定其他设备 — 请联系管理员" },
                { "ServerNotFound", "未找到服务器" },
                { "InvalidProxyUrl", "代理地址无效" },
                { "ErrorTitle", "错误" },
                { "FailedToStartProxy", "启动代理失败: {0}" },
                { "ErrorStopping", "停止时发生错误: {0}" },
                { "CannotReachServer", "无法连接服务器 - 请检查网络" },
                { "ServerError", "服务器错误 ({0})" },
                { "BadServerResponse", "服务器响应无效" },

                { "OtpTitle", "两步验证" },
                { "OtpScanInstruction", "用 Google Authenticator 扫描此二维码，然后输入 6 位验证码。" },
                { "OtpEnterInstruction", "请输入 Google Authenticator 中的 6 位验证码。" },
                { "OtpSecretLabel", "或手动输入此密钥:" },
                { "OtpConnect", "验证并连接" },
                { "OtpInvalid", "验证码无效或已过期，请重试。" },
                { "OtpReused", "该验证码已使用，请等待下一组（约30秒）。" },
                { "OtpLocked", "错误次数过多，请稍后再试。" },

                { "SelectApps", "选择浏览器" },
                { "AllAppsUseProxy", "所有浏览器使用代理" },
                { "AppsSelected", "已选择 {0} 个浏览器" },
                { "SelectBrowsers", "选择浏览器" },
                { "ChooseBrowsers", "选择要使用代理的浏览器" },
                { "NoAppsSelected", "尚未选择浏览器" },
                { "AppsSelectedCount", "已选择 {0} 个浏览器" },
                { "OnlySelectedBrowsers", "仅所选浏览器使用代理" },
                { "SelectAtLeastOneApp", "请至少选择一个浏览器使用代理" },
                { "Apply", "确定" },
                { "Cancel", "取消" },

                { "SelectTargets", "选择 Browser / App" },
                { "ChooseTargets", "至少选择一个 browser 或 app 使用代理" },
                { "NoTargetsSelected", "请至少选择一个 browser 或 app" },
                { "TargetsSelectedCount", "已选择 {0} 项" },
                { "OnlySelectedTargets", "仅所选 browser 和 app 使用代理" },
                { "SelectAtLeastOneTargetApp", "连接前请至少选择一个 browser 或 app" },
                { "AddApp", "添加 App" },
                { "CustomApp", "自定义 App" },
                { "NotInstalled", "未安装" },
                { "BrowseForApp", "选择应用程序" },

                { "Language", "语言" },
                { "English", "English" },
                { "Thai", "泰语" },
                { "Chinese", "中文" }
            };
        }

        public string Get(string key)
        {
            return this[key];
        }

        public string Get(string key, params object[] args)
        {
            var format = this[key];
            try
            {
                return string.Format(format, args);
            }
            catch
            {
                return format;
            }
        }
    }
}
