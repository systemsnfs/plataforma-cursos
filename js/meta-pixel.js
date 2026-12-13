/* Marketing tracking: public landing page only. No form or account data. */
(function () {
  "use strict";
  if (location.search && Array.from(new URLSearchParams(location.search).keys()).some(k => !/^(utm_(source|medium|campaign|content|term|id)|fbclid)$/i.test(k))) return;
  const key = "legion_marketing_consent_v1";
  let choice = null, loaded = false, viewed = false, observer;
  try { choice = localStorage.getItem(key); } catch (_) {}
  function track(name) {
    if (choice === "yes" && loaded && typeof window.fbq === "function") window.fbq("track", name);
  }
  function start() {
    if (loaded) { window.fbq("consent", "grant"); return; }
    if (window.fbq) return;
    !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
    n.callMethod.apply(n,arguments):n.queue.push(arguments)};
    if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
    n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;
    s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)
    }(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
    loaded = true;
    window.fbq("set", "autoConfig", false, "29523086377319017");
    window.fbq("init", "29523086377319017");
    track("PageView");
    const offer = document.getElementById("curso");
    if (offer && "IntersectionObserver" in window) {
      observer = new IntersectionObserver(entries => {
        if (!viewed && choice === "yes" && entries.some(e => e.isIntersecting)) {
          viewed = true; track("ViewContent"); observer.disconnect();
        }
      });
      observer.observe(offer);
    }
  }
  // Track explicit navigation to the public course checkout, without form data.
  document.addEventListener("click", event => {
    const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!link || event.defaultPrevented) return;
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin || url.pathname !== "/checkout.html") return;
    if (choice !== "yes" || !loaded || typeof window.fbq !== "function") return;
    track("InitiateCheckout");
    // Give the browser time to dispatch the event before same-tab navigation.
    if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && (!link.target || link.target === "_self") && !link.hasAttribute("download")) {
      event.preventDefault();
      window.setTimeout(() => location.assign(url.href), 350);
    }
  });
  const panel = document.createElement("section");
  panel.setAttribute("aria-label", "Preferências de cookies de publicidade");
  panel.style.cssText = "position:fixed;bottom:16px;left:16px;right:16px;max-width:520px;z-index:9999;background:#14281e;color:#fff;border:1px solid #b89a60;border-radius:12px;padding:16px;font:14px/1.5 Arial,sans-serif;box-shadow:0 4px 20px #0005";
  panel.innerHTML = '<strong>Cookies de publicidade</strong><p>Com sua autorização, usamos o Pixel da Meta para medir visitas e interesse no curso e avaliar anúncios. Você pode recusar sem perder acesso ao site ou mudar sua escolha a qualquer momento.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" data-choice="yes">Aceitar publicidade</button><button type="button" data-choice="no">Recusar publicidade</button></div>';
  panel.querySelectorAll("button").forEach(b => {
    b.style.cssText = "padding:10px;border:1px solid #b89a60;border-radius:6px;background:#fff;color:#14281e;cursor:pointer;font:inherit";
    b.addEventListener("click", () => {
      choice = b.dataset.choice;
      try { localStorage.setItem(key, choice); } catch (_) {}
      panel.hidden = true;
      if (choice === "yes") start();
      else if (loaded) {
        window.fbq("consent", "revoke");
        if (observer) observer.disconnect();
        for (const name of ["_fbp","_fbc"]) {
          document.cookie = name + "=; Max-Age=0; path=/";
          document.cookie = name + "=; Max-Age=0; path=/; domain=.missaolegiao.com.br";
        }
        location.reload();
      }
    });
  });
  panel.hidden = choice === "yes" || choice === "no";
  document.body.appendChild(panel);
  const settings = document.createElement("button");
  settings.type = "button";
  settings.textContent = "Preferências de cookies";
  settings.style.cssText = "background:transparent;color:inherit;border:1px solid currentColor;border-radius:6px;padding:6px;cursor:pointer;font:inherit";
  settings.addEventListener("click", () => { panel.hidden = false; panel.querySelector("button").focus(); });
  (document.querySelector(".home-footer-links") || document.body).appendChild(settings);
  if (choice === "yes") start();
})();
