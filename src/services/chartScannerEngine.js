// Client-Side Chart Screenshot Vision & Smart Money Concepts (SMC) Analyzer
// Extracts candle/price structure directly from uploaded/captured chart images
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

function classifyCandlePixel(r, g, b, isDarkBg) {
  const { h, s, l } = rgbToHsl(r, g, b);

  // Typical TradingView / Zerodha / Groww / Robinhood bullish & bearish candle hues
  const isBullishHue = h >= 85 && h <= 195 && s >= 0.22 && l >= 0.18 && l <= 0.85;
  const isBearishHue = (h <= 25 || h >= 325) && s >= 0.25 && l >= 0.18 && l <= 0.85;

  if (isBullishHue && g > r + 12) return 'bull';
  if (isBearishHue && r > g + 12) return 'bear';

  // Monochrome / line chart fallback (bright pixels on dark bg, or dark pixels on light bg)
  if (isDarkBg && l >= 0.42 && s < 0.25 && Math.abs(r - g) < 18) return 'neutral';
  if (!isDarkBg && l <= 0.32 && s < 0.25) return 'neutral';

  return null;
}

// Detect average background luminance to distinguish dark-mode vs light-mode screenshots
function detectDarkTheme(data, width, height) {
  let lumSum = 0;
  let count = 0;
  const stepX = Math.max(4, Math.floor(width / 24));
  const stepY = Math.max(4, Math.floor(height / 24));

  for (let y = Math.floor(height * 0.12); y < height * 0.85; y += stepY) {
    for (let x = Math.floor(width * 0.08); x < width * 0.85; x += stepX) {
      const idx = (y * width + x) * 4;
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      lumSum += lum;
      count++;
    }
  }
  const avgLum = count > 0 ? lumSum / count : 30;
  return avgLum < 128;
}

