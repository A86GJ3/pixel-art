/*!
 * worker.js — 把 PixelArt 的運算移出主執行緒，避免大圖處理時介面卡住
 * 用 importScripts 載入，所以是 classic worker，靜態主機（GitHub Pages）直接可用
 */
importScripts('pixelart.js');

self.onmessage = function (event) {
  var msg = event.data;
  if (!msg || msg.type !== 'process') return;

  var token = msg.token;
  try {
    var image = {
      data: new Uint8ClampedArray(msg.buffer),
      width: msg.width,
      height: msg.height
    };

    var last = -1;
    var result = self.PixelArt.process(image, msg.options, function (value) {
      // 進度回報節流到每 5%，避免訊息量壓過運算本身
      var step = Math.floor(value * 20);
      if (step !== last) {
        last = step;
        self.postMessage({ type: 'progress', token: token, value: value });
      }
    });

    self.postMessage({
      type: 'done',
      token: token,
      buffer: result.data.buffer,
      width: result.width,
      height: result.height,
      cellsX: result.cellsX,
      cellsY: result.cellsY,
      colorCount: result.colorCount,
      trimmed: result.trimmed
    }, [result.data.buffer]);
  } catch (error) {
    self.postMessage({ type: 'error', token: token, message: String(error && error.message || error) });
  }
};
