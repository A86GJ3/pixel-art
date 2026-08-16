/*!
 * pixelart.js — PixelArt 演算法核心
 *
 * 由 CLIP STUDIO PAINT 濾鏡插件（PIPixelArtFilter.h）移植而來，行為刻意保持一致：
 *   1. 取樣  ： 依取樣方式決定「這一格的代表色」與「這一格的平均 alpha」
 *   2. 量化  ： 每通道色階，或自適應調色盤（median cut）
 *   3. Alpha ： 硬邊透明時以臨界值二值化，否則沿用格子的平均 alpha
 *
 * 全流程沒有任何亂數，同樣的輸入與參數必定得到同樣的輸出。
 * 這個檔案不碰 DOM，可以直接 importScripts 進 Web Worker。
 */
(function (global) {
  'use strict';

  // 取樣方式。數值與插件版一致，不可調換
  var SAMPLING = {
    MEAN: 0,       // 格內 alpha 加權平均，最接近馬賽克
    KUWAHARA: 1,   // 取亮度變異數最小的象限
    MODE: 2,       // 眾數：格內出現最多的粗量化色
    CENTER: 3,     // 格子正中央那一個像素
    MEDIAN: 4,     // 亮度中位數所在的色
    CONTRAST: 5,   // 離平均亮度最遠的像素
    DARKEST: 6,    // 格內最暗的像素
    BRIGHTEST: 7,  // 格內最亮的像素
    KMEANS: 8      // 分成兩群，取多數那群的平均
  };

  var PALETTE = {
    PER_CHANNEL: 0,
    ADAPTIVE: 1
  };

  var DEFAULTS = {
    pixelSize: 8,
    sampling: SAMPLING.KMEANS,
    palette: PALETTE.PER_CHANNEL,
    colorLevels: 256,
    paletteSize: 8,
    hardAlpha: true,
    alphaCutoff: 128,
    downscale: false,
    keepTransparent: true
  };

  var LIMITS = {
    pixelSize: [1, 64],
    colorLevels: [2, 256],
    paletteSize: [2, 256],
    alphaCutoff: [1, 255]
  };

  var KMEANS_ITERATION = 4;

  // ---------------------------------------------------------------- 基本運算

  function clamp(value, low, high) {
    return value < low ? low : (value > high ? high : value);
  }

  // ITU-R BT.601 的亮度（整數近似，與插件版同式）
  function luminance(r, g, b) {
    return (r * 77 + g * 151 + b * 28) >> 8;
  }

  // 單一通道量化成 levels 個等距階（含 0 與 255 兩端）
  function quantizeChannel(value, levels) {
    if (levels <= 1 || levels >= 256) return value;
    var step = levels - 1;
    var index = ((value * step + 127) / 255) | 0;
    return ((index * 255 + (step >> 1)) / step) | 0;
  }

  // ------------------------------------------------------------ 取樣用暫存區

  // 每格都要一份 histogram，但每格只碰到少數 bin，
  // 所以記錄「被碰過的 bin」，只清那些，避免每格清空整個陣列。
  function createScratch() {
    return {
      colorCount: new Uint32Array(4096),   // RGB 各 4 bit
      colorSumR: new Uint32Array(4096),
      colorSumG: new Uint32Array(4096),
      colorSumB: new Uint32Array(4096),
      colorTouched: [],
      lumCount: new Uint32Array(256),      // 亮度
      lumSumR: new Uint32Array(256),
      lumSumG: new Uint32Array(256),
      lumSumB: new Uint32Array(256),
      lumTouched: []
    };
  }

  function clearColorTouched(sc) {
    for (var i = 0; i < sc.colorTouched.length; i++) {
      var bin = sc.colorTouched[i];
      sc.colorCount[bin] = 0;
      sc.colorSumR[bin] = 0;
      sc.colorSumG[bin] = 0;
      sc.colorSumB[bin] = 0;
    }
    sc.colorTouched.length = 0;
  }

  function clearLumTouched(sc) {
    for (var i = 0; i < sc.lumTouched.length; i++) {
      var bin = sc.lumTouched[i];
      sc.lumCount[bin] = 0;
      sc.lumSumR[bin] = 0;
      sc.lumSumG[bin] = 0;
      sc.lumSumB[bin] = 0;
    }
    sc.lumTouched.length = 0;
  }

  // -------------------------------------------------------------- 各取樣方式
  // 每個函式都回傳 true/false；false 代表格內沒有不透明像素，呼叫端會退回平均。
  // out 是重複使用的 4 元素陣列 [r,g,b,a]，避免每格配置物件。

  function sampleMean(src, srcW, x0, y0, x1, y1, out) {
    var weight = 0, tr = 0, tg = 0, tb = 0;
    for (var y = y0; y < y1; y++) {
      var p = (y * srcW + x0) * 4;
      for (var x = x0; x < x1; x++, p += 4) {
        var a = src[p + 3];
        if (a > 0) {
          weight += a;
          tr += src[p] * a;
          tg += src[p + 1] * a;
          tb += src[p + 2] * a;
        }
      }
    }
    if (weight <= 0) return false;
    out[0] = (tr / weight) | 0;
    out[1] = (tg / weight) | 0;
    out[2] = (tb / weight) | 0;
    return true;
  }

  function sampleCenter(src, srcW, x0, y0, x1, y1, out) {
    var cx = x0 + ((x1 - x0) >> 1);
    var cy = y0 + ((y1 - y0) >> 1);
    var p = (cy * srcW + cx) * 4;
    // 透明像素的 RGB 沒有意義，退回平均以免出現白點
    if (src[p + 3] === 0) return false;
    out[0] = src[p];
    out[1] = src[p + 1];
    out[2] = src[p + 2];
    return true;
  }

  // Kuwahara：格子切四象限，取亮度變異數最小者的平均色。
  // 格子壓在物件邊界上時會自動偏向其中一側而不是混色，這就是硬邊的來源。
  function sampleKuwahara(src, srcW, x0, y0, x1, y1, out) {
    var w = x1 - x0, h = y1 - y0;
    if (w < 2 || h < 2) return false;
    var mx = x0 + (w >> 1), my = y0 + (h >> 1);
    var qx0 = [x0, mx, x0, mx], qx1 = [mx, x1, mx, x1];
    var qy0 = [y0, y0, my, my], qy1 = [my, my, y1, y1];

    var found = false, bestVar = 0, br = 0, bg = 0, bb = 0;
    for (var q = 0; q < 4; q++) {
      var weight = 0, tr = 0, tg = 0, tb = 0, tl = 0, tl2 = 0;
      for (var y = qy0[q]; y < qy1[q]; y++) {
        var p = (y * srcW + qx0[q]) * 4;
        for (var x = qx0[q]; x < qx1[q]; x++, p += 4) {
          var a = src[p + 3];
          if (a > 0) {
            var r = src[p], g = src[p + 1], b = src[p + 2];
            var l = luminance(r, g, b);
            weight += a;
            tr += r * a; tg += g * a; tb += b * a;
            tl += l * a; tl2 += l * l * a;
          }
        }
      }
      if (weight <= 0) continue;
      var meanL = tl / weight;
      var variance = tl2 / weight - meanL * meanL;
      if (variance < 0) variance = 0;
      if (!found || variance < bestVar) {
        found = true;
        bestVar = variance;
        br = (tr / weight) | 0;
        bg = (tg / weight) | 0;
        bb = (tb / weight) | 0;
      }
    }
    if (!found) return false;
    out[0] = br; out[1] = bg; out[2] = bb;
    return true;
  }

  // 眾數：格內出現次數最多的粗量化色，取該 bin 的實際平均值當代表色
  function sampleMode(src, srcW, x0, y0, x1, y1, sc, out) {
    for (var y = y0; y < y1; y++) {
      var p = (y * srcW + x0) * 4;
      for (var x = x0; x < x1; x++, p += 4) {
        var a = src[p + 3];
        if (a > 0) {
          var r = src[p], g = src[p + 1], b = src[p + 2];
          var bin = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
          if (sc.colorCount[bin] === 0) sc.colorTouched.push(bin);
          sc.colorCount[bin]++;
          sc.colorSumR[bin] += r;
          sc.colorSumG[bin] += g;
          sc.colorSumB[bin] += b;
        }
      }
    }
    var found = false, bestCount = 0, bestBin = 0;
    for (var i = 0; i < sc.colorTouched.length; i++) {
      var t = sc.colorTouched[i];
      if (!found || sc.colorCount[t] > bestCount) {
        found = true; bestCount = sc.colorCount[t]; bestBin = t;
      }
    }
    if (found) {
      out[0] = (sc.colorSumR[bestBin] / bestCount) | 0;
      out[1] = (sc.colorSumG[bestBin] / bestCount) | 0;
      out[2] = (sc.colorSumB[bestBin] / bestCount) | 0;
    }
    clearColorTouched(sc);
    return found;
  }

  // 中位數：平均會被少數極端像素（雜點、網點、筆刷紋理）拉走，中位數不會
  function sampleMedian(src, srcW, x0, y0, x1, y1, sc, out) {
    var total = 0;
    for (var y = y0; y < y1; y++) {
      var p = (y * srcW + x0) * 4;
      for (var x = x0; x < x1; x++, p += 4) {
        var a = src[p + 3];
        if (a > 0) {
          var r = src[p], g = src[p + 1], b = src[p + 2];
          var bin = luminance(r, g, b);
          if (sc.lumCount[bin] === 0) sc.lumTouched.push(bin);
          sc.lumCount[bin]++;
          sc.lumSumR[bin] += r;
          sc.lumSumG[bin] += g;
          sc.lumSumB[bin] += b;
          total++;
        }
      }
    }
    var found = false;
    if (total > 0) {
      var half = total >> 1, running = 0;
      for (var bin2 = 0; bin2 < 256; bin2++) {
        var c = sc.lumCount[bin2];
        if (c === 0) continue;
        running += c;
        if (running > half) {
          out[0] = (sc.lumSumR[bin2] / c) | 0;
          out[1] = (sc.lumSumG[bin2] / c) | 0;
          out[2] = (sc.lumSumB[bin2] / c) | 0;
          found = true;
          break;
        }
      }
    }
    clearLumTouched(sc);
    return found;
  }

  // 最暗／最亮／離平均最遠。平均與眾數都會把細線吃掉，這一組刻意讓少數派的像素贏。
  function sampleExtreme(src, srcW, x0, y0, x1, y1, kind, out) {
    var meanL = 0;
    if (kind === SAMPLING.CONTRAST) {
      var tmp = [0, 0, 0, 0];
      if (!sampleMean(src, srcW, x0, y0, x1, y1, tmp)) return false;
      meanL = luminance(tmp[0], tmp[1], tmp[2]);
    }
    var found = false, bestScore = 0, br = 0, bg = 0, bb = 0;
    for (var y = y0; y < y1; y++) {
      var p = (y * srcW + x0) * 4;
      for (var x = x0; x < x1; x++, p += 4) {
        var a = src[p + 3];
        if (a > 0) {
          var r = src[p], g = src[p + 1], b = src[p + 2];
          var l = luminance(r, g, b);
          var score = l;
          if (kind === SAMPLING.DARKEST) score = 255 - l;
          else if (kind === SAMPLING.CONTRAST) score = l > meanL ? l - meanL : meanL - l;
          if (!found || score > bestScore) {
            found = true; bestScore = score;
            br = r; bg = g; bb = b;
          }
        }
      }
    }
    if (!found) return false;
    out[0] = br; out[1] = bg; out[2] = bb;
    return true;
  }

  // 2-means。初始中心固定用格內最暗與最亮的像素，所以是決定性的，不需要亂數種子。
  function sampleKMeans(src, srcW, x0, y0, x1, y1, out) {
    var cr = [0, 0], cg = [0, 0], cb = [0, 0];
    var found = false, minL = 0, maxL = 0;
    var y, x, p, a, r, g, b, l;

    for (y = y0; y < y1; y++) {
      p = (y * srcW + x0) * 4;
      for (x = x0; x < x1; x++, p += 4) {
        a = src[p + 3];
        if (a <= 0) continue;
        r = src[p]; g = src[p + 1]; b = src[p + 2];
        l = luminance(r, g, b);
        if (!found) {
          found = true; minL = l; maxL = l;
          cr[0] = r; cg[0] = g; cb[0] = b;
          cr[1] = r; cg[1] = g; cb[1] = b;
        } else {
          if (l < minL) { minL = l; cr[0] = r; cg[0] = g; cb[0] = b; }
          if (l > maxL) { maxL = l; cr[1] = r; cg[1] = g; cb[1] = b; }
        }
      }
    }
    if (!found) return false;

    // 格內只有一種亮度時不需要分群
    if (minL === maxL) {
      out[0] = cr[0]; out[1] = cg[0]; out[2] = cb[0];
      return true;
    }

    var w0 = 0, w1 = 0, r0 = 0, g0 = 0, b0 = 0, r1 = 0, g1 = 0, b1 = 0;
    for (var it = 0; it < KMEANS_ITERATION; it++) {
      w0 = w1 = r0 = g0 = b0 = r1 = g1 = b1 = 0;
      for (y = y0; y < y1; y++) {
        p = (y * srcW + x0) * 4;
        for (x = x0; x < x1; x++, p += 4) {
          a = src[p + 3];
          if (a <= 0) continue;
          r = src[p]; g = src[p + 1]; b = src[p + 2];
          var dr0 = r - cr[0], dg0 = g - cg[0], db0 = b - cb[0];
          var dr1 = r - cr[1], dg1 = g - cg[1], db1 = b - cb[1];
          if (dr1 * dr1 + dg1 * dg1 + db1 * db1 < dr0 * dr0 + dg0 * dg0 + db0 * db0) {
            w1 += a; r1 += r * a; g1 += g * a; b1 += b * a;
          } else {
            w0 += a; r0 += r * a; g0 += g * a; b0 += b * a;
          }
        }
      }
      // 某一群變空時停止迭代，沿用上一輪的中心
      if (w0 <= 0 || w1 <= 0) break;
      cr[0] = (r0 / w0) | 0; cg[0] = (g0 / w0) | 0; cb[0] = (b0 / w0) | 0;
      cr[1] = (r1 / w1) | 0; cg[1] = (g1 / w1) | 0; cb[1] = (b1 / w1) | 0;
    }

    var major = w1 > w0 ? 1 : 0;
    if ((major === 0 ? w0 : w1) <= 0) return false;
    out[0] = cr[major]; out[1] = cg[major]; out[2] = cb[major];
    return true;
  }

  // 取樣單一格子。alpha 一律用整格的平均值，所有取樣方式共用，
  // 這樣切換取樣方式時剪影不會跟著跳動。
  function sampleCell(src, srcW, x0, y0, x1, y1, mode, sc, out) {
    out[0] = 0; out[1] = 0; out[2] = 0; out[3] = 0;
    var w = x1 - x0, h = y1 - y0;
    if (w <= 0 || h <= 0) return;

    var totalA = 0;
    for (var y = y0; y < y1; y++) {
      var p = (y * srcW + x0) * 4 + 3;
      for (var x = 0; x < w; x++, p += 4) totalA += src[p];
    }
    out[3] = Math.round(totalA / (w * h));

    var ok = false;
    switch (mode) {
      case SAMPLING.CENTER:    ok = sampleCenter(src, srcW, x0, y0, x1, y1, out); break;
      case SAMPLING.MODE:      ok = sampleMode(src, srcW, x0, y0, x1, y1, sc, out); break;
      case SAMPLING.KUWAHARA:  ok = sampleKuwahara(src, srcW, x0, y0, x1, y1, out); break;
      case SAMPLING.MEDIAN:    ok = sampleMedian(src, srcW, x0, y0, x1, y1, sc, out); break;
      case SAMPLING.CONTRAST:
      case SAMPLING.DARKEST:
      case SAMPLING.BRIGHTEST: ok = sampleExtreme(src, srcW, x0, y0, x1, y1, mode, out); break;
      case SAMPLING.KMEANS:    ok = sampleKMeans(src, srcW, x0, y0, x1, y1, out); break;
      default: break;
    }
    if (!ok) sampleMean(src, srcW, x0, y0, x1, y1, out);
  }

  // ------------------------------------------------------ 自適應調色盤

  // 5 bit/通道的固定 histogram（32768 bin，記憶體與圖片大小無關），
  // median cut 切成指定色數後建一張 bin → 調色盤索引的查表，讓查色是 O(1)。
  function AdaptivePalette() {
    this.HIST_SIZE = 32;
    this.HIST_COUNT = 32768;
    this.count = new Uint32Array(this.HIST_COUNT);
    this.sumR = new Float64Array(this.HIST_COUNT);
    this.sumG = new Float64Array(this.HIST_COUNT);
    this.sumB = new Float64Array(this.HIST_COUNT);
    this.lut = new Uint8Array(this.HIST_COUNT);
    this.paletteR = new Uint8Array(256);
    this.paletteG = new Uint8Array(256);
    this.paletteB = new Uint8Array(256);
    this.colorCount = 0;
    this.ready = false;
  }

  AdaptivePalette.prototype.binIndex = function (r, g, b) {
    return (((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3));
  };

  AdaptivePalette.prototype.accumulate = function (r, g, b) {
    var bin = this.binIndex(r, g, b);
    this.count[bin]++;
    this.sumR[bin] += r;
    this.sumG[bin] += g;
    this.sumB[bin] += b;
  };

  AdaptivePalette.prototype.shrink = function (box) {
    var minR = 32, maxR = -1, minG = 32, maxG = -1, minB = 32, maxB = -1, total = 0;
    for (var r = box.r0; r <= box.r1; r++) {
      for (var g = box.g0; g <= box.g1; g++) {
        var base = (r << 10) | (g << 5);
        for (var b = box.b0; b <= box.b1; b++) {
          var c = this.count[base | b];
          if (c === 0) continue;
          total += c;
          if (r < minR) minR = r; if (r > maxR) maxR = r;
          if (g < minG) minG = g; if (g > maxG) maxG = g;
          if (b < minB) minB = b; if (b > maxB) maxB = b;
        }
      }
    }
    if (total === 0) return false;
    box.r0 = minR; box.r1 = maxR;
    box.g0 = minG; box.g1 = maxG;
    box.b0 = minB; box.b1 = maxB;
    box.count = total;
    return true;
  };

  AdaptivePalette.prototype.sliceCount = function (box, axis, value) {
    var total = 0, r, g, b;
    if (axis === 0) {
      for (g = box.g0; g <= box.g1; g++) {
        var base = (value << 10) | (g << 5);
        for (b = box.b0; b <= box.b1; b++) total += this.count[base | b];
      }
    } else if (axis === 1) {
      for (r = box.r0; r <= box.r1; r++) {
        var base2 = (r << 10) | (value << 5);
        for (b = box.b0; b <= box.b1; b++) total += this.count[base2 | b];
      }
    } else {
      for (r = box.r0; r <= box.r1; r++) {
        for (g = box.g0; g <= box.g1; g++) total += this.count[(r << 10) | (g << 5) | value];
      }
    }
    return total;
  };

  AdaptivePalette.prototype.splitAxis = function (box, axis) {
    var low, high;
    if (axis === 0) { low = box.r0; high = box.r1; }
    else if (axis === 1) { low = box.g0; high = box.g1; }
    else { low = box.b0; high = box.b1; }
    if (high <= low) return null;

    var half = box.count / 2, running = 0, splitAt = low;
    for (var v = low; v < high; v++) {
      running += this.sliceCount(box, axis, v);
      splitAt = v;
      if (running >= half) break;
    }

    var lower = { r0: box.r0, r1: box.r1, g0: box.g0, g1: box.g1, b0: box.b0, b1: box.b1, count: 0, splittable: true };
    var upper = { r0: box.r0, r1: box.r1, g0: box.g0, g1: box.g1, b0: box.b0, b1: box.b1, count: 0, splittable: true };
    if (axis === 0) { lower.r1 = splitAt; upper.r0 = splitAt + 1; }
    else if (axis === 1) { lower.g1 = splitAt; upper.g0 = splitAt + 1; }
    else { lower.b1 = splitAt; upper.b0 = splitAt + 1; }

    // 兩邊都必須還有資料，否則這次切割沒有意義
    if (!this.shrink(lower) || !this.shrink(upper)) return null;
    return [lower, upper];
  };

  // 從中位數切開，優先切最長的軸，切不開就換次長的軸再試
  AdaptivePalette.prototype.split = function (box) {
    var range = [box.r1 - box.r0, box.g1 - box.g0, box.b1 - box.b0];
    var order = [0, 1, 2].sort(function (a, b) { return range[b] - range[a]; });
    for (var i = 0; i < 3; i++) {
      if (range[order[i]] <= 0) continue;
      var pair = this.splitAxis(box, order[i]);
      if (pair) return pair;
    }
    return null;
  };

  AdaptivePalette.prototype.averageColor = function (box) {
    var total = 0, tr = 0, tg = 0, tb = 0;
    for (var r = box.r0; r <= box.r1; r++) {
      for (var g = box.g0; g <= box.g1; g++) {
        var base = (r << 10) | (g << 5);
        for (var b = box.b0; b <= box.b1; b++) {
          var bin = base | b;
          var c = this.count[bin];
          if (c === 0) continue;
          total += c;
          tr += this.sumR[bin]; tg += this.sumG[bin]; tb += this.sumB[bin];
        }
      }
    }
    if (total === 0) return null;
    return [(tr / total) | 0, (tg / total) | 0, (tb / total) | 0];
  };

  AdaptivePalette.prototype.build = function (requestCount) {
    this.ready = false;
    this.colorCount = 0;
    var target = clamp(requestCount | 0, 2, 256);

    var first = { r0: 0, r1: 31, g0: 0, g1: 31, b0: 0, b1: 31, count: 0, splittable: true };
    if (!this.shrink(first)) return false;

    var boxes = [first];
    while (boxes.length < target) {
      var idx = -1, best = 0;
      for (var i = 0; i < boxes.length; i++) {
        var bx = boxes[i];
        if (!bx.splittable || bx.count <= 1) continue;
        if (bx.r1 === bx.r0 && bx.g1 === bx.g0 && bx.b1 === bx.b0) continue;
        if (idx < 0 || bx.count > best) { idx = i; best = bx.count; }
      }
      if (idx < 0) break;
      var pair = this.split(boxes[idx]);
      if (!pair) {
        // 三個軸都切不開（資料全擠在同一個 bin），換下一個箱子而不是中止
        boxes[idx].splittable = false;
        continue;
      }
      boxes[idx] = pair[0];
      boxes.push(pair[1]);
    }

    for (var j = 0; j < boxes.length && this.colorCount < 256; j++) {
      var c = this.averageColor(boxes[j]);
      if (!c) continue;
      this.paletteR[this.colorCount] = c[0];
      this.paletteG[this.colorCount] = c[1];
      this.paletteB[this.colorCount] = c[2];
      this.colorCount++;
    }
    if (this.colorCount <= 0) return false;

    this.buildLookup();
    this.ready = true;
    return true;
  };

  AdaptivePalette.prototype.buildLookup = function () {
    var n = this.colorCount;
    for (var r = 0; r < 32; r++) {
      var vr = ((r * 255 + 15) / 31) | 0;
      for (var g = 0; g < 32; g++) {
        var vg = ((g * 255 + 15) / 31) | 0;
        var base = (r << 10) | (g << 5);
        for (var b = 0; b < 32; b++) {
          var vb = ((b * 255 + 15) / 31) | 0;
          var bestIndex = 0, bestDistance = -1;
          for (var i = 0; i < n; i++) {
            var dr = vr - this.paletteR[i];
            var dg = vg - this.paletteG[i];
            var db = vb - this.paletteB[i];
            var d = dr * dr + dg * dg + db * db;
            if (bestDistance < 0 || d < bestDistance) { bestDistance = d; bestIndex = i; }
          }
          this.lut[base | b] = bestIndex;
        }
      }
    }
  };

  AdaptivePalette.prototype.lookup = function (r, g, b, out) {
    var i = this.lut[this.binIndex(r, g, b)];
    out[0] = this.paletteR[i];
    out[1] = this.paletteG[i];
    out[2] = this.paletteB[i];
  };

  // ------------------------------------------------------------------ 主流程

  function normalizeOptions(options) {
    var o = {};
    for (var key in DEFAULTS) {
      if (Object.prototype.hasOwnProperty.call(DEFAULTS, key)) {
        o[key] = (options && options[key] !== undefined) ? options[key] : DEFAULTS[key];
      }
    }
    o.pixelSize = clamp(o.pixelSize | 0, LIMITS.pixelSize[0], LIMITS.pixelSize[1]);
    o.colorLevels = clamp(o.colorLevels | 0, LIMITS.colorLevels[0], LIMITS.colorLevels[1]);
    o.paletteSize = clamp(o.paletteSize | 0, LIMITS.paletteSize[0], LIMITS.paletteSize[1]);
    o.alphaCutoff = clamp(o.alphaCutoff | 0, LIMITS.alphaCutoff[0], LIMITS.alphaCutoff[1]);
    o.sampling = o.sampling | 0;
    o.palette = o.palette | 0;
    o.hardAlpha = !!o.hardAlpha;
    o.downscale = !!o.downscale;
    o.keepTransparent = !!o.keepTransparent;
    return o;
  }

  function cellCount(size, pixelSize) {
    return Math.max(1, Math.ceil(size / pixelSize));
  }

  // 取出所有不透明像素的外接矩形。整張全透明時回傳 null。
  function opaqueBounds(data, width, height) {
    var minX = width, minY = height, maxX = -1, maxY = -1;
    for (var y = 0; y < height; y++) {
      var p = y * width * 4 + 3;
      for (var x = 0; x < width; x++, p += 4) {
        if (data[p] === 0) continue;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    if (maxX < 0) return null;
    return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  }

  function cropTo(data, width, box) {
    var out = new Uint8ClampedArray(box.w * box.h * 4);
    for (var y = 0; y < box.h; y++) {
      var from = ((box.y + y) * width + box.x) * 4;
      out.set(data.subarray(from, from + box.w * 4), y * box.w * 4);
    }
    return out;
  }

  /**
   * @param {{data:Uint8ClampedArray, width:number, height:number}} image 來源影像
   * @param {object} options 參數
   * @param {function(number)=} onProgress 0〜1 的進度回呼
   * @returns {{data:Uint8ClampedArray, width:number, height:number,
   *            cellsX:number, cellsY:number, colorCount:number}}
   */
  function process(image, options, onProgress) {
    var o = normalizeOptions(options);
    var src = image.data, w = image.width, h = image.height, n = o.pixelSize;

    var cellsX = cellCount(w, n);
    var cellsY = cellCount(h, n);
    var totalCells = cellsX * cellsY;

    // 第一階段：算出每一格的代表色（量化前）
    var cells = new Uint8ClampedArray(totalCells * 4);
    var scratch = createScratch();
    var out = [0, 0, 0, 0];
    var reportEvery = Math.max(1, cellsY >> 5);

    for (var cy = 0; cy < cellsY; cy++) {
      var y0 = cy * n;
      var y1 = Math.min(y0 + n, h);
      for (var cx = 0; cx < cellsX; cx++) {
        var x0 = cx * n;
        var x1 = Math.min(x0 + n, w);
        sampleCell(src, w, x0, y0, x1, y1, o.sampling, scratch, out);
        var q = (cy * cellsX + cx) * 4;
        cells[q] = out[0]; cells[q + 1] = out[1];
        cells[q + 2] = out[2]; cells[q + 3] = out[3];
      }
      if (onProgress && cy % reportEvery === 0) onProgress(0.6 * (cy + 1) / cellsY);
    }

    // 第二階段：量化
    var palette = null;
    if (o.palette === PALETTE.ADAPTIVE) {
      palette = new AdaptivePalette();
      for (var i = 0; i < totalCells; i++) {
        var a = cells[i * 4 + 3];
        // 看得見的格子才參與配色，判定條件與輸出的 alpha 規則一致
        var visible = o.hardAlpha ? (a >= o.alphaCutoff) : (a > 0);
        if (visible) palette.accumulate(cells[i * 4], cells[i * 4 + 1], cells[i * 4 + 2]);
      }
      // histogram 全空時 build 會失敗，自動退回每通道色階
      if (!palette.build(o.paletteSize)) palette = null;
    }
    if (onProgress) onProgress(0.75);

    var lookupOut = [0, 0, 0];
    var usedColors = {};
    var usedCount = 0;
    for (var c = 0; c < totalCells; c++) {
      var p = c * 4;
      var r = cells[p], g = cells[p + 1], b = cells[p + 2];
      if (palette) {
        palette.lookup(r, g, b, lookupOut);
        r = lookupOut[0]; g = lookupOut[1]; b = lookupOut[2];
      } else {
        r = quantizeChannel(r, o.colorLevels);
        g = quantizeChannel(g, o.colorLevels);
        b = quantizeChannel(b, o.colorLevels);
      }
      var alpha = cells[p + 3];
      if (o.hardAlpha) alpha = alpha >= o.alphaCutoff ? 255 : 0;
      cells[p] = r; cells[p + 1] = g; cells[p + 2] = b; cells[p + 3] = alpha;

      if (alpha > 0) {
        var key = (r << 16) | (g << 8) | b;
        if (usedColors[key] === undefined) { usedColors[key] = 1; usedCount++; }
      }
    }
    if (onProgress) onProgress(0.85);

    // 第三階段：輸出
    var outW, outH, dst;
    if (o.downscale) {
      // 一格 = 一個像素。網頁版直接輸出真實尺寸的小圖，不需要像插件版那樣留白
      outW = cellsX; outH = cellsY;
      dst = new Uint8ClampedArray(cells.buffer.slice(0));
    } else {
      outW = w; outH = h;
      dst = new Uint8ClampedArray(outW * outH * 4);
      for (var yy = 0; yy < outH; yy++) {
        var rowCell = ((yy / n) | 0) * cellsX;
        var d = yy * outW * 4;
        for (var xx = 0; xx < outW; xx++, d += 4) {
          var s = (rowCell + ((xx / n) | 0)) * 4;
          dst[d] = cells[s];
          dst[d + 1] = cells[s + 1];
          dst[d + 2] = cells[s + 2];
          dst[d + 3] = cells[s + 3];
        }
        if (onProgress && (yy & 255) === 0) onProgress(0.85 + 0.15 * yy / outH);
      }
    }
    // 不保留透明部分時，把畫布縮到緊貼實際存在的像素
    var trimmed = false;
    if (!o.keepTransparent) {
      var box = opaqueBounds(dst, outW, outH);
      // 整張全透明時裁切沒有意義，維持原尺寸
      if (box && (box.w !== outW || box.h !== outH)) {
        dst = cropTo(dst, outW, box);
        outW = box.w;
        outH = box.h;
        trimmed = true;
      }
    }
    if (onProgress) onProgress(1);

    return {
      data: dst,
      width: outW,
      height: outH,
      trimmed: trimmed,
      cellsX: cellsX,
      cellsY: cellsY,
      colorCount: usedCount
    };
  }

  global.PixelArt = {
    SAMPLING: SAMPLING,
    PALETTE: PALETTE,
    DEFAULTS: DEFAULTS,
    LIMITS: LIMITS,
    process: process,
    cellCount: cellCount,
    opaqueBounds: opaqueBounds,
    quantizeChannel: quantizeChannel,
    luminance: luminance,
    // 供離線比對測試使用，介面本身不會用到
    _internals: {
      createScratch: createScratch,
      sampleCell: sampleCell,
      AdaptivePalette: AdaptivePalette
    }
  };
})(typeof self !== 'undefined' ? self : this);
