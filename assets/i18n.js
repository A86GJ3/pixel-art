/*!
 * i18n.js — 中／英／日三語字串
 * 與 CLIP STUDIO PAINT 插件版的 Strings_*.rci 對應，用詞刻意保持一致
 */
(function (global) {
  'use strict';

  var STRINGS = {
    'zh-TW': {
      htmlLang: 'zh-Hant',
      tagline: '把插圖轉成點陣圖風格',
      dropTitle: '拖曳圖片到這裡',
      dropHint: '或點擊選擇檔案 · 也可以直接貼上',
      dropFormats: 'PNG · JPG · WEBP · GIF',
      sectionImage: '圖片',
      sectionGrid: '網格',
      sectionSampling: '取樣',
      sectionPalette: '調色盤',
      sectionOutput: '輸出',
      pixelSize: '像素大小',
      sampling: '取樣方式',
      palette: '調色盤',
      colorLevels: '色階數',
      paletteSize: '調色盤色數',
      hardAlpha: '硬邊透明',
      alphaCutoff: '透明臨界值',
      downscale: '縮小輸出',
      downscaleHint: '一格輸出成一個像素，直接存成小尺寸圖檔',
      reset: '重設',
      save: '下載 PNG',
      replace: '換一張',
      sectionView: '檢視',
      viewResult: '結果',
      viewOriginal: '原圖',
      fitView: '重設位置大小',
      zoomLabel: '縮放',
      panHint: '左鍵拖曳平移 · 滾輪縮放 · 雙擊重設',
      keepTransparent: '保留透明部分',
      keepTransparentHint: '關閉時畫布會縮到緊貼實際存在的像素，切掉四周多餘的透明區域',
      trimmed: '已裁切',
      processing: '處理中',
      cells: '格',
      colors: '色',
      emptyStage: '選一張圖開始',
      errorType: '這個檔案不是圖片。請選 PNG、JPG、WEBP 或 GIF。',
      errorDecode: '無法讀取這張圖片，換一個檔案試試。',
      errorProcess: '處理失敗：',
      levelsFull: '不量化',
      samplingNames: {
        8: 'K-Means', 4: '中位數', 2: '眾數', 0: '平均', 1: 'Kuwahara',
        3: '中心點', 5: '對比優先', 6: '最暗', 7: '最亮'
      },
      samplingHints: {
        8: '格內顏色分成兩群，取多數那群的平均。邊界最準，斜線與曲線的階梯最乾淨',
        4: '亮度中位數所在的色。有網點、噪點、筆刷紋理的圖不會變髒',
        2: '格內出現最多的粗量化色。最平坦，適合本來就是平塗的插圖',
        0: '格內 alpha 加權平均。最接近馬賽克，邊界會混色',
        1: '取亮度變異數最小的象限。格子壓在邊界上時會偏向其中一側而不是混色',
        3: '直接取格子正中央那一個像素。最銳利，但細節會漏',
        5: '取離格內平均亮度最遠的像素。細線、高光、瞳孔反光不會被平均掉',
        6: '取格內最暗的像素。線稿縮小後不斷線，漫畫線稿優先用這個',
        7: '取格內最亮的像素。適合深色底上的白線稿與發光特效'
      },
      paletteNames: { 0: '每通道色階', 1: '自適應' },
      paletteHints: {
        0: '每個通道各切成等距色階。可預期、穩定',
        1: 'median cut 從整張圖挑出指定色數。低色數時效果明顯較好'
      }
    },

    'en': {
      htmlLang: 'en',
      tagline: 'Turn illustrations into pixel art',
      dropTitle: 'Drop an image here',
      dropHint: 'or click to choose a file · pasting works too',
      dropFormats: 'PNG · JPG · WEBP · GIF',
      sectionImage: 'Image',
      sectionGrid: 'Grid',
      sectionSampling: 'Sampling',
      sectionPalette: 'Palette',
      sectionOutput: 'Output',
      pixelSize: 'Pixel size',
      sampling: 'Sampling',
      palette: 'Palette',
      colorLevels: 'Color levels',
      paletteSize: 'Palette size',
      hardAlpha: 'Hard alpha',
      alphaCutoff: 'Alpha cutoff',
      downscale: 'Downscale',
      downscaleHint: 'One cell becomes one pixel, saved at true small size',
      reset: 'Reset',
      save: 'Save PNG',
      replace: 'Replace',
      sectionView: 'View',
      viewResult: 'Result',
      viewOriginal: 'Original',
      fitView: 'Reset view',
      zoomLabel: 'Zoom',
      panHint: 'Drag to pan · scroll to zoom · double-click to reset',
      keepTransparent: 'Keep transparent area',
      keepTransparentHint: 'Off: the canvas shrinks to hug the actual pixels, cutting away the transparent margin',
      trimmed: 'trimmed',
      processing: 'Working',
      cells: 'cells',
      colors: 'colors',
      emptyStage: 'Pick an image to start',
      errorType: 'That file is not an image. Choose a PNG, JPG, WEBP or GIF.',
      errorDecode: 'This image could not be read. Try another file.',
      errorProcess: 'Processing failed: ',
      levelsFull: 'no quantization',
      samplingNames: {
        8: 'K-Means', 4: 'Median', 2: 'Mode', 0: 'Mean', 1: 'Kuwahara',
        3: 'Center', 5: 'Contrast', 6: 'Darkest', 7: 'Brightest'
      },
      samplingHints: {
        8: 'Splits each cell into two clusters and keeps the larger one. Cleanest edges on diagonals and curves',
        4: 'The color at the median luminance. Keeps halftones, noise and brush texture from turning muddy',
        2: 'The most frequent coarse color in the cell. Flattest result, best for flat-shaded art',
        0: 'Alpha-weighted average. Closest to a mosaic; edges blend together',
        1: 'Takes the quadrant with the lowest luminance variance, so cells on an edge pick a side instead of mixing',
        3: 'Samples the single pixel at the center. Sharpest, but drops detail',
        5: 'Takes the pixel furthest from the cell average. Thin lines and highlights survive',
        6: 'Takes the darkest pixel. Line art stays unbroken — the go-to for inked drawings',
        7: 'Takes the brightest pixel. Suits white line art on dark grounds and glow effects'
      },
      paletteNames: { 0: 'Per channel', 1: 'Adaptive' },
      paletteHints: {
        0: 'Each channel is cut into evenly spaced steps. Predictable and stable',
        1: 'Median cut picks the given number of colors from the whole image. Much better at low color counts'
      }
    },

    'ja': {
      htmlLang: 'ja',
      tagline: 'イラストをドット絵風に変換',
      dropTitle: '画像をここにドロップ',
      dropHint: 'クリックして選択 · 貼り付けも可',
      dropFormats: 'PNG · JPG · WEBP · GIF',
      sectionImage: '画像',
      sectionGrid: 'グリッド',
      sectionSampling: 'サンプリング',
      sectionPalette: 'パレット',
      sectionOutput: '出力',
      pixelSize: 'ピクセルサイズ',
      sampling: 'サンプリング',
      palette: 'パレット',
      colorLevels: '色階調数',
      paletteSize: 'パレット色数',
      hardAlpha: 'アルファの二値化',
      alphaCutoff: '二値化しきい値',
      downscale: '縮小出力',
      downscaleHint: '1 セルを 1 ピクセルとして、小さいサイズのまま保存します',
      reset: 'リセット',
      save: 'PNG を保存',
      replace: '差し替え',
      sectionView: '表示',
      viewResult: '結果',
      viewOriginal: '元画像',
      fitView: '表示をリセット',
      zoomLabel: 'ズーム',
      panHint: 'ドラッグで移動 · ホイールで拡大縮小 · ダブルクリックでリセット',
      keepTransparent: '透明部分を保持',
      keepTransparentHint: 'オフにするとキャンバスが実際のピクセルに密着し、周囲の透明部分を切り取ります',
      trimmed: 'トリミング済み',
      processing: '処理中',
      cells: 'セル',
      colors: '色',
      emptyStage: '画像を選んでください',
      errorType: 'これは画像ファイルではありません。PNG・JPG・WEBP・GIF を選んでください。',
      errorDecode: 'この画像を読み込めませんでした。別のファイルをお試しください。',
      errorProcess: '処理に失敗しました：',
      levelsFull: '量子化なし',
      samplingNames: {
        8: 'K平均法', 4: '中央値', 2: '最頻値', 0: '平均', 1: '桑原フィルタ',
        3: '中心', 5: 'コントラスト優先', 6: '最暗色', 7: '最明色'
      },
      samplingHints: {
        8: 'セル内の色を2群に分け、多数派の平均を採用します。境界が最も正確で、斜線や曲線が綺麗になります',
        4: '輝度の中央値の色を採用します。網点・ノイズ・ブラシの質感が濁りません',
        2: 'セル内で最も多い粗量子化色。最も平坦で、ベタ塗りのイラスト向きです',
        0: 'アルファ加重平均。モザイクに最も近く、境界は混色します',
        1: '輝度の分散が最小の象限を採用します。境界にかかったセルは混色せず片側に寄ります',
        3: 'セル中央の1ピクセルをそのまま使います。最も鋭いが細部は落ちます',
        5: 'セル平均から最も離れた画素を採用します。細線・ハイライト・瞳の反射が残ります',
        6: 'セル内で最も暗い画素を採用します。線画が途切れません。漫画の線画向きです',
        7: 'セル内で最も明るい画素を採用します。暗背景の白線画や発光表現に向きます'
      },
      paletteNames: { 0: 'チャンネル別階調', 1: '適応型' },
      paletteHints: {
        0: '各チャンネルを等間隔の階調に分割します。予測しやすく安定します',
        1: 'median cut で画像全体から指定色数を抽出します。少ない色数で効果が大きく出ます'
      }
    }
  };

  global.I18N = {
    strings: STRINGS,
    order: ['zh-TW', 'en', 'ja'],
    labels: { 'zh-TW': '中', 'en': 'EN', 'ja': '日' }
  };
})(typeof self !== 'undefined' ? self : this);
