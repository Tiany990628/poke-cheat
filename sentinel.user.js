// ==UserScript==
// @name         PokéSurvivor 外掛前哨 (先裝這支)
// @namespace    poke-cheat
// @version      8.5.5
// @description  PokéSurvivor 外掛的前哨攔截: 搶先封鎖原版標籤, 主程式隨後接手。請先裝這支、再裝主程式; 只裝主程式也能動 (舊行為), 只裝這支則 15 秒後自動放行原版。
// @match        https://pokesurvivor.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==
/* v8.5.1 前哨 (TEST31.md): 與主程式分離的極小攔截腳本。
 * 真機 v8.5.0 根因: 主程式單檔 3.77MB, JSC 從注入到第一行執行需
 * ~110-140ms (本機 WebKit 量測; 只取 speed+intercept 只要 ~4ms),
 * 而遊戲頁 app.min.js 標籤在導航後 ~100ms 就被解析插入、deferred
 * 在解析結束即執行 — 主程式的 MutationObserver 還沒裝好就錯過插入,
 * 事後 50ms 掃描只能攔到已執行的屍體 -> inject() 看到 sign=canvas
 * 恆判 original-first。6859 時代是險勝, 6512 起恆輸。
 * 前哨只做四件事, 編譯+執行在個位數 ms 內完成, 文件一建立就上崗:
 *   1) 佔位 (與主程式同協議 data-pc-boot, 值 'sentinel' 以資識別);
 *   2) beforeload + MutationObserver + 掃描, 攔到 app.min.js 立即中和;
 *   3) 順手預抓 bundle 原文 (Promise 存 window.__PC_EARLY.textP),
 *      主程式接手後免等下載 (行動網路上這段與主程式編譯/備世界重疊);
 *   4) 主程式缺席保險: 攔截後 15 秒未被接手 -> 放行原版標籤,
 *      遊戲至少能原版開機 (安全降級不犧牲)。
 * 讓路旗標 (pc.yield.v832) 優先: 讓路時前哨不佔位、不攔截,
 * 主程式自己的 YIELD 分支會處理 (原版開機 + 面板)。
 * 前哨與主程式同世界時靠 window.__PC_EARLY 交接; 不同世界時主程式
 * 靠它自己的 fallback-2 自癒 (標籤已被中和、遊戲未開機 -> 主動載入),
 * 前哨的缺席保險則不會觸發 (已被接手判定見 __PC_EARLY.consumed —
 * 跨世界看不到時, 主程式 fallback-2 注入成功會出現 data-pc-game,
 * 前哨放行前也會查這個 DOM 旗標, 雙保險)。
 *
 * v8.5.2 同步上崗 (TEST32.md): v8.5.1 真機「先行後壞」根因 —
 * arm() 被 pollClaim (setTimeout 1ms 巨集任務迴圈, 等 documentElement
 * 出現才 set 佔位) 擋在後面。WebKit 對 parser 插入的 deferred script
 * 在「準備」後就鎖進解析結束執行清單: 只有在插入當下的微任務檢查點
 * (MutationObserver 回呼) 移除節點才來得及把它移出清單; 巨集任務
 * 時間點的移除 (掃描/定時器) 就算把節點摘掉, 已準備好的 script 仍會
 * 在解析結束時執行 (本機 WebKit 決定性重現: 定時器@150ms 移除、
 * fetch@800ms 才完成, 照樣執行; MO 微任務移除則 3/3 擋下)。
 * 首次載入 (無 SW、網路慢) 解析慢, pollClaim 迴圈還來得及在標籤
 * (~100ms) 前 arm -> MO 攔截成功; 遊戲 bundle 在 window load 註冊
 * 的 Service Worker (sw.js, ps-code-v2) + HTTP 快取 (max-age=600)
 * 讓後續載入的 head 經典 script 與標籤插入大幅提前, 且 parser 被
 * 經典 script 執行佔住主執行緒, pollClaim 的 setTimeout 被餓死 ->
 * arm 落在標籤插入之後, 攔截退化為 50ms 掃描 (巨集任務) -> 節點
 * 摘了、原版照樣在解析結束執行 -> 主程式 prepareWorld 的 ~3.5 秒
 * 內原版開機完成 -> sign=canvas 恆判 original-first。
 * 修法: arm() 改在前哨求值當下同步呼叫 (observe(document) 在
 * document-start 即可用, 主程式 intercept 同理), pollClaim 只負責
 * data-pc-boot 佔位/dup 協議, 不再擋攔截機器。dup 判定改為只記
 * E.dup 供診斷, 不撤 MO (中和是冪等協作, 佔位者的 catch 會回填/
 * 接手 EARLY)。另加埋點 E.moAt (MO 註冊時刻) 與 E.catchVia
 * ('mo'|'scan'|'beforeload'), 面板 why/marks 據此分辨攔截路徑。 */
