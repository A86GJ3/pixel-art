/*!
 * app.js — 介面邏輯
 * 影像處理全部在瀏覽器本機完成，沒有任何上傳行為。
 */
(function () {
  'use strict';

  var PA = window.PixelArt;
  var $ = function (id) { return document.getElementById(id); };

  // ------------------------------------------------------------ 元素
  var el = {
    stage: $('stage'), board: $('board'),
    canvasResult: $('canvasResult'), canvasSource: $('canvasSource'),
    dropzone: $('dropzone'), file: $('file'),
    busy: $('busy'), busyFill: $('busyFill'), alert: $('alert'), readout: $('readout'),

    compare: $('compare'), compareLabel: $('compareLabel'), fit: $('fit'), zoomInput: $('zoomInput'),

    rail: $('rail'), replace: $('replace'), filename: $('filename'),
    pixelSize: $('pixelSize'), pixelSizeNum: $('pixelSizeNum'),
    sampling: $('sampling'), samplingHint: $('samplingHint'),
    palette: $('palette'), paletteHint: $('paletteHint'),
    colorLevels: $('colorLevels'), colorLevelsNum: $('colorLevelsNum'),
    fieldLevels: $('fieldLevels'), levelsNote: $('levelsNote'),
    paletteSize: $('paletteSize'), paletteSizeNum: $('paletteSizeNum'), fieldPaletteSize: $('fieldPaletteSize'),
    hardAlpha: $('hardAlpha'), alphaCutoff: $('alphaCutoff'), alphaCutoffNum: $('alphaCutoffNum'),
    fieldCutoff: $('fieldCutoff'),
    downscale: $('downscale'), keepTransparent: $('keepTransparent'),
    reset: $('reset'), save: $('save'), langswitch: document.querySelector('.langswitch')
  };

  // 下拉選單的顯示順序（與插件版一致）
  var SAMPLING_ORDER = [8, 4, 2, 0, 1, 3, 5, 6, 7];
  var PALETTE_ORDER = [0, 1];

  var MIN_SCALE = 0.15;
  var MAX_SCALE = 40;
  var FIT_PADDING = 40;

  // base 是 scale 1 時圖片在畫面上的尺寸，view 是使用者的平移縮放
  var base = { w: 0, h: 0 };
  var view = { scale: 1, x: 0, y: 0 };
  var viewDirty = false;    // 使用者動過視野後，視窗大小改變不再自動重新符合視窗

  var state = {
    lang: 'zh-TW',
    showSource: false,
    source: null,
    sourceName: '',
    result: null,
    busy: false,
    pending: false,
    token: 0
  };

  // ------------------------------------------------------------ 語言
  function t(key) {
    var pack = window.I18N.strings[state.lang];
    return (pack && pack[key] !== undefined) ? pack[key] : key;
  }

  function buildLangSwitch() {
    window.I18N.order.forEach(function (code) {
      var button = document.createElement('button');
      button.type = 'button';
      button.textContent = window.I18N.labels[code];
      button.setAttribute('lang', code);
      button.addEventListener('click', function () { setLang(code); });
      el.langswitch.appendChild(button);
    });
  }

  function setLang(code) {
    state.lang = code;
    var pack = window.I18N.strings[code];
    document.documentElement.lang = pack.htmlLang;

    document.querySelectorAll('[data-i18n]').forEach(function (node) {
      node.textContent = t(node.getAttribute('data-i18n'));
    });

    Array.prototype.forEach.call(el.langswitch.children, function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('lang') === code));
    });

    fillSelect(el.sampling, SAMPLING_ORDER, pack.samplingNames);
    fillSelect(el.palette, PALETTE_ORDER, pack.paletteNames);
    try { localStorage.setItem('pixelart.lang', code); } catch (e) { /* 無痕模式，忽略 */ }
    syncCompare();
    syncFields();
    renderReadout();
  }

  function fillSelect(select, order, names) {
    var current = select.value;
    select.innerHTML = '';
    order.forEach(function (value) {
      var option = document.createElement('option');
      option.value = String(value);
      option.textContent = names[value];
      select.appendChild(option);
    });
    if (current !== '') select.value = current;
  }

  // ------------------------------------------------------------ 參數
  function clamp(value, low, high) {
    return value < low ? low : (value > high ? high : value);
  }

  // 滑桿與數字輸入互相同步。數字框允許暫時空白，方便整段刪掉重打
  function linkNumber(range, number, onChange) {
    range.addEventListener('input', function () {
      number.value = range.value;
      onChange();
    });
    number.addEventListener('input', function () {
      if (number.value === '') return;
      var value = clamp(parseInt(number.value, 10) || +range.min, +range.min, +range.max);
      range.value = value;
      onChange();
    });
    // 失焦時才把越界或空白的輸入補正，打字過程中不打斷
    number.addEventListener('blur', function () {
      var value = clamp(parseInt(number.value, 10) || +range.value, +range.min, +range.max);
      number.value = value;
      range.value = value;
      onChange();
    });
  }

  function readOptions() {
    return {
      pixelSize: +el.pixelSize.value,
      sampling: +el.sampling.value,
      palette: +el.palette.value,
      colorLevels: +el.colorLevels.value,
      paletteSize: +el.paletteSize.value,
      hardAlpha: el.hardAlpha.checked,
      alphaCutoff: +el.alphaCutoff.value,
      downscale: el.downscale.checked,
      keepTransparent: el.keepTransparent.checked
    };
  }

  function setPair(range, number, value) {
    range.value = value;
    number.value = value;
  }

  function applyDefaults() {
    var d = PA.DEFAULTS;
    setPair(el.pixelSize, el.pixelSizeNum, d.pixelSize);
    setPair(el.colorLevels, el.colorLevelsNum, d.colorLevels);
    setPair(el.paletteSize, el.paletteSizeNum, d.paletteSize);
    setPair(el.alphaCutoff, el.alphaCutoffNum, d.alphaCutoff);
    el.sampling.value = String(d.sampling);
    el.palette.value = String(d.palette);
    el.hardAlpha.checked = d.hardAlpha;
    el.downscale.checked = d.downscale;
    el.keepTransparent.checked = d.keepTransparent;
    syncFields();
  }

  // 只有目前模式用得到的欄位才顯示，避免使用者調到沒作用的滑桿
  function syncFields() {
    var pack = window.I18N.strings[state.lang];
    var adaptive = +el.palette.value === PA.PALETTE.ADAPTIVE;

    el.fieldLevels.hidden = adaptive;
    el.fieldPaletteSize.hidden = !adaptive;
    el.fieldCutoff.hidden = !el.hardAlpha.checked;

    // 256 階等於每個通道都能表現原始值，滑桿到底時說明這件事
    var full = +el.colorLevels.value >= 256;
    el.levelsNote.hidden = !full;
    el.levelsNote.textContent = full ? pack.levelsFull : '';

    el.samplingHint.textContent = pack.samplingHints[+el.sampling.value] || '';
    el.paletteHint.textContent = pack.paletteHints[+el.palette.value] || '';
  }

  // ------------------------------------------------------------ 讀圖
  function showAlert(message) {
    el.alert.textContent = message;
    el.alert.hidden = !message;
  }

  function loadFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) { showAlert(t('errorType')); return; }
    showAlert('');

    var url = URL.createObjectURL(file);
    var image = new Image();
    image.onload = function () {
      URL.revokeObjectURL(url);
      var canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      var ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(image, 0, 0);

      state.source = ctx.getImageData(0, 0, canvas.width, canvas.height);
      state.sourceName = file.name.replace(/\.[^.]+$/, '');

      el.canvasSource.width = canvas.width;
      el.canvasSource.height = canvas.height;
      el.canvasSource.getContext('2d').drawImage(image, 0, 0);

      el.dropzone.hidden = true;
      el.stage.classList.remove('is-empty');
      el.filename.textContent = file.name;
      state.showSource = false;
      syncCompare();
      fitView();
      run();
    };
    image.onerror = function () {
      URL.revokeObjectURL(url);
      showAlert(t('errorDecode'));
    };
    image.src = url;
  }

  // ------------------------------------------------------------ 運算
  var worker = null;
  function getWorker() {
    if (worker !== null) return worker;
    try {
      worker = new Worker('assets/worker.js');
      worker.onmessage = onWorkerMessage;
      // new Worker() 不會因為載入失敗而丟例外，錯誤稍後才由 onerror 送達。
      // 此時請求已送出且不會再有回應，必須主動把狀態清乾淨。
      worker.onerror = function () { worker = false; recover(); };
    } catch (e) {
      // 以 file:// 開啟時瀏覽器可能擋下 Worker，改用主執行緒
      worker = false;
    }
    return worker;
  }

  function recover() {
    state.busy = false;
    state.pending = false;
    el.busy.hidden = true;
    run();
  }

  function onWorkerMessage(event) {
    var msg = event.data;
    if (msg.token !== state.token) return;   // 已被更新的請求取代

    if (msg.type === 'progress') { setProgress(msg.value); return; }

    if (msg.type === 'error') {
      finish();
      showAlert(t('errorProcess') + msg.message);
      return;
    }

    if (msg.type === 'done') {
      try {
        paint({
          data: new Uint8ClampedArray(msg.buffer),
          width: msg.width, height: msg.height,
          cellsX: msg.cellsX, cellsY: msg.cellsY,
          colorCount: msg.colorCount, trimmed: msg.trimmed
        });
      } catch (error) {
        showAlert(t('errorProcess') + error.message);
      }
      finish();
    }
  }

  function setProgress(value) { el.busyFill.style.width = Math.round(value * 100) + '%'; }

  function start() {
    state.busy = true;
    el.busy.hidden = false;
    setProgress(0);
  }

  function finish() {
    state.busy = false;
    el.busy.hidden = true;
    if (state.pending) { state.pending = false; run(); }
  }

  var timer = null;
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(run, 180);
  }

  function run() {
    if (!state.source) return;
    if (state.busy) { state.pending = true; return; }

    var options = readOptions();
    state.token++;
    start();

    var w = getWorker();
    if (w) {
      // 傳送前先複製一份，來源要保留給下一次重算
      var copy = new Uint8ClampedArray(state.source.data);
      w.postMessage({
        type: 'process', token: state.token, buffer: copy.buffer,
        width: state.source.width, height: state.source.height, options: options
      }, [copy.buffer]);
      return;
    }

    // 主執行緒後備路徑
    setTimeout(function () {
      try {
        paint(PA.process(state.source, options, setProgress));
      } catch (error) {
        showAlert(t('errorProcess') + error.message);
      }
      finish();
    }, 16);
  }

  function paint(result) {
    state.result = result;
    var canvas = el.canvasResult;
    canvas.width = result.width;
    canvas.height = result.height;
    canvas.getContext('2d').putImageData(new ImageData(result.data, result.width, result.height), 0, 0);
    renderReadout();
  }

  function renderReadout() {
    if (!state.source || !state.result) { el.readout.textContent = ''; return; }
    var pack = window.I18N.strings[state.lang];
    var r = state.result;
    el.readout.innerHTML =
      state.source.width + ' × ' + state.source.height +
      ' &rarr; <b>' + r.width + ' × ' + r.height + '</b>' +
      ' · ' + r.cellsX + ' × ' + r.cellsY + ' ' + pack.cells +
      ' · ' + r.colorCount + ' ' + pack.colors +
      (r.trimmed ? ' · ' + pack.trimmed : '');
  }

  // ------------------------------------------------------------ 檢視

  // 一顆布林造型的按鈕：顯示結果時是主色，顯示原圖時是白底
  function syncCompare() {
    var pack = window.I18N.strings[state.lang];
    el.canvasSource.hidden = !state.showSource;
    el.canvasResult.hidden = state.showSource;
    el.compare.setAttribute('aria-pressed', String(!state.showSource));
    el.compareLabel.textContent = state.showSource ? pack.viewOriginal : pack.viewResult;
  }

  function applyView() {
    el.board.style.width = base.w + 'px';
    el.board.style.height = base.h + 'px';
    el.board.style.transform =
      'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.scale + ')';
    el.zoomInput.value = Math.round(view.scale * 100);
  }

  // scale 1 時圖片剛好內縮在舞台裡，再置中
  function fitView() {
    if (!state.source) return;
    var rect = el.stage.getBoundingClientRect();
    var availW = Math.max(80, rect.width - FIT_PADDING * 2);
    var availH = Math.max(80, rect.height - FIT_PADDING * 2);
    var ratio = Math.min(availW / state.source.width, availH / state.source.height);

    base.w = Math.max(1, Math.round(state.source.width * ratio));
    base.h = Math.max(1, Math.round(state.source.height * ratio));
    view.scale = 1;
    view.x = (rect.width - base.w) / 2;
    view.y = (rect.height - base.h) / 2;
    viewDirty = false;
    applyView();
  }

  // 以舞台內的某一點為錨點縮放，該點在畫面上的位置維持不動
  function zoomAt(px, py, factor) {
    var next = clamp(view.scale * factor, MIN_SCALE, MAX_SCALE);
    if (next === view.scale) return;
    var k = next / view.scale;
    view.x = px - k * (px - view.x);
    view.y = py - k * (py - view.y);
    view.scale = next;
    viewDirty = true;
    applyView();
  }

  // 從數字框設定倍率時，以舞台中心為錨點
  function setZoom(percent) {
    if (!state.source) return;
    var rect = el.stage.getBoundingClientRect();
    var target = clamp(percent / 100, MIN_SCALE, MAX_SCALE);
    zoomAt(rect.width / 2, rect.height / 2, target / view.scale);
  }

  function bindViewer() {
    var pointers = new Map();
    var last = null;

    // 單指／滑鼠取單點，雙指取兩點的中心與間距
    function metrics() {
      var pts = [];
      pointers.forEach(function (p) { pts.push(p); });
      if (pts.length === 1) return { cx: pts[0].x, cy: pts[0].y, d: 0 };
      var dx = pts[1].x - pts[0].x, dy = pts[1].y - pts[0].y;
      return {
        cx: (pts[0].x + pts[1].x) / 2,
        cy: (pts[0].y + pts[1].y) / 2,
        d: Math.sqrt(dx * dx + dy * dy)
      };
    }

    el.stage.addEventListener('pointerdown', function (e) {
      if (!state.source) return;
      // 只有左鍵拖曳，右鍵與中鍵留給瀏覽器
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      el.stage.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      last = metrics();
      el.stage.classList.add('is-panning');
    });

    el.stage.addEventListener('pointermove', function (e) {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      var now = metrics();
      if (last) {
        view.x += now.cx - last.cx;
        view.y += now.cy - last.cy;
        viewDirty = true;
        applyView();
        // 雙指同時處理縮放，間距比例就是縮放倍率
        if (now.d > 0 && last.d > 0) {
          var rect = el.stage.getBoundingClientRect();
          zoomAt(now.cx - rect.left, now.cy - rect.top, now.d / last.d);
        }
      }
      last = now;
    });

    function release(e) {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      // 放開其中一指後基準要重算，否則剩下那指會瞬間跳一大段
      last = pointers.size ? metrics() : null;
      if (!pointers.size) el.stage.classList.remove('is-panning');
    }
    el.stage.addEventListener('pointerup', release);
    el.stage.addEventListener('pointercancel', release);

    el.stage.addEventListener('wheel', function (e) {
      if (!state.source) return;
      e.preventDefault();
      var rect = el.stage.getBoundingClientRect();
      // deltaMode 1 是以行為單位（Firefox），換算成大致等效的像素量
      var delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.pow(0.999, delta));
    }, { passive: false });

    el.stage.addEventListener('dblclick', function () { if (state.source) fitView(); });

    // 沒動過視野時，視窗大小改變就重新符合視窗；動過就保留使用者的位置
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(function () {
        if (state.source && !viewDirty) fitView();
      }).observe(el.stage);
    }
  }

  // ------------------------------------------------------------ 下載
  function save() {
    if (!state.result) return;
    var name = (state.sourceName || 'image') + '-pixelart-' + el.pixelSize.value + 'px.png';
    el.canvasResult.toBlob(function (blob) {
      var url = URL.createObjectURL(blob);
      var link = document.createElement('a');
      link.href = url;
      link.download = name;
      link.click();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }, 'image/png');
  }

  // ------------------------------------------------------------ 事件
  function bind() {
    el.dropzone.addEventListener('click', function () { el.file.click(); });
    el.replace.addEventListener('click', function () { el.file.click(); });
    el.file.addEventListener('change', function () {
      loadFile(this.files && this.files[0]);
      this.value = '';
    });

    ['dragenter', 'dragover'].forEach(function (type) {
      el.dropzone.addEventListener(type, function (e) {
        e.preventDefault();
        el.dropzone.classList.add('is-over');
      });
    });
    ['dragleave', 'drop'].forEach(function (type) {
      el.dropzone.addEventListener(type, function () { el.dropzone.classList.remove('is-over'); });
    });

    // 整個視窗都接受拖放，換圖時不必先按「換一張」
    window.addEventListener('dragover', function (e) { e.preventDefault(); });
    window.addEventListener('drop', function (e) {
      e.preventDefault();
      if (e.dataTransfer && e.dataTransfer.files.length) loadFile(e.dataTransfer.files[0]);
    });

    window.addEventListener('paste', function (e) {
      var items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      for (var i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') === 0) { loadFile(items[i].getAsFile()); return; }
      }
    });

    // 滑桿與數字框連動；運算本身用 debounce
    linkNumber(el.pixelSize, el.pixelSizeNum, function () { syncFields(); schedule(); });
    linkNumber(el.colorLevels, el.colorLevelsNum, function () { syncFields(); schedule(); });
    linkNumber(el.paletteSize, el.paletteSizeNum, function () { syncFields(); schedule(); });
    linkNumber(el.alphaCutoff, el.alphaCutoffNum, function () { syncFields(); schedule(); });

    ['sampling', 'palette', 'hardAlpha', 'downscale', 'keepTransparent'].forEach(function (key) {
      el[key].addEventListener('change', function () { syncFields(); run(); });
    });

    el.reset.addEventListener('click', function () { applyDefaults(); run(); });
    el.save.addEventListener('click', save);

    el.compare.addEventListener('click', function () {
      state.showSource = !state.showSource;
      syncCompare();
    });
    el.fit.addEventListener('click', fitView);

    el.zoomInput.addEventListener('change', function () {
      var value = parseInt(this.value, 10);
      if (!isNaN(value)) setZoom(value);
      this.value = Math.round(view.scale * 100);
    });

    el.rail.addEventListener('submit', function (e) { e.preventDefault(); });
    bindViewer();
  }

  // ------------------------------------------------------------ 啟動
  buildLangSwitch();
  var saved = null;
  try { saved = localStorage.getItem('pixelart.lang'); } catch (e) { /* 忽略 */ }
  setLang(window.I18N.strings[saved] ? saved : 'zh-TW');
  applyDefaults();
  el.stage.classList.add('is-empty');
  bind();
})();
