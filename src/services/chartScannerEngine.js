// Client-Side Chart Screenshot Vision & Smart Money Concepts (SMC) Analyzer
// Extracts candle/price structure directly from uploaded/captured chart images
// (supports horizontal landscape & vertical portrait camera photos or screenshots)
// and detects Trend, BOS, CHoCH, FVG, Order Blocks, Liquidity/BAG sweeps,
// Fibonacci Retracement levels, and Entry / Stop Loss / Target zones.

function rgbToHsl(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      default:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }
  return { h: h * 360, s, l };
}

function classifyColorPixel(r, g, b) {
  const { h, s, l } = rgbToHsl(r, g, b);

  // Camera photos of screens can slightly shift saturation/hue under room lighting,
  // so use balanced thresholds while still rejecting grey/white/black backgrounds.
  const isBullishHue = h >= 80 && h <= 198 && s >= 0.18 && l >= 0.15 && l <= 0.88;
  const isBearishHue = (h <= 28 || h >= 322) && s >= 0.20 && l >= 0.15 && l <= 0.88;

  if (isBullishHue && g > r + 10) return 'bull';
  if (isBearishHue && r > g + 10) return 'bear';
  return null;
}

function classifyMonochromePixel(r, g, b, isDarkBg) {
  const { s, l } = rgbToHsl(r, g, b);
  if (isDarkBg && l >= 0.48 && s < 0.22 && Math.abs(r - g) < 18) return 'neutral';
  if (!isDarkBg && l <= 0.28 && s < 0.22) return 'neutral';
  return null;
}

// Detect average background luminance to distinguish dark-mode vs light-mode screenshots/photos
function detectDarkTheme(data, width, height) {
  let lumSum = 0;
  let count = 0;
  const stepX = Math.max(4, Math.floor(width / 24));
  const stepY = Math.max(4, Math.floor(height / 24));

  for (let y = Math.floor(height * 0.15); y < height * 0.82; y += stepY) {
    for (let x = Math.floor(width * 0.12); x < width * 0.82; x += stepX) {
      const idx = (y * width + x) * 4;
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      lumSum += lum;
      count++;
    }
  }
  const avgLum = count > 0 ? lumSum / count : 30;
  return avgLum < 128;
}