// Extract pseudo-OHLC candles across horizontal bins of the chart plot area
function extractChartSeriesFromImage(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const width = canvas.width;
  const height = canvas.height;
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;

  const isDarkBg = detectDarkTheme(data, width, height);

  // Define plot region (skip outer toolbars / right price scale / bottom time scale)
  const plotLeft = Math.floor(width * 0.04);
  const plotRight = Math.floor(width * 0.88);
  const plotTop = Math.floor(height * 0.08);
  const plotBottom = Math.floor(height * 0.86);
  const plotW = Math.max(20, plotRight - plotLeft);
  const plotH = Math.max(20, plotBottom - plotTop);

  const numBins = 64;
  const binWidth = plotW / numBins;
  const rawBins = [];

  for (let b = 0; b < numBins; b++) {
    const xStart = Math.floor(plotLeft + b * binWidth);
    const xEnd = Math.min(plotRight, Math.floor(plotLeft + (b + 1) * binWidth));

    let bullCount = 0;
    let bearCount = 0;
    let neutralCount = 0;
    const ys = [];
    const denseYs = [];

    for (let x = xStart; x < xEnd; x++) {
      for (let y = plotTop; y < plotBottom; y += 2) {
        const idx = (y * width + x) * 4;
        const kind = classifyCandlePixel(data[idx], data[idx + 1], data[idx + 2], isDarkBg);
        if (kind) {
          ys.push(y);
          if (kind === 'bull') bullCount++;
          else if (kind === 'bear') bearCount++;
          else neutralCount++;
        }
      }
    }

    // Track horizontal density to distinguish candle body from thin wicks
    if (ys.length >= 2) {
      const yMin = Math.min(...ys);
      const yMax = Math.max(...ys);

      // Estimate body bounds via pixels that appear in multiple columns or clusters
      const rowHist = new Map();
      for (const y of ys) {
        const bucket = Math.floor(y / 3) * 3;
        rowHist.set(bucket, (rowHist.get(bucket) || 0) + 1);
      }
      const maxHit = Math.max(...rowHist.values());
      for (const [bucket, cnt] of rowHist.entries()) {
        if (cnt >= Math.max(1, maxHit * 0.45)) denseYs.push(bucket);
      }

      const bodyTop = denseYs.length ? Math.min(...denseYs) : yMin;
      const bodyBottom = denseYs.length ? Math.max(...denseYs) : yMax;

      // Convert image Y (top=0) to normalized price (0 = plotBottom, 100 = plotTop)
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
        xNorm: Number((((b + 0.5) / numBins) * (plotRight - plotLeft) + plotLeft) / width * 100),
        xPx: Math.round(plotLeft + (b + 0.5) * binWidth),
        high,
        low,
        open,
        close,
        isBullish,
        strength: bullCount + bearCount + neutralCount,
        hasColor: bullCount + bearCount > 0,
      });
    }
  }

  // Filter out empty bins or ultra-thin UI noise; if very few colored candles found, synthesize smooth contour
  let candles = rawBins.filter((c) => c.strength >= 2);

  // Remove isolated single-pixel outliers far from neighbors
  if (candles.length >= 6) {
    candles = candles.filter((c, idx) => {
      const prev = candles[idx - 1];
      const next = candles[idx + 1];
      if (!prev || !next) return true;
      const neighborMid = (prev.close + next.close) / 2;
      return Math.abs(c.close - neighborMid) < 42 || c.hasColor;
    });
  }

  // Ensure monotonic open/close continuity if line-only chart was detected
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
      yHighPct: Number((((plotBottom - (c.high / 100) * plotH) / height) * 100).toFixed(2)),
      yLowPct: Number((((plotBottom - (c.low / 100) * plotH) / height) * 100).toFixed(2)),
      yClosePct: Number((((plotBottom - (close / 100) * plotH) / height) * 100).toFixed(2)),
    };
  });

  return {
    candles,
    isDarkBg,
    plotBounds: {
      leftPct: (plotLeft / width) * 100,
      rightPct: (plotRight / width) * 100,
      topPct: (plotTop / height) * 100,
      bottomPct: (plotBottom / height) * 100,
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

  // Fallback synthetic contour if image had very little contrast (still honors user image dimensions)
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

  const detectionConfidence = candles.length >= 22 ? 'High' : candles.length >= 12 ? 'Moderate' : 'Low-Contrast Fallback';
  const trend = computeLinearTrend(workingCandles, plotBounds);
  const { swingHighs, swingLows } = findSwingPoints(workingCandles, 2);

  const lastCandle = workingCandles[workingCandles.length - 1];
  const currentNorm = lastCandle.close;

  // Determine Major Swing High & Swing Low for Fibonacci & Structure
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

  // Ensure at least one clean structural marker from latest swing if no mid-range close break occurred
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
  // Keep top 2 most significant recent FVGs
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

  // Always provide a clean structural Demand/Supply OB anchored near major swing if none passed threshold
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
    // In bullish impulse (Low -> High), 0.618 retracement is High - 0.618 * range
    // In bearish impulse (High -> Low), 0.618 retracement is Low + 0.618 * range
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
    entryNorm = bullOB
      ? Math.min(currentNorm, (bullOB.topNorm + (fib618 || currentNorm)) / 2)
      : Math.min(currentNorm, fib382 || currentNorm * 0.97);
    entryNorm = Number(Math.max(lowestCandle.low + 3, Math.min(currentNorm, entryNorm)).toFixed(2));
    stopLossNorm = Number(
      Math.max(2, (bullOB ? bullOB.bottomNorm : lowestCandle.low) - fibRange * 0.08).toFixed(2)
    );
    const risk = Math.max(4, entryNorm - stopLossNorm);
    t1Norm = Number(Math.min(97, entryNorm + risk * 1.5).toFixed(2));
    t2Norm = Number(Math.min(98.5, entryNorm + risk * 2.5).toFixed(2));
    t3Norm = Number(Math.min(99.5, Math.max(highestCandle.high + risk * 0.5, entryNorm + risk * 3.5)).toFixed(2));
    setupTitle = 'LONG (Buy Setup • Demand OB + Fib Retracement)';
  } else {
    entryNorm = bearOB
      ? Math.max(currentNorm, (bearOB.bottomNorm + (fib618 || currentNorm)) / 2)
      : Math.max(currentNorm, fib382 || currentNorm * 1.03);
    entryNorm = Number(Math.min(highestCandle.high - 3, Math.max(currentNorm, entryNorm)).toFixed(2));
    stopLossNorm = Number(
      Math.min(98, (bearOB ? bearOB.topNorm : highestCandle.high) + fibRange * 0.08).toFixed(2)
    );
    const risk = Math.max(4, stopLossNorm - entryNorm);
    t1Norm = Number(Math.max(3, entryNorm - risk * 1.5).toFixed(2));
    t2Norm = Number(Math.max(1.5, entryNorm - risk * 2.5).toFixed(2));
    t3Norm = Number(Math.max(0.5, Math.min(lowestCandle.low - risk * 0.5, entryNorm - risk * 3.5)).toFixed(2));
    setupTitle = 'SHORT (Sell Setup • Supply OB + Fib Retracement)';
  }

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
