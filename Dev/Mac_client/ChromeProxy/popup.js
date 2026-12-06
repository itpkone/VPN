const settings = chrome.proxy.settings;
const status = document.querySelector("#status");
const toggle = document.querySelector("#toggle");
const endpoint = { scheme: "socks5", host: "127.0.0.1", port: 2080 };
let enabled = false;

async function refresh() {
  const { levelOfControl } = await settings.get({ incognito: false });
  enabled = levelOfControl === "controlled_by_this_extension";
  const canEnable = levelOfControl === "controllable_by_this_extension";
  toggle.disabled = !enabled && !canEnable;
  toggle.textContent = enabled ? "Disable OKProxy" : "Enable OKProxy";
  status.textContent = enabled ? "OKProxy enabled for this profile." :
    canEnable ? "OKProxy is off." : "Chrome policy or another extension controls the proxy.";
}

function showError(error) {
  toggle.disabled = true;
  status.textContent = error.message || "Chrome could not update the proxy.";
}

toggle.addEventListener("click", async () => {
  toggle.disabled = true;
  try {
    if (enabled) {
      await settings.clear({ scope: "regular" });
    } else {
      await settings.set({
        scope: "regular",
        value: { mode: "fixed_servers", rules: { singleProxy: endpoint } }
      });
    }
    await refresh();
  } catch (error) {
    showError(error);
  }
});

refresh().catch(showError);
