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
    dropzone: $('dropzone'), file: $('file'), viewer: $('viewer'),
    frame: $('frame'), canvasResult: $('canvasResult'), canvasSource: $('canvasSource'),
    wipeRange: $('wipeRange'), readout: $('readout'), alert: $('alert'),
    busy: $('busy'), busyFill: $('busyFill'),
    rail: $('rail'), replace: $('replace'), filename: $('filename'),
    pixelSize: $('pixelSize'), pixelSizeOut: $('pixelSizeOut'),
    sampling: $('sampling'), samplingHint: $('samplingHint'),
    palette: $('palette'), paletteHint: $('paletteHint'),
    colorLevels: $('colorLevels'), colorLevelsOut: $('colorLevelsOut'), fieldLevels: $('fieldLevels'),
    paletteSize: $('paletteSize'), paletteSizeOut: $('paletteSizeOut'), fieldPaletteSize: $('fieldPaletteSize'),
    hardAlpha: $('hardAlpha'), alphaCutoff: $('alphaCutoff'), alphaCutoffOut: $('alphaCutoffOut'),
    fieldCutoff: $('fieldCutoff'), downscale: $('downscale'),
    reset: $('reset'), save: $('save'), langswitch: document.querySelector('.langswitch')
  };

  // 下拉選單的顯示順序（與插件版一致）
  var SAMPLING_ORDER = [8, 4, 2, 0, 1, 3, 5, 6, 7];
  var PALETTE_ORDER = [0, 1];

  var state = {
    lang: 'zh-TW',
    source: null,       // { data, width, height }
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
    syncLabels();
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
  function readOptions() {
    return {
      pixelSize: +el.pixelSize.value,
      sampling: +el.sampling.value,
      palette: +el.palette.value,
      colorLevels: +el.colorLevels.value,
      paletteSize: +el.paletteSize.value,
      hardAlpha: el.hardAlpha.checked,
      alphaCutoff: +el.alphaCutoff.value,
      downscale: el.downscale.checked
    };
  }

  function applyDefaults() {
    var d = PA.DEFAULTS;
    el.pixelSize.value = d.pixelSize;
    el.sampling.value = String(d.sampling);
    el.palette.value = String(d.palette);
    el.colorLevels.value = d.colorLevels;
    el.paletteSize.value = d.paletteSize;
    el.hardAlpha.checked = d.hardAlpha;
    el.alphaCutoff.value = d.alphaCutoff;
    el.downscale.checked = d.downscale;
    syncLabels();
  }

  // 只有目前模式用得到的欄位才顯示，避免使用者調到沒作用的滑桿
  function syncLabels() {
    var pack = window.I18N.strings[state.lang];
    var adaptive = +el.palette.value === PA.PALETTE.ADAPTIVE;

    el.pixelSizeOut.textContent = el.pixelSize.value + ' px';
    el.colorLevelsOut.textContent = +el.colorLevels.value >= 256
      ? pack.levelsFull
      : el.colorLevels.value;
    el.paletteSizeOut.textContent = el.paletteSize.value;
    el.alphaCutoffOut.textContent = el.alphaCutoff.value;

    el.fieldLevels.hidden = adaptive;
    el.fieldPaletteSize.hidden = !adaptive;
    el.fieldCutoff.hidden = !el.hardAlpha.checked;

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
      el.viewer.hidden = false;
      el.filename.textContent = file.name;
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
      // Worker 建立失敗（例如以 file:// 開啟）時退回主執行緒
      worker.onerror = function () { worker = false; };
    } catch (e) {
      worker = false;
    }
    return worker;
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
      paint({
        data: new Uint8ClampedArray(msg.buffer),
        width: msg.width, height: msg.height,
        cellsX: msg.cellsX, cellsY: msg.cellsY, colorCount: msg.colorCount
      });
      finish();
    }
  }

  function setProgress(value) {
    el.busyFill.style.width = Math.round(value * 100) + '%';
  }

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
    var ctx = canvas.getContext('2d');
    ctx.putImageData(new ImageData(result.data, result.width, result.height), 0, 0);

    // 兩張畫布共用同一個顯示框，縮小輸出時才能繼續左右對照
    el.frame.style.aspectRatio = state.source.width + ' / ' + state.source.height;
    canvas.style.width = '100%';
    canvas.style.height = '100%';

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
      ' · ' + r.colorCount + ' ' + pack.colors;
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

    // 滑桿即時更新標籤，運算本身用 debounce
    ['pixelSize', 'colorLevels', 'paletteSize', 'alphaCutoff'].forEach(function (key) {
      el[key].addEventListener('input', function () { syncLabels(); schedule(); });
    });
    ['sampling', 'palette'].forEach(function (key) {
      el[key].addEventListener('change', function () { syncLabels(); run(); });
    });
    ['hardAlpha', 'downscale'].forEach(function (key) {
      el[key].addEventListener('change', function () { syncLabels(); run(); });
    });

    el.reset.addEventListener('click', function () { applyDefaults(); run(); });
    el.save.addEventListener('click', save);

    el.wipeRange.addEventListener('input', function () {
      el.frame.style.setProperty('--wipe', this.value + '%');
    });
    el.frame.style.setProperty('--wipe', el.wipeRange.value + '%');

    el.rail.addEventListener('submit', function (e) { e.preventDefault(); });
  }

  // ------------------------------------------------------------ 啟動
  buildLangSwitch();
  var saved = null;
  try { saved = localStorage.getItem('pixelart.lang'); } catch (e) { /* 忽略 */ }
  setLang(window.I18N.strings[saved] ? saved : 'zh-TW');
  applyDefaults();
  bind();
})();
