enum AppLanguage: String, CaseIterable {
    case english = "EN"
    case thai = "TH"
    case chinese = "ZH"
    case indonesian = "ID"

    var label: String {
        switch self {
        case .english: "🇬🇧 EN"
        case .thai: "🇹🇭 TH"
        case .chinese: "🇨🇳 ZH"
        case .indonesian: "🇮🇩 ID"
        }
    }

    var name: String {
        switch self {
        case .english: "English"
        case .thai: "ไทย"
        case .chinese: "中文"
        case .indonesian: "Indonesia"
        }
    }

    func text(_ key: String) -> String {
        guard self != .english, let translation = Self.strings[key] else { return key }
        switch self {
        case .english: return key
        case .thai: return translation.thai
        case .chinese: return translation.chinese
        case .indonesian: return translation.indonesian
        }
    }

    private static let strings: [String: (thai: String, chinese: String, indonesian: String)] = [
        "Username": ("ชื่อผู้ใช้", "用户名", "Nama pengguna"),
        "Enter username": ("กรอกชื่อผู้ใช้", "输入用户名", "Masukkan nama pengguna"),
        "Disconnected": ("ไม่ได้เชื่อมต่อ", "未连接", "Terputus"),
        "Checking account…": ("กำลังตรวจสอบบัญชี…", "正在验证账户…", "Memeriksa akun…"),
        "Starting local proxy…": ("กำลังเริ่มพร็อกซี…", "正在启动本地代理…", "Memulai proksi lokal…"),
        "Local proxy ready": ("พร็อกซีพร้อมใช้งาน", "本地代理已就绪", "Proksi lokal siap"),
        "Download": ("ดาวน์โหลด", "下载", "Unduh"),
        "Upload": ("อัปโหลด", "上传", "Unggah"),
        "Browser and app setup": ("ตั้งค่าเบราว์เซอร์และแอป", "浏览器和应用设置", "Pengaturan browser dan aplikasi"),
        "Chrome extension or manual setup": ("ส่วนขยาย Chrome หรือตั้งค่าด้วยตนเอง", "Chrome 扩展或手动配置", "Ekstensi Chrome atau pengaturan manual"),
        "Open the OKProxy extension in the Chrome profile you want to use. Choose Enable OKProxy when the local proxy is ready.": ("เปิดส่วนขยาย OKProxy ในโปรไฟล์ Chrome ที่ต้องการ แล้วเปิดใช้งานเมื่อพร็อกซีพร้อม", "在要使用的 Chrome 个人资料中打开 OKProxy 扩展。本地代理就绪后启用 OKProxy。", "Buka ekstensi OKProxy di profil Chrome yang ingin digunakan. Pilih Aktifkan OKProxy setelah proksi lokal siap."),
        "Other browsers and apps": ("เบราว์เซอร์และแอปอื่น ๆ", "其他浏览器和应用", "Browser dan aplikasi lain"),
        "Enter this address in the app’s proxy settings.": ("กรอกที่อยู่นี้ในการตั้งค่าพร็อกซีของแอป", "请在应用的代理设置中输入此地址。", "Masukkan alamat ini di pengaturan proksi aplikasi."),
        "Done": ("เสร็จสิ้น", "完成", "Selesai"),
        "Cancel": ("ยกเลิก", "取消", "Batal"),
        "Continue": ("ดำเนินการต่อ", "继续", "Lanjutkan"),
        "Authenticator code": ("รหัสยืนยันตัวตน", "身份验证器验证码", "Kode autentikator"),
        "Six-digit code": ("รหัส 6 หลัก", "六位验证码", "Kode enam digit"),
        "In Google Authenticator, tap +, choose Scan a QR code, and scan this code.": ("ใน Google Authenticator แตะ + เลือกสแกนคิวอาร์โค้ด แล้วสแกนโค้ดนี้", "在 Google Authenticator 中点按 +，选择扫描二维码，然后扫描此码。", "Di Google Authenticator, ketuk +, pilih Pindai kode QR, lalu pindai kode ini."),
        "Open your authenticator app and find the six-digit code for your PKONE Proxy account.": ("เปิดแอปยืนยันตัวตนและดูรหัส 6 หลักของบัญชี OKProxy", "打开身份验证器，查找 OKProxy 账户的六位验证码。", "Buka aplikasi autentikator dan cari kode enam digit untuk akun OKProxy Anda."),
        "Enter a six-digit authenticator code.": ("กรอกรหัสยืนยันตัวตน 6 หลัก", "请输入六位验证码。", "Masukkan kode autentikator enam digit."),
        "Enter your authenticator code and try again.": ("กรอกรหัสยืนยันตัวตนแล้วลองอีกครั้ง", "请输入验证码后重试。", "Masukkan kode autentikator Anda dan coba lagi."),
        "The authenticator code is invalid.": ("รหัสยืนยันตัวตนไม่ถูกต้อง", "验证码无效。", "Kode autentikator tidak valid."),
        "Wait for a fresh authenticator code.": ("รอรหัสยืนยันตัวตนใหม่", "请等待新的验证码。", "Tunggu kode autentikator baru."),
        "Too many attempts. Try again in a few minutes.": ("ลองหลายครั้งเกินไป โปรดลองอีกครั้งในอีกไม่กี่นาที", "尝试次数过多，请稍后重试。", "Terlalu banyak percobaan. Coba lagi dalam beberapa menit."),
        "Loading authenticator setup…": ("กำลังโหลดการตั้งค่าแอปยืนยันตัวตน…", "正在加载验证器设置…", "Memuat pengaturan autentikator…"),
        "Scan the setup QR code, then enter your six-digit code.": ("สแกนคิวอาร์โค้ด แล้วกรอกรหัส 6 หลัก", "请扫描设置二维码，然后输入六位验证码。", "Pindai kode QR pengaturan, lalu masukkan kode enam digit."),
        "This account is disabled.": ("บัญชีนี้ถูกปิดใช้งาน", "此账户已停用。", "Akun ini dinonaktifkan."),
        "Connection is outside your allowed hours.": ("อยู่นอกเวลาที่อนุญาตให้เชื่อมต่อ", "当前时间不在允许连接的时段内。", "Koneksi di luar jam yang diizinkan."),
        "No proxy server is available for this account.": ("ไม่มีพร็อกซีสำหรับบัญชีนี้", "此账户没有可用的代理服务器。", "Tidak ada server proksi yang tersedia untuk akun ini."),
        "Account not found.": ("ไม่พบบัญชี", "找不到账户。", "Akun tidak ditemukan."),
        "Could not reach the PKONE Proxy API.": ("ไม่สามารถติดต่อ PKONE Proxy API", "无法连接 PKONE Proxy API。", "Tidak dapat menghubungi API OKProxy."),
        "Sign-in expired. Connect again to enter a new code.": ("การเข้าสู่ระบบหมดอายุ โปรดเชื่อมต่อและกรอกรหัสใหม่", "登录已过期，请重新连接并输入新验证码。", "Sesi masuk kedaluwarsa. Hubungkan kembali untuk memasukkan kode baru."),
        "Connect": ("เชื่อมต่อ", "连接", "Hubungkan"),
        "Disconnect": ("ตัดการเชื่อมต่อ", "断开连接", "Putuskan koneksi"),
        "Cancel connection": ("ยกเลิกการเชื่อมต่อ", "取消连接", "Batalkan koneksi"),
        "Connection time": ("เวลาเชื่อมต่อ", "连接时长", "Durasi koneksi"),
        "Traffic through the local OKProxy proxy.": ("ปริมาณข้อมูลผ่านพร็อกซี OKProxy", "经过 OKProxy 本地代理的流量。", "Lalu lintas melalui proksi lokal OKProxy."),
    ]
}
