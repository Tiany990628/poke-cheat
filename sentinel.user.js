// ==UserScript==
// @name         PokéSurvivor 外掛前哨 (先裝這支)
// @namespace    poke-cheat
// @version      8.5.5
// @description  PokéSurvivor 外掛的前哨攔截: 搶先封鎖原版標籤, 主程式隨後接手。請先裝這支、再裝主程式; 只裝主程式也能動 (舊行為), 只裝這支則 15 秒後自動放行原版。
// @match        https://pokesurvivor.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==
 











































(function () {
  'use strict';
  if (window.top !== window.self) return;
  var E = window.__PC_EARLY = window.__PC_EARLY || {};
  if (E.armed || E.dup) return;
  E.ver = '8.5.2';
   
  try {
    var yt = +localStorage.getItem('pc.yield.v832') || 0;
    if (yt && Date.now() - yt < 600000) { E.yielded = true; return; }
  } catch (e) {}
  E.armed = true;
  E.t0 = Date.now();
  var evalOk = (function () { try { return (0, eval)('1') === 1; } catch (e) { return false; } })();

  function resolveRoot() { try { return document.documentElement || null; } catch (e) { return null; } }

  function releaseOriginal() {
    if (E.released || !E.src) return;
    E.released = true;
    try {
      var s = document.createElement('script');
      s.src = E.src; s.defer = true;
      (document.head || document.documentElement).appendChild(s);
    } catch (e) {}
  }
  function failsafe() {
    if (E.consumed || E.released) return;
     
    try { var r = resolveRoot(); if (r && r.getAttribute('data-pc-game')) { E.consumed = true; return; } } catch (e) {}
    releaseOriginal();
  }

   




  function claimCatch(abs, via) {
    if (E.src) return;
    E.src = abs;
    E.catchVia = via || 'scan';
    E.tagAt = Date.now() - E.t0;
     
    if (evalOk) {
      try {
        E.textP = fetch(abs, { credentials: 'same-origin' }).then(function (r) {
          if (!r.ok) throw new Error('http ' + r.status);
          return r.text();
        });
        E.textP.catch(function () {});
      } catch (e) {}
    }
    setTimeout(failsafe, 15000);
  }

  function handleScript(node, via) {
    if (E.src || !node || node.tagName !== 'SCRIPT') return;
    var src = node.getAttribute && node.getAttribute('src');
    if (!src || src.indexOf('app.min.js') < 0) return;
    if ((node.getAttribute('type') || '') === 'text/pc-blocked') return;
    var abs;
    try { abs = new URL(src, document.baseURI).href; } catch (e) { return; }
     
    try { node.type = 'text/pc-blocked'; node.removeAttribute('src'); if (node.parentNode) node.parentNode.removeChild(node); } catch (e) {}
    claimCatch(abs, via);
  }

  function arm() {
     





    try {
      document.addEventListener('beforeload', function (ev) {
        var u = (ev && ev.url) || '';
        if (!u || u.indexOf('app.min.js') < 0 || E.src) return;
        try { ev.preventDefault(); } catch (e) {}
        if (E.blUrl) return;
        try { E.blUrl = new URL(u, document.baseURI).href; } catch (e) { return; }
        setTimeout(function () { if (!E.src && E.blUrl) claimCatch(E.blUrl, 'beforeload'); }, 250);
      }, true);
    } catch (e) {}
    try {
      var mo = new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) for (var j = 0; j < muts[i].addedNodes.length; j++) {
          var n = muts[i].addedNodes[j];
          handleScript(n, 'mo');
          if (n && n.querySelectorAll) { var ss = n.querySelectorAll('script'); for (var k = 0; k < ss.length; k++) handleScript(ss[k], 'mo'); }
        }
      });
      mo.observe(document, { childList: true, subtree: true });
      E.moAt = Date.now() - E.t0;
      setTimeout(function () { try { mo.disconnect(); } catch (e) {} }, 20000);
    } catch (e) {}
    var scanFn = function () {
      if (E.src) { clearInterval(scanT); return; }
      var ss = document.querySelectorAll('script[src*="app.min.js"]');
      if (ss.length) handleScript(ss[0], 'scan');
    };
    var scanT = setInterval(scanFn, 50);
    scanFn();  
    setTimeout(function () { clearInterval(scanT); }, 20000);
  }

   



  arm();
   
  (function pollClaim() {
    var r = resolveRoot();
    if (!r) { setTimeout(pollClaim, 1); return; }
    var other = false;
    try {
      var attr = r.getAttribute('data-pc-boot');
      if (attr) other = true;
      else r.setAttribute('data-pc-boot', 'sentinel');
    } catch (e) {}
     

    if (other) { E.dup = true; return; }
    E.claimed = true;
  })();
})();