(function () {
  'use strict';
  if (window.top !== window.self) return;
  var E = window.__PC_EARLY = window.__PC_EARLY || {};
  if (E.armed || E.dup) return;
  E.ver = '8.5.2';
  /* 讓路中: 不上崗 */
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
    /* 跨世界接手偵測: 主程式注入成功會在 <html> 留 data-pc-game */
    try { var r = resolveRoot(); if (r && r.getAttribute('data-pc-game')) { E.consumed = true; return; } } catch (e) {}
    releaseOriginal();
  }

  /* 認領攔截: 記錄 URL、預抓、掛缺席保險。節點中和由 handleScript
   * 在呼叫本函式前完成; beforeload 的延遲接手則無節點可中和
   * (preventDefault 已試, 元素未進 DOM 的情況下也沒有可執行的標籤)。
   * via: 'mo' (觀察者微任務, 唯一能把 deferred 移出執行清單的路徑) /
   * 'scan' (掃描, 巨集任務 — 診斷上視為遲到) / 'beforeload'。 */
  function claimCatch(abs, via) {
    if (E.src) return;
    E.src = abs;
    E.catchVia = via || 'scan';
    E.tagAt = Date.now() - E.t0;
    /* 預抓 bundle 原文 (僅 eval 路徑需要; mega 路徑不用, 不浪費流量) */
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
    /* 先中和標籤 (與主程式同手法), 任何後續動作出錯都不擋接管 */
    try { node.type = 'text/pc-blocked'; node.removeAttribute('src'); if (node.parentNode) node.parentNode.removeChild(node); } catch (e) {}
    claimCatch(abs, via);
  }

  function arm() {
    /* Safari beforeload: 解析器真正載入前的另一道封鎖點 (Chrome 無此事件)。
     * v8.5.1 教訓 (TEST31 A3): beforeload 只能 preventDefault + 記 URL,
     * 不可在此認領攔截 (設 E.src) — 若該 WebKit 版本 preventDefault 擋不住
     * deferred 執行, 節點又已被自己的認領 disarm, 原版照樣開機。
     * 節點路徑 (observer/scan) 才是正規中和點; 250ms 後仍沒攔到
     * (例如元素根本沒進 DOM) 才由 beforeload 紀錄接手 claimCatch。 */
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
    scanFn(); /* 立即掃一次: 標籤可能已在觀察者裝好前插入 */
    setTimeout(function () { clearInterval(scanT); }, 20000);
  }

  /* ---- v8.5.2: 攔截機器同步上崗 (TEST32) ----
   * arm() 必須在求值當下就呼叫: MO 只有在標籤插入前註冊, 才能在
   * 插入的微任務檢查點移除節點 (見檔頭)。佔位 (data-pc-boot) 只是
   * 協議/診斷用, 改為平行進行, 不再擋 arm。 */
  arm();
  /* ---- 佔位: documentElement 出現後 check-and-set (僅協議/診斷) ---- */
  (function pollClaim() {
    var r = resolveRoot();
    if (!r) { setTimeout(pollClaim, 1); return; }
    var other = false;
    try {
      var attr = r.getAttribute('data-pc-boot');
      if (attr) other = true;
      else r.setAttribute('data-pc-boot', 'sentinel');
    } catch (e) {}
    /* 已有人佔位: 只記錄供診斷, 不撤攔截 — 中和是冪等操作, 佔位者
     * (主程式) 的 catch 會回填/接手 EARLY, 多擋一層只有好處。 */
    if (other) { E.dup = true; return; }
    E.claimed = true;
  })();
})();