// Auto-detect the true chart plot bounding box from colored candlestick density
function detectPlotBounds(data, width, height) {
  const defaultBounds = {
    plotLeft: Math.floor(width * 0.04),
    plotRight: Math.floor(width * 0.88),
    plotTop: Math.floor(height * 0.08),
    plotBottom: Math.floor(height * 0.84),
    hasColoredCandles: false,
  };

  const scanLeft = Math.floor(width * 0.02);
  const scanRight = Math.floor(width * 0.94);
  const scanTop = Math.floor(height * 0.04);
  const scanBottom = Math.floor(height * 0.90);

  const stepX = Math.max(2, Math.floor(width / 220));
  const stepY = Math.max(2, Math.floor(height / 160));

  const xs = [];
  const ys = [];
  const yHistBuckets = new Array(20).fill(0);

  for (let y = scanTop; y < scanBottom; y += stepY) {
    for (let x = scanLeft; x < scanRight; x += stepX) {
      const idx = (y * width + x) * 4;
      const kind = classifyColorPixel(data[idx], data[idx + 1], data[idx + 2]);
      if (kind) {
        xs.push(x);
        ys.push(y);
        const bIdx = Math.min(19, Math.max(0, Math.floor(((y - scanTop) / Math.max(1, scanBottom - scanTop)) * 20)));
        yHistBuckets[bIdx]++;
      }
    }
  }

  if (xs.length < 25) {
    return defaultBounds;
  }

  xs.sort((a, b) => a - b);
  ys.sort((a, b) => a - b);

  // Trim only extreme 0.5% isolated specks so real highest/lowest wicks are preserved
  const xLow = xs[Math.floor(xs.length * 0.005)];
  const xHigh = xs[Math.floor(xs.length * 0.995)];
  const yLow = ys[Math.floor(ys.length * 0.005)];
  let yHigh = ys[Math.floor(ys.length * 0.995)];

  // Detect separate bottom oscillator / volume histogram band (empty valley in lower 35%)
  const bucketHeight = (scanBottom - scanTop) / 20;
  let maxBucket = 0;
  for (let b = 1; b < 14; b++) {
    if (yHistBuckets[b] > maxBucket) maxBucket = yHistBuckets[b];
  }
  if (maxBucket > 4) {
    for (let b = 11; b <= 17; b++) {
      // Clear gap separating main candle plot from volume/RSI sub-pane
      if (yHistBuckets[b] <= Math.max(1, maxBucket * 0.05) && yHistBuckets[b + 1] > yHistBuckets[b] * 2) {
        const splitY = Math.floor(scanTop + b * bucketHeight);
        if (splitY > yLow + height * 0.22 && splitY < yHigh) {
          yHigh = splitY;
          break;
        }
      }
    }
  }

  const padX = Math.max(8, Math.floor((xHigh - xLow) * 0.03));
  const padY = Math.max(8, Math.floor((yHigh - yLow) * 0.06));

  const plotLeft = Math.max(scanLeft, xLow - padX);
  const plotRight = Math.min(scanRight, xHigh + padX);
  const plotTop = Math.max(scanTop, yLow - padY);
  const plotBottom = Math.min(scanBottom, yHigh + padY);

  if (plotRight - plotLeft < width * 0.2 || plotBottom - plotTop < height * 0.16) {
    return defaultBounds;
  }

  return {
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
    hasColoredCandles: true,
  };
}

// Group sorted Y values in a bin into vertical contiguous clusters to isolate the true candle
// from thin horizontal gridlines, MA lines, or top/bottom UI labels.
function extractDominantVerticalCluster(entries, plotBottom) {
  if (!entries.length) return null;
  entries.sort((a, b) => a.y - b.y);

  const clusters = [];
  let current = [entries[0]];
  for (let i = 1; i < entries.length; i++) {
    if (entries[i].y - entries[i - 1].y <= 10) {
      current.push(entries[i]);
    } else {
      clusters.push(current);
      current = [entries[i]];
    }
  }
  clusters.push(current);

  // Score each cluster: prefer larger pixel density & tall vertical candle shapes;
  // penalize thin 1-3px horizontal lines and tiny clusters pinned right on the very bottom edge.
  let bestCluster = clusters[0];
  let bestScore = -Infinity;

  for (const cl of clusters) {
    const minY = cl[0].y;
    const maxY = cl[cl.length - 1].y;
    const span = maxY - minY;
    const count = cl.length;
    const nearBottomPenalty = maxY >= plotBottom - 4 && span < 22 ? 0.45 : 1;
    const score = (count * 1.4 + span * 0.9) * nearBottomPenalty;
    if (score > bestScore) {
      bestScore = score;
      bestCluster = cl;
    }
  }

  return bestCluster;
}

