namespace MyProxyApp.Gui.Models
{
    public class ServerItem
    {
        public string Id { get; set; } = "";
        public string host { get; set; } = "";
        public int port { get; set; }
        public string username { get; set; } = "";
        public string uuid { get; set; } = "";
        public string sni { get; set; } = "";
        public string location { get; set; } = "";
        public string name { get; set; } = "";

        // Transport security: "tls" (default, legacy VLESS+TLS nodes) or "reality"
        // (VLESS+REALITY — traffic mimics the `sni` site so ISPs can't fingerprint
        // it as a VPN). REALITY fields below are only read when security == "reality".
        public string security { get; set; } = "tls";
        public string publicKey { get; set; } = "";   // REALITY server public key (pbk)
        public string shortId { get; set; } = "";      // REALITY short id (sid)
        public string fingerprint { get; set; } = "chrome"; // uTLS fingerprint (fp)
        public string flow { get; set; } = "";          // e.g. xtls-rprx-vision

        public string DisplayName => string.IsNullOrWhiteSpace(name) ? host : name;

        public string HostPort
        {
            get
            {
                if (string.IsNullOrWhiteSpace(host)) return "";
                return port > 0 ? $"{host}:{port}" : host;
            }
        }

        public string HostOnly
        {
            get
            {
                return string.IsNullOrWhiteSpace(host) ? "" : host;
            }
        }

        // Flag emoji based on location/name
        public string FlagEmoji => GetFlagEmoji();

        // Country code for flagcdn
        public string CountryCode => GetCountryCode();

        // Flag URL from flagcdn
        public string FlagUrl => string.IsNullOrEmpty(CountryCode) ? "" : $"https://flagcdn.com/w40/{CountryCode}.png";

        private string GetCountryCode()
        {
            var text = (location + " " + name).ToUpper();

            // Country code mapping
            if (text.Contains("US") || text.Contains("UNITED STATES") || text.Contains("AMERICA")) return "us";
            if (text.Contains("UK") || text.Contains("UNITED KINGDOM") || text.Contains("BRITAIN")) return "gb";
            if (text.Contains("JP") || text.Contains("JAPAN")) return "jp";
            if (text.Contains("SG") || text.Contains("SINGAPORE")) return "sg";
            if (text.Contains("HK") || text.Contains("HONG KONG")) return "hk";
            if (text.Contains("DE") || text.Contains("GERMANY")) return "de";
            if (text.Contains("NL") || text.Contains("NETHERLANDS")) return "nl";
            if (text.Contains("AU") || text.Contains("AUSTRALIA")) return "au";
            if (text.Contains("CA") || text.Contains("CANADA")) return "ca";
            if (text.Contains("FR") || text.Contains("FRANCE")) return "fr";
            if (text.Contains("GB")) return "gb";
            if (text.Contains("IN") || text.Contains("INDIA")) return "in";
            if (text.Contains("KR") || text.Contains("KOREA") || text.Contains("SOUTH KOREA")) return "kr";
            if (text.Contains("TW") || text.Contains("TAIWAN")) return "tw";
            if (text.Contains("TH") || text.Contains("THAILAND")) return "th";
            if (text.Contains("VN") || text.Contains("VIETNAM")) return "vn";
            if (text.Contains("MY") || text.Contains("MALAYSIA")) return "my";
            if (text.Contains("ID") || text.Contains("INDONESIA")) return "id";
            if (text.Contains("PH") || text.Contains("PHILIPPINES")) return "ph";
            if (text.Contains("BR") || text.Contains("BRAZIL")) return "br";
            if (text.Contains("RU") || text.Contains("RUSSIA")) return "ru";
            if (text.Contains("IT") || text.Contains("ITALY")) return "it";
            if (text.Contains("ES") || text.Contains("SPAIN")) return "es";
            if (text.Contains("CH") || text.Contains("SWITZERLAND")) return "ch";
            if (text.Contains("SE") || text.Contains("SWEDEN")) return "se";
            if (text.Contains("NO") || text.Contains("NORWAY")) return "no";
            if (text.Contains("FI") || text.Contains("FINLAND")) return "fi";
            if (text.Contains("DK") || text.Contains("DENMARK")) return "dk";
            if (text.Contains("PL") || text.Contains("POLAND")) return "pl";
            if (text.Contains("IE") || text.Contains("IRELAND")) return "ie";
            if (text.Contains("AT") || text.Contains("AUSTRIA")) return "at";
            if (text.Contains("BE") || text.Contains("BELGIUM")) return "be";
            if (text.Contains("PT") || text.Contains("PORTUGAL")) return "pt";
            if (text.Contains("CZ") || text.Contains("CZECH")) return "cz";
            if (text.Contains("RO") || text.Contains("ROMANIA")) return "ro";
            if (text.Contains("HU") || text.Contains("HUNGARY")) return "hu";
            if (text.Contains("IL") || text.Contains("ISRAEL")) return "il";
            if (text.Contains("AE") || text.Contains("UAE") || text.Contains("DUBAI")) return "ae";
            if (text.Contains("SA") || text.Contains("SAUDI")) return "sa";
            if (text.Contains("TR") || text.Contains("TURKEY")) return "tr";
            if (text.Contains("MX") || text.Contains("MEXICO")) return "mx";
            if (text.Contains("AR") || text.Contains("ARGENTINA")) return "ar";
            if (text.Contains("CL") || text.Contains("CHILE")) return "cl";
            if (text.Contains("CO") || text.Contains("COLOMBIA")) return "co";
            if (text.Contains("ZA") || text.Contains("SOUTH AFRICA")) return "za";
            if (text.Contains("EG") || text.Contains("EGYPT")) return "eg";
            if (text.Contains("NG") || text.Contains("NIGERIA")) return "ng";
            if (text.Contains("KE") || text.Contains("KENYA")) return "ke";
            if (text.Contains("NZ") || text.Contains("NEW ZEALAND")) return "nz";

            return ""; // Default empty
        }

