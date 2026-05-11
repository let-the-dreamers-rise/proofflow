/**
 * ProofFlow embed widget.
 *
 * Drop into a partner's merchant dashboard:
 *
 *   <div id="proofflow-credit"></div>
 *   <script src="https://app.proofflow.dev/embed.js"
 *           data-partner="razorpay"
 *           data-merchant-id="acct_LZ9..."
 *           data-target="#proofflow-credit"
 *           data-theme="dark"
 *           data-currency="INR"
 *           async></script>
 *
 * The widget renders an iframe pointed at /embed?partner=…&merchantId=…&theme=…
 * and listens for postMessage events to bubble height + lifecycle events back
 * to the host page so the partner can react to score completion.
 *
 * Events emitted on `window.addEventListener('message', ...)`:
 *   { source: 'proofflow', type: 'ready' }
 *   { source: 'proofflow', type: 'connected', processor }
 *   { source: 'proofflow', type: 'scored',  scoreBand, eligibleUsdCents }
 *   { source: 'proofflow', type: 'drawn',   amountUsdCents }
 *   { source: 'proofflow', type: 'error',   message }
 *
 * No host-page data ever leaves the host. Merchant revenue is encrypted in
 * the iframe before any network call.
 */
(function () {
  'use strict';
  if (window.__proofflowEmbedLoaded) return;
  window.__proofflowEmbedLoaded = true;

  var current = document.currentScript;
  if (!current) return;

  function attr(name, fallback) {
    var v = current.getAttribute('data-' + name);
    return v == null || v === '' ? fallback : v;
  }

  var partner = attr('partner', 'unknown');
  var merchantId = attr('merchant-id', '');
  var target = attr('target', null);
  var theme = attr('theme', 'light');
  var currency = attr('currency', 'USD');
  var origin = attr('origin', 'https://app.proofflow.dev');

  var host;
  if (target) {
    host = document.querySelector(target);
  } else {
    host = document.createElement('div');
    current.parentNode.insertBefore(host, current.nextSibling);
  }
  if (!host) {
    console.warn('[proofflow] target ' + target + ' not found');
    return;
  }

  host.style.minHeight = '420px';
  host.style.position = 'relative';

  var iframe = document.createElement('iframe');
  var qs =
    'partner=' +
    encodeURIComponent(partner) +
    '&merchantId=' +
    encodeURIComponent(merchantId) +
    '&theme=' +
    encodeURIComponent(theme) +
    '&currency=' +
    encodeURIComponent(currency) +
    '&parent=' +
    encodeURIComponent(window.location.origin);
  iframe.src = origin + '/embed?' + qs;
  iframe.style.width = '100%';
  iframe.style.minHeight = '420px';
  iframe.style.border = '0';
  iframe.style.borderRadius = '12px';
  iframe.style.colorScheme = theme;
  iframe.allow = 'clipboard-write; publickey-credentials-create; publickey-credentials-get';
  iframe.title = 'ProofFlow private credit';
  iframe.referrerPolicy = 'origin';

  host.appendChild(iframe);

  function handleMessage(event) {
    if (event.source !== iframe.contentWindow) return;
    if (!event.data || event.data.source !== 'proofflow') return;
    var msg = event.data;
    if (msg.type === 'resize' && typeof msg.height === 'number') {
      iframe.style.height = msg.height + 'px';
      return;
    }
    var ev = new CustomEvent('proofflow:' + msg.type, { detail: msg });
    window.dispatchEvent(ev);
  }
  window.addEventListener('message', handleMessage);
})();