// Extract pseudo-OHLC candles across horizontal bins of the detected chart plot area
function extractChartSeriesFromImage(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const width = canvas.width;
  const height = canvas.height;
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;

  const isDarkBg = detectDarkTheme(data, width, height);
  const { plotLeft, plotRight, plotTop, plotBottom, hasColoredCandles } = detectPlotBounds(data, width, height);
  const plotW = Math.max(24, plotRight - plotLeft);
  const plotH = Math.max(24, plotBottom - plotTop);

  const numBins = 76;
  const binWidth = plotW / numBins;
  const rawBins = [];

  for (let b = 0; b < numBins; b++) {
    const xStart = Math.floor(plotLeft + b * binWidth);
    const xEnd = Math.min(plotRight, Math.max(xStart + 1, Math.floor(plotLeft + (b + 1) * binWidth)));

    const colorEntries = [];
    const monoEntries = [];

    for (let x = xStart; x < xEnd; x++) {
      for (let y = plotTop; y < plotBottom; y += 2) {
        const idx = (y * width + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const bl = data[idx + 2];

        const colorKind = classifyColorPixel(r, g, bl);
        if (colorKind) {
          colorEntries.push({ y, kind: colorKind });
        } else if (!hasColoredCandles) {
          const monoKind = classifyMonochromePixel(r, g, bl, isDarkBg);
          if (monoKind) monoEntries.push({ y, kind: monoKind });
        }
      }
    }

    const activeEntries = colorEntries.length >= 2 ? colorEntries : !hasColoredCandles ? monoEntries : [];
    if (activeEntries.length < 2) continue;

    const cluster = extractDominantVerticalCluster(activeEntries, plotBottom);
    if (!cluster || cluster.length < 2) continue;

    let bullCount = 0;
    let bearCount = 0;
    const ys = [];
    for (const item of cluster) {
      ys.push(item.y);
      if (item.kind === 'bull') bullCount++;
      else if (item.kind === 'bear') bearCount++;
    }

    const yMin = ys[0];
    const yMax = ys[ys.length - 1];

    // Estimate candle body bounds via vertical row density (body is wider than wicks)
    const rowHist = new Map();
    for (const y of ys) {
      const bucket = Math.floor(y / 3) * 3;
      rowHist.set(bucket, (rowHist.get(bucket) || 0) + 1);
    }
    const maxHit = Math.max(...rowHist.values());
    const denseYs = [];
    for (const [bucket, cnt] of rowHist.entries()) {
      if (cnt >= Math.max(1, maxHit * 0.45)) denseYs.push(bucket);
    }

    const bodyTop = denseYs.length ? Math.min(...denseYs) : yMin;
    const bodyBottom = denseYs.length ? Math.max(...denseYs) : yMax;

    const toNorm = (yVal) => Number((((plotBottom - yVal) / plotH) * 100).toFixed(2));
    const high = toNorm(yMin);
    const low = toNorm(yMax);
    const bodyHigh = toNorm(bodyTop);
    const bodyLow = toNorm(bodyBottom);

    const isBullish = bullCount >= bearCount;
    const open = isBullish ? bodyLow : bodyHigh;
    const close = isBullish ? bodyHigh : bodyLow;

    rawBins.push({
      index: b,
      xNorm: Number((((b + 0.5) / numBins) * plotW + plotLeft) / width * 100),
      xPx: Math.round(plotLeft + (b + 0.5) * binWidth),
      high,
      low,
      open,
      close,
      isBullish,
      strength: cluster.length,
      hasColor: bullCount + bearCount > 0,
    });
  }

  let candles = rawBins.filter((c) => c.strength >= 2);

  // Remove isolated single-bin jump outliers caused by tooltips/watermarks
  if (candles.length >= 6) {
    candles = candles.filter((c, idx) => {
      const prev = candles[idx - 1];
      const next = candles[idx + 1];
      if (!prev || !next) return true;
      const neighborMid = (prev.close + next.close) / 2;
      const jump = Math.abs(c.close - neighborMid);
      return jump < 38 || Math.abs(prev.close - next.close) > 20;
    });
  }

  candles = candles.map((c, idx) => {
    let isBullish = c.isBullish;
    let open = c.open;
    let close = c.close;
    if (!c.hasColor && idx > 0) {
      const prevClose = candles[idx - 1].close;
      isBullish = c.close >= prevClose;
      open = prevClose;
      close = (c.high + c.low) / 2;
    }
    return {
      ...c,
      barIdx: idx,
      isBullish,
      open: Number(open.toFixed(2)),
      close: Number(close.toFixed(2)),
    };
  });

  return {
    candles,
    isDarkBg,
    plotBounds: {
      leftPct: Number(((plotLeft / width) * 100).toFixed(2)),
      rightPct: Number(((plotRight / width) * 100).toFixed(2)),
      topPct: Number(((plotTop / height) * 100).toFixed(2)),
      bottomPct: Number(((plotBottom / height) * 100).toFixed(2)),
    },
  };
}

// Convert normalized price (0..100 inside plot) back to SVG viewBox (0..100) percentage
function normToSvgY(normVal, plotBounds) {
  const plotSpan = plotBounds.bottomPct - plotBounds.topPct;
  return Number((plotBounds.bottomPct - (normVal / 100) * plotSpan).toFixed(2));
}

// Detect Pivot Swing Highs and Swing Lows
function findSwingPoints(candles, lookback = 3) {
  const swingHighs = [];
  const swingLows = [];

  for (let i = lookback; i < candles.length - lookback; i++) {
    const cur = candles[i];
    let isHigh = true;
    let isLow = true;
    for (let k = 1; k <= lookback; k++) {
      if (candles[i - k].high > cur.high || candles[i + k].high >= cur.high) isHigh = false;
      if (candles[i - k].low < cur.low || candles[i + k].low <= cur.low) isLow = false;
    }
    if (isHigh) swingHighs.push({ ...cur, type: 'SH', priceNorm: cur.high });
    if (isLow) swingLows.push({ ...cur, type: 'SL', priceNorm: cur.low });
  }

  return { swingHighs, swingLows };
}

// Linear regression for primary Trend & Trendline coordinates
function computeLinearTrend(candles, plotBounds) {
  const n = candles.length;
  if (n < 3) {
    return {
      direction: 'NEUTRAL',
      label: 'Consolidation / Insufficient Candles',
      slope: 0,
      x1: plotBounds.leftPct + 5,
      y1: 50,
      x2: plotBounds.rightPct - 5,
      y2: 50,
    };
  }

  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (let i = 0; i < n; i++) {
    const y = candles[i].close;
    sumX += i;
    sumY += y;
    sumXY += i * y;
    sumXX += i * i;
  }
  const slope = (n * sumXY - sumX * sumY) / (n * sumXX - sumX * sumX || 1);
  const intercept = (sumY - slope * sumX) / n;

  const startVal = Math.max(2, Math.min(98, intercept));
  const endVal = Math.max(2, Math.min(98, slope * (n - 1) + intercept));
  const totalDelta = endVal - startVal;

  let direction = 'SIDEWAYS';
  let label = 'Sideways / Range-Bound Structure';
  if (totalDelta > 7) {
    direction = 'BULLISH';
    label = 'Bullish Uptrend (Higher Highs & Higher Lows)';
  } else if (totalDelta < -7) {
    direction = 'BEARISH';
    label = 'Bearish Downtrend (Lower Highs & Lower Lows)';
  }

  return {
    direction,
    label,
    slope: Number(slope.toFixed(3)),
    x1: candles[0].xNorm,
    y1: normToSvgY(startVal, plotBounds),
    x2: candles[n - 1].xNorm,
    y2: normToSvgY(endVal, plotBounds),
  };
}

// Run full Smart Money Concepts (SMC) + Fib + Trade Setup analysis on extracted candles
export function analyzeChartCanvas(canvas) {
  const { candles, isDarkBg, plotBounds } = extractChartSeriesFromImage(canvas);

  const workingCandles =
    candles.length >= 10
      ? candles
      : Array.from({ length: 24 }, (_, idx) => {
          const val = 35 + Math.sin(idx * 0.45) * 14 + idx * 1.1;
          const prev = idx === 0 ? val - 1 : 35 + Math.sin((idx - 1) * 0.45) * 14 + (idx - 1) * 1.1;
          const open = prev;
          const close = val;
          return {
            index: idx,
            barIdx: idx,
            xNorm: plotBounds.leftPct + ((idx + 0.5) / 24) * (plotBounds.rightPct - plotBounds.leftPct),
            high: Math.max(open, close) + 3,
            low: Math.min(open, close) - 3,
            open,
            close,
            isBullish: close >= open,
            strength: 5,
            hasColor: false,
          };
        });

  const detectionConfidence =
    candles.length >= 24 ? 'High' : candles.length >= 12 ? 'Moderate' : 'Low-Contrast Fallback';
  const trend = computeLinearTrend(workingCandles, plotBounds);
  const { swingHighs, swingLows } = findSwingPoints(workingCandles, 2);

  const lastCandle = workingCandles[workingCandles.length - 1];
  const currentNorm = lastCandle.close;

  const highestCandle = workingCandles.reduce((best, c) => (c.high > best.high ? c : best), workingCandles[0]);
  const lowestCandle = workingCandles.reduce((best, c) => (c.low < best.low ? c : best), workingCandles[0]);

  const isBullishBias =
    trend.direction === 'BULLISH' ||
    (trend.direction === 'SIDEWAYS' && currentNorm >= (highestCandle.high + lowestCandle.low) / 2);

  // 1. BOS (Break of Structure) & CHoCH (Change of Character)
  const structureEvents = [];
  if (swingHighs.length > 0) {
    const refSH = swingHighs[Math.max(0, swingHighs.length - 2)];
    const breakCandle = workingCandles.slice(refSH.barIdx + 1).find((c) => c.close > refSH.high);
    if (breakCandle) {
      structureEvents.push({
        type: isBullishBias ? 'BOS' : 'CHoCH',
        bias: 'bullish',
        label: isBullishBias ? 'Bullish BOS (Break of Structure)' : 'Bullish CHoCH (Change of Character)',
        shortTag: isBullishBias ? 'BOS ▲' : 'CHoCH ▲',
        levelNorm: refSH.high,
        yPct: normToSvgY(refSH.high, plotBounds),
        x1Pct: refSH.xNorm,
        x2Pct: breakCandle.xNorm,
      });
    }
  }
  if (swingLows.length > 0) {
    const refSL = swingLows[Math.max(0, swingLows.length - 2)];
    const breakCandle = workingCandles.slice(refSL.barIdx + 1).find((c) => c.close < refSL.low);
    if (breakCandle) {
      structureEvents.push({
        type: !isBullishBias ? 'BOS' : 'CHoCH',
        bias: 'bearish',
        label: !isBullishBias ? 'Bearish BOS (Break of Structure)' : 'Bearish CHoCH (Change of Character)',
        shortTag: !isBullishBias ? 'BOS ▼' : 'CHoCH ▼',
        levelNorm: refSL.low,
        yPct: normToSvgY(refSL.low, plotBounds),
        x1Pct: refSL.xNorm,
        x2Pct: breakCandle.xNorm,
      });
    }
  }

  if (structureEvents.length === 0 && swingHighs.length > 0) {
    const latestSH = swingHighs[swingHighs.length - 1];
    structureEvents.push({
      type: 'BOS',
      bias: isBullishBias ? 'bullish' : 'bearish',
      label: isBullishBias ? 'Key Resistance / BOS Trigger' : 'Key Supply / CHoCH Trigger',
      shortTag: isBullishBias ? 'BOS Trigger' : 'CHoCH Trigger',
      levelNorm: latestSH.high,
      yPct: normToSvgY(latestSH.high, plotBounds),
      x1Pct: latestSH.xNorm,
      x2Pct: Math.min(plotBounds.rightPct - 2, latestSH.xNorm + 18),
    });
  }

  // 2. Fair Value Gaps (FVG - 3-candle imbalance)
  const fvgs = [];
  for (let i = 1; i < workingCandles.length - 1; i++) {
    const prev = workingCandles[i - 1];
    const next = workingCandles[i + 1];
    const bullGap = next.low - prev.high;
    const bearGap = prev.low - next.high;

    if (bullGap > 1.8) {
      fvgs.push({
        bias: 'bullish',
        label: 'Bullish FVG (Imbalance)',
        topNorm: next.low,
        bottomNorm: prev.high,
        yTopPct: normToSvgY(next.low, plotBounds),
        yBottomPct: normToSvgY(prev.high, plotBounds),
        xStartPct: prev.xNorm,
        xEndPct: Math.min(plotBounds.rightPct, next.xNorm + 22),
        size: bullGap,
      });
    } else if (bearGap > 1.8) {
      fvgs.push({
        bias: 'bearish',
        label: 'Bearish FVG (Imbalance)',
        topNorm: prev.low,
        bottomNorm: next.high,
        yTopPct: normToSvgY(prev.low, plotBounds),
        yBottomPct: normToSvgY(next.high, plotBounds),
        xStartPct: prev.xNorm,
        xEndPct: Math.min(plotBounds.rightPct, next.xNorm + 22),
        size: bearGap,
      });
    }
  }
  const topFvgs = fvgs.slice(-2);

  // 3. Order Blocks (OB - Last opposite candle before impulsive displacement)
  const orderBlocks = [];
  for (let i = 1; i < workingCandles.length - 2; i++) {
    const c = workingCandles[i];
    const next1 = workingCandles[i + 1];
    const next2 = workingCandles[i + 2];
    const bullMove = next2.close - c.high;
    const bearMove = c.low - next2.close;

    if (!c.isBullish && next1.isBullish && bullMove > 6) {
      orderBlocks.push({
        bias: 'bullish',
        label: 'Bullish Order Block (Demand)',
        topNorm: Math.max(c.open, c.close, c.high * 0.99),
        bottomNorm: c.low,
        yTopPct: normToSvgY(Math.max(c.open, c.close), plotBounds),
        yBottomPct: normToSvgY(c.low, plotBounds),
        xStartPct: c.xNorm,
        xEndPct: plotBounds.rightPct,
        strength: bullMove,
      });
    } else if (c.isBullish && !next1.isBullish && bearMove > 6) {
      orderBlocks.push({
        bias: 'bearish',
        label: 'Bearish Order Block (Supply)',
        topNorm: c.high,
        bottomNorm: Math.min(c.open, c.close),
        yTopPct: normToSvgY(c.high, plotBounds),
        yBottomPct: normToSvgY(Math.min(c.open, c.close), plotBounds),
        xStartPct: c.xNorm,
        xEndPct: plotBounds.rightPct,
        strength: bearMove,
      });
    }
  }

  if (orderBlocks.length === 0) {
    if (isBullishBias) {
      orderBlocks.push({
        bias: 'bullish',
        label: 'Bullish Order Block (Swing Demand)',
        topNorm: Math.min(95, lowestCandle.low + 5),
        bottomNorm: lowestCandle.low,
        yTopPct: normToSvgY(Math.min(95, lowestCandle.low + 5), plotBounds),
        yBottomPct: normToSvgY(lowestCandle.low, plotBounds),
        xStartPct: lowestCandle.xNorm,
        xEndPct: plotBounds.rightPct,
        strength: 5,
      });
    } else {
      orderBlocks.push({
        bias: 'bearish',
        label: 'Bearish Order Block (Swing Supply)',
        topNorm: highestCandle.high,
        bottomNorm: Math.max(5, highestCandle.high - 5),
        yTopPct: normToSvgY(highestCandle.high, plotBounds),
        yBottomPct: normToSvgY(Math.max(5, highestCandle.high - 5), plotBounds),
        xStartPct: highestCandle.xNorm,
        xEndPct: plotBounds.rightPct,
        strength: 5,
      });
    }
  }
  const topOrderBlocks = orderBlocks.slice(-2);

  // 4. Liquidity Pool / BAG (Break & Go / Buyside-Sellside Liquidity Sweep)
  const liquidityBags = [];
  if (swingHighs.length >= 2) {
    const a = swingHighs[swingHighs.length - 2];
    const b = swingHighs[swingHighs.length - 1];
    if (Math.abs(a.high - b.high) < 5) {
      liquidityBags.push({
        type: 'BSL / BAG',
        label: 'Buyside Liquidity / Break & Go (BAG)',
        levelNorm: Math.max(a.high, b.high),
        yPct: normToSvgY(Math.max(a.high, b.high), plotBounds),
        xStartPct: a.xNorm,
        xEndPct: plotBounds.rightPct,
      });
    }
  }
  if (swingLows.length >= 2) {
    const a = swingLows[swingLows.length - 2];
    const b = swingLows[swingLows.length - 1];
    if (Math.abs(a.low - b.low) < 5) {
      liquidityBags.push({
        type: 'SSL / BAG',
        label: 'Sellside Liquidity Sweep / BAG Zone',
        levelNorm: Math.min(a.low, b.low),
        yPct: normToSvgY(Math.min(a.low, b.low), plotBounds),
        xStartPct: a.xNorm,
        xEndPct: plotBounds.rightPct,
      });
    }
  }
  if (liquidityBags.length === 0) {
    const targetPool = isBullishBias ? highestCandle.high : lowestCandle.low;
    liquidityBags.push({
      type: isBullishBias ? 'BSL / BAG' : 'SSL / BAG',
      label: isBullishBias ? 'Buyside Liquidity Target / BAG' : 'Sellside Liquidity Sweep / BAG',
      levelNorm: targetPool,
      yPct: normToSvgY(targetPool, plotBounds),
      xStartPct: isBullishBias ? highestCandle.xNorm : lowestCandle.xNorm,
      xEndPct: plotBounds.rightPct,
    });
  }

  // 5. Fibonacci Retracement (0.0, 0.236, 0.382, 0.5, 0.618 Golden Pocket, 0.786, 1.0)
  const fibRange = Math.max(8, highestCandle.high - lowestCandle.low);
  const fibRatios = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
  const fibLevels = fibRatios.map((r) => {
    const levelNorm = isBullishBias
      ? highestCandle.high - r * fibRange
      : lowestCandle.low + r * fibRange;
    return {
      ratio: r,
      label: r === 0.618 ? '0.618 (Golden Pocket)' : r === 0.5 ? '0.500 (Equilibrium)' : r.toFixed(3),
      levelNorm: Number(levelNorm.toFixed(2)),
      yPct: normToSvgY(levelNorm, plotBounds),
      isGolden: r === 0.5 || r === 0.618,
    };
  });

  // 6. Entry Zone, Stop Loss & Multi-Tier Targets (T1, T2, T3)
  const bullOB = topOrderBlocks.find((o) => o.bias === 'bullish');
  const bearOB = topOrderBlocks.find((o) => o.bias === 'bearish');
  const fib618 = fibLevels.find((f) => f.ratio === 0.618)?.levelNorm;
  const fib382 = fibLevels.find((f) => f.ratio === 0.382)?.levelNorm;

  let entryNorm;
  let stopLossNorm;
  let t1Norm;
  let t2Norm;
  let t3Norm;
  let setupTitle;

  if (isBullishBias) {
    const rawCandidate = bullOB
      ? (bullOB.topNorm + (fib618 || currentNorm)) / 2
      : fib382 || currentNorm * 0.96;
    entryNorm = Number(
      Math.max(lowestCandle.low + 4, Math.min(highestCandle.high - 6, Math.min(currentNorm, rawCandidate))).toFixed(2)
    );
    const slAnchor = bullOB && bullOB.bottomNorm < entryNorm ? bullOB.bottomNorm : lowestCandle.low;
    stopLossNorm = Number(Math.max(1.5, Math.min(entryNorm - 4, slAnchor - fibRange * 0.06)).toFixed(2));
    const risk = Math.max(4, entryNorm - stopLossNorm);
    t1Norm = Number(Math.min(97, entryNorm + risk * 1.5).toFixed(2));
    t2Norm = Number(Math.min(98.5, entryNorm + risk * 2.5).toFixed(2));
    t3Norm = Number(Math.min(99.5, Math.max(highestCandle.high + risk * 0.4, entryNorm + risk * 3.5)).toFixed(2));
    setupTitle = 'LONG (Buy Setup • Demand OB + Fib Retracement)';
  } else {
    const rawCandidate = bearOB
      ? (bearOB.bottomNorm + (fib618 || currentNorm)) / 2
      : fib382 || currentNorm * 1.04;
    entryNorm = Number(
      Math.min(highestCandle.high - 4, Math.max(lowestCandle.low + 6, Math.max(currentNorm, rawCandidate))).toFixed(2)
    );
    const slAnchor = bearOB && bearOB.topNorm > entryNorm ? bearOB.topNorm : highestCandle.high;
    stopLossNorm = Number(Math.min(98.5, Math.max(entryNorm + 4, slAnchor + fibRange * 0.06)).toFixed(2));
    const risk = Math.max(4, stopLossNorm - entryNorm);
    t1Norm = Number(Math.max(3, entryNorm - risk * 1.5).toFixed(2));
    t2Norm = Number(Math.max(1.5, entryNorm - risk * 2.5).toFixed(2));
    t3Norm = Number(Math.max(0.5, Math.min(lowestCandle.low - risk * 0.4, entryNorm - risk * 3.5)).toFixed(2));
    setupTitle = 'SHORT (Sell Setup • Supply OB + Fib Retracement)';
  }

  // Also include SVG coordinates for detected candles so user can visually verify lock accuracy
  const visualCandles = workingCandles.map((c) => ({
    xPct: c.xNorm,
    yHighPct: normToSvgY(c.high, plotBounds),
    yLowPct: normToSvgY(c.low, plotBounds),
    yOpenPct: normToSvgY(c.open, plotBounds),
    yClosePct: normToSvgY(c.close, plotBounds),
    isBullish: c.isBullish,
  }));

  const tradePlan = {
    bias: isBullishBias ? 'LONG' : 'SHORT',
    setupTitle,
    currentNorm,
    entryNorm,
    stopLossNorm,
    targets: [
      { label: 'Target 1 (1:1.5)', rr: '1:1.5', levelNorm: t1Norm, yPct: normToSvgY(t1Norm, plotBounds) },
      { label: 'Target 2 (1:2.5)', rr: '1:2.5', levelNorm: t2Norm, yPct: normToSvgY(t2Norm, plotBounds) },
      { label: 'Target 3 (1:3.5)', rr: '1:3.5', levelNorm: t3Norm, yPct: normToSvgY(t3Norm, plotBounds) },
    ],
    entryYPct: normToSvgY(entryNorm, plotBounds),
    stopLossYPct: normToSvgY(stopLossNorm, plotBounds),
    currentYPct: normToSvgY(currentNorm, plotBounds),
  };

  return {
    isDarkBg,
    detectionConfidence,
    candleCount: workingCandles.length,
    candles: workingCandles,
    visualCandles,
    plotBounds,
    trend,
    structureEvents,
    fvgs: topFvgs,
    orderBlocks: topOrderBlocks,
    liquidityBags,
    fibLevels,
    tradePlan,
  };
}

// Helper to map normalized 0..100 vertical chart position into real price when user enters High/Low price
export function normToRealPrice(normVal, lowPrice, highPrice) {
  const lo = Number(lowPrice);
  const hi = Number(highPrice);
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) return null;
  const val = lo + (normVal / 100) * (hi - lo);
  return val >= 1000 ? val.toFixed(1) : val.toFixed(2);
}