        private string GetFlagEmoji()
        {
            var code = CountryCode;
            if (string.IsNullOrEmpty(code)) return "🌐";

            // Convert country code to flag emoji
            return code switch
            {
                "us" => "🇺🇸",
                "gb" => "🇬🇧",
                "jp" => "🇯🇵",
                "sg" => "🇸🇬",
                "hk" => "🇭🇰",
                "de" => "🇩🇪",
                "nl" => "🇳🇱",
                "au" => "🇦🇺",
                "ca" => "🇨🇦",
                "fr" => "🇫🇷",
                "in" => "🇮🇳",
                "kr" => "🇰🇷",
                "tw" => "🇹🇼",
                "th" => "🇹🇭",
                "vn" => "🇻🇳",
                "my" => "🇲🇾",
                "id" => "🇮🇩",
                "ph" => "🇵🇭",
                "br" => "🇧🇷",
                "ru" => "🇷🇺",
                "it" => "🇮🇹",
                "es" => "🇪🇸",
                "ch" => "🇨🇭",
                "se" => "🇸🇪",
                "no" => "🇳🇴",
                "fi" => "🇫🇮",
                "dk" => "🇩🇰",
                "pl" => "🇵🇱",
                "ie" => "🇮🇪",
                "at" => "🇦🇹",
                "be" => "🇧🇪",
                "pt" => "🇵🇹",
                "cz" => "🇨🇿",
                "ro" => "🇷🇴",
                "hu" => "🇭🇺",
                "il" => "🇮🇱",
                "ae" => "🇦🇪",
                "sa" => "🇸🇦",
                "tr" => "🇹🇷",
                "mx" => "🇲🇽",
                "ar" => "🇦🇷",
                "cl" => "🇨🇱",
                "co" => "🇨🇴",
                "za" => "🇿🇦",
                "eg" => "🇪🇬",
                "ng" => "🇳🇬",
                "ke" => "🇰🇪",
                "nz" => "🇳🇿",
                _ => "🌐"
            };
        }
    }
}