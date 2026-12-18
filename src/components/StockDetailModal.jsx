import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  TrendingUp,
  TrendingDown,
  Zap,
  Sparkles,
  BarChart3,
  Building,
  Info,
  Activity,
  Star,
  Award,
  CandlestickChart as CandleIcon,
  LineChart as LineIcon,
  RefreshCw,
} from 'lucide-react';
import { CHART_TIMEFRAMES, fetchStockChartHistory } from '../services/stockService';

// Aggregate dense OHLCV bars into max ~95 candles while keeping exact Open/High/Low/Close/Volume
function aggregateBars(bars, maxBars = 95) {
  if (!bars || bars.length <= maxBars) return bars || [];
  const step = Math.ceil(bars.length / maxBars);
  const out = [];
  for (let i = 0; i < bars.length; i += step) {
    const chunk = bars.slice(i, i + step);
    const first = chunk[0];
    const last = chunk[chunk.length - 1];
    const open = first.open;
    const close = last.close;
    const high = Math.max(...chunk.map((b) => b.high));
    const low = Math.min(...chunk.map((b) => b.low));
    const volume = chunk.reduce((sum, b) => sum + (b.volume || 0), 0);
    out.push({
      ...last,
      index: out.length,
      open,
      high,
      low,
      close,
      volume,
      isBullish: close >= open,
    });
  }
  return out;
}

export default function StockDetailModal({
  stock,
  initialHorizon = 'shortTerm',
  onClose,
  isWatchlisted = false,
  onToggleWatchlist,
}) {
  const defaultHorizon =
    initialHorizon && initialHorizon !== 'all'
      ? initialHorizon
      : stock?.preferredHorizon === 'all'
        ? 'shortTerm'
        : stock?.preferredHorizon || 'shortTerm';

  const [activeHorizon, setActiveHorizon] = useState(defaultHorizon);
  const [chartType, setChartType] = useState('candles');
  const [timeframe, setTimeframe] = useState(
    initialHorizon === 'intraday' ? '1D' : initialHorizon === 'longTerm' ? '1Y' : '1M'
  );

  const [showOverlays, setShowOverlays] = useState({
    entryZone: true,
    stopLoss: true,
    targets: true,
    ema20: true,
    sma50: true,
    rsiSubChart: true,
    macdSubChart: true,
  });

  const [hoveredCandle, setHoveredCandle] = useState(null);
  const [chartState, setChartState] = useState({
    bars: [],
    isLiveData: true,
    loading: true,
    error: null,
  });

  const fullSymbol = stock?.fullSymbol || (stock?.currency === 'INR' ? `${stock?.ticker}.NS` : stock?.ticker);

  // Sync active horizon when stock/initialHorizon changes
  useEffect(() => {
    if (!stock) return;
    setActiveHorizon(
      initialHorizon && initialHorizon !== 'all'
        ? initialHorizon
        : stock.preferredHorizon === 'all'
          ? 'shortTerm'
          : stock.preferredHorizon || 'shortTerm'
    );
    setHoveredCandle(null);
  }, [stock, initialHorizon]);

  // Fetch real OHLCV history whenever stock or timeframe changes
  useEffect(() => {
    if (!stock || !fullSymbol) return;
    let cancelled = false;

    // Instant 1Y render from already-loaded real daily bars if available
    if (timeframe === '1Y' && stock.history1YBars && stock.history1YBars.length >= 10) {
      setChartState({
        bars: stock.history1YBars,
        isLiveData: stock.isLiveData !== false,
        loading: false,
        error: null,
      });
      return;
    }

    setChartState((prev) => ({ ...prev, loading: true, error: null }));

    fetchStockChartHistory(fullSymbol, timeframe).then((res) => {
      if (cancelled) return;
      if (res.bars && res.bars.length > 0) {
        setChartState({
          bars: res.bars,
          isLiveData: res.isLiveData,
          loading: false,
          error: null,
        });
      } else {
        // Fallback to stock's 1Y bars or chartSeries if timeframe fetch failed
        const fallbackBars =
          stock.history1YBars && stock.history1YBars.length > 0 ? stock.history1YBars : [];
        setChartState({
          bars: fallbackBars,
          isLiveData: false,
          loading: false,
          error: res.error || 'Historical feed unavailable',
        });
      }
      setHoveredCandle(null);
    });

    return () => {
      cancelled = true;
    };
  }, [stock, fullSymbol, timeframe]);

  const rawBars = chartState.bars;
  const candles = useMemo(() => aggregateBars(rawBars, 95), [rawBars]);

  // Period statistics calculated from real bars
  const periodStats = useMemo(() => {
    if (!rawBars || rawBars.length === 0) return null;
    const firstOpen = rawBars[0].open;
    const lastClose = rawBars[rawBars.length - 1].close;
    const periodHigh = Math.max(...rawBars.map((b) => b.high));
    const periodLow = Math.min(...rawBars.map((b) => b.low));
    const returnPct = firstOpen ? ((lastClose - firstOpen) / firstOpen) * 100 : 0;
    return {
      firstDate: rawBars[0].fullTimestamp,
      lastDate: rawBars[rawBars.length - 1].fullTimestamp,
      periodHigh,
      periodLow,
      returnPct,
      totalBars: rawBars.length,
    };
  }, [rawBars]);

  if (!stock) return null;

  const curr = stock.currencySymbol || (stock.currency === 'INR' ? '₹' : '$');
  const currentLivePrice = stock.price;
  const horizonData = stock[activeHorizon] || stock.shortTerm;
  const isPositive = stock.change >= 0;

  // Format axis prices neatly so large Indian prices (e.g. ₹11,489) fit inside scale column
  const fmtAxis = (val) => {
    if (val >= 10000) return `${curr}${Math.round(val).toLocaleString()}`;
    if (val >= 1000) return `${curr}${val.toFixed(0)}`;
    return `${curr}${val.toFixed(2)}`;
  };

  let stopLossPriceUsed = currentLivePrice * 0.96;
  let target1PriceUsed = currentLivePrice * 1.04;
  let target2PriceUsed = currentLivePrice * 1.08;

  if (activeHorizon === 'longTerm') {
    stopLossPriceUsed = stock.low52 || currentLivePrice * 0.88;
    target1PriceUsed = horizonData.target1Yr || currentLivePrice * 1.25;
    target2PriceUsed = horizonData.target3Yr || currentLivePrice * 1.65;
  } else {
    stopLossPriceUsed = horizonData.stopLoss?.price || currentLivePrice * 0.97;
    target1PriceUsed = horizonData.targets?.[0]?.price || currentLivePrice * 1.03;
    target2PriceUsed = horizonData.targets?.[1]?.price || currentLivePrice * 1.06;
  }

  const whyReason = stock.whyChosenInTop5 ? stock.whyChosenInTop5[activeHorizon] : horizonData.summary;

  const firstTradeYear = stock.firstTradeDate
    ? new Date(stock.firstTradeDate * 1000).toLocaleDateString([], { year: 'numeric', month: 'short' })
    : null;

  const renderInteractiveChart = () => {
    if (chartState.loading && candles.length === 0) {
      return (
        <div className="analyzer-scanning-state" style={{ padding: '48px 20px' }}>
          <div className="scanner-pulsar"></div>
          <div className="scanner-text">Loading Real Exchange History ({timeframe})...</div>
          <div className="scanner-subtext">Fetching real OHLCV candlesticks for {fullSymbol}</div>
        </div>
      );
    }

    if (candles.length < 2) {
      return (
        <div className="analyzer-scanning-state" style={{ padding: '36px 20px' }}>
          <div className="scanner-text">No historical bars returned for {timeframe}</div>
          <div className="scanner-subtext">Try another timeframe such as 5D, 1M, 1Y, or ALL.</div>
        </div>
      );
    }

    const allLows = candles.map((c) => c.low);
    const allHighs = candles.map((c) => c.high);

    const svgWidth = 820;
    const priceScaleWidth = 84;
    const plotLeft = 15;
    const chartPlotWidth = svgWidth - priceScaleWidth - plotLeft;
    const plotRight = plotLeft + chartPlotWidth;

    const mainChartTop = 24;
    const mainChartH = 260;
    const timeAxisH = 24;
    const timeAxisY = mainChartTop + mainChartH;

    const rsiSubH = 55;
    const rsiStartY = timeAxisY + timeAxisH + 10;
    const rsi70Y = rsiStartY + rsiSubH - 0.7 * rsiSubH;
    const rsi30Y = rsiStartY + rsiSubH - 0.3 * rsiSubH;

    const macdSubH = 50;
    const macdStartY = rsiStartY + (showOverlays.rsiSubChart ? rsiSubH + 12 : 0);
    const macdZeroY = macdStartY + macdSubH / 2;

    const totalHeight =
      (showOverlays.macdSubChart
        ? macdStartY + macdSubH
        : showOverlays.rsiSubChart
          ? rsiStartY + rsiSubH
          : timeAxisY + timeAxisH) + 14;

    // On 5Y / ALL-Time, scale strictly to actual price highs/lows so long-term history isn't squashed
    const isLongHistory = timeframe === '5Y' || timeframe === 'MAX';
    const minPrice = isLongHistory
      ? Math.min(...allLows) * 0.96
      : Math.min(...allLows, stopLossPriceUsed) * 0.993;
    const maxPrice = isLongHistory
      ? Math.max(...allHighs) * 1.04
      : Math.max(...allHighs, target2PriceUsed) * 1.007;
    const range = maxPrice - minPrice || 1;

    const getY = (val) => mainChartTop + (mainChartH - ((val - minPrice) / range) * (mainChartH - 24) - 12);

    const n = candles.length;
    const getX = (index) => plotLeft + (index / (n - 1)) * (chartPlotWidth - 20) + 10;
    const candleWidth = Math.max(3, Math.min(12, chartPlotWidth / n - 2.5));

    const priceTicks = [
      minPrice + range * 0.92,
      minPrice + range * 0.7,
      minPrice + range * 0.48,
      minPrice + range * 0.26,
      minPrice + range * 0.08,
    ];

    const emaPoints = candles
      .map((c, i) => {
        const x = getX(i);
        const y = getY(c.ema20);
        return `${i === 0 ? 'M' : 'L'} ${x} ${Math.max(mainChartTop + 4, Math.min(mainChartTop + mainChartH - 4, y))}`;
      })
      .join(' ');

    const smaPoints = candles
      .map((c, i) => {
        const x = getX(i);
        const y = getY(c.sma50);
        return `${i === 0 ? 'M' : 'L'} ${x} ${Math.max(mainChartTop + 4, Math.min(mainChartTop + mainChartH - 4, y))}`;
      })
      .join(' ');

    const linePoints = candles.map((c, i) => ({ x: getX(i), y: getY(c.close) }));
    const linePathData = linePoints.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`).join(' ');
    const areaPathData = `${linePathData} L ${linePoints[linePoints.length - 1].x} ${timeAxisY} L ${linePoints[0].x} ${timeAxisY} Z`;

    const slY = getY(stopLossPriceUsed);
    const t1Y = getY(target1PriceUsed);
    const t2Y = getY(target2PriceUsed);
    const currentPriceY = getY(currentLivePrice);

    let entryMinY = 0;
    let entryMaxY = 0;
    if (activeHorizon !== 'longTerm' && horizonData.entryZone) {
      entryMinY = getY(horizonData.entryZone.min);
      entryMaxY = getY(horizonData.entryZone.max);
    }

    const rsiPoints = candles
      .map((c, i) => {
        const x = getX(i);
        const y = rsiStartY + rsiSubH - (c.rsi / 100) * rsiSubH;
        return `${i === 0 ? 'M' : 'L'} ${x} ${y}`;
      })
      .join(' ');

    const maxAbsMacd = Math.max(0.01, ...candles.map((c) => Math.abs(c.macdHist || 0)));

    const activeCandle = hoveredCandle || candles[candles.length - 1];
    const activeCandleX = activeCandle ? getX(activeCandle.index) : plotRight - 10;
    const activeCandleY = activeCandle ? getY(activeCandle.close) : currentPriceY;

    const tickInterval = Math.max(1, Math.floor(n / 6));

    return (
      <div className="pro-chart-wrapper">
        {/* Real-Time OHLC Header Strip */}
        <div className="chart-ohlc-live-legend">
          <div className="ohlc-symbol-name">
            <span className="ohlc-ticker">{stock.ticker}</span>
            <span className="ohlc-tf-badge">{timeframe}</span>
            <span className={`ohlc-badge ${activeCandle.isBullish ? 'bullish' : 'bearish'}`}>
              {activeCandle.isBullish ? 'BULLISH' : 'BEARISH'}
            </span>
            {chartState.loading && <RefreshCw size={12} className="spin-anim text-cyan" />}
          </div>

          <div className="ohlc-metrics-row font-mono">
            <span className="ohlc-item">
              O: <strong className={activeCandle.isBullish ? 'text-emerald' : 'text-crimson'}>{curr}{activeCandle.open.toFixed(2)}</strong>
            </span>
            <span className="ohlc-item">
              H: <strong className="text-emerald">{curr}{activeCandle.high.toFixed(2)}</strong>
            </span>
            <span className="ohlc-item">
              L: <strong className="text-crimson">{curr}{activeCandle.low.toFixed(2)}</strong>
            </span>
            <span className="ohlc-item">
              C: <strong className={activeCandle.isBullish ? 'text-emerald' : 'text-crimson'}>{curr}{activeCandle.close.toFixed(2)}</strong>
            </span>
            <span className="ohlc-item text-dim">
              Vol: <strong>{(activeCandle.volume || 0).toLocaleString()}</strong>
            </span>
            <span className="ohlc-item text-cyan">
              Date: <strong>{activeCandle.fullTimestamp}</strong>
            </span>
          </div>
        </div>

        <svg
          viewBox={`0 0 ${svgWidth} ${totalHeight}`}
          className="main-interactive-svg pro-candlestick-svg"
          onMouseLeave={() => setHoveredCandle(null)}
        >
          <defs>
            <linearGradient id="priceGradientDetail" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#10b981" stopOpacity="0.25" />
              <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
            </linearGradient>
            <linearGradient id="entryZoneGradDetail" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#06b6d4" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#06b6d4" stopOpacity="0.04" />
            </linearGradient>
          </defs>

          <rect x={plotLeft} y={mainChartTop} width={chartPlotWidth} height={mainChartH} fill="rgba(8, 12, 22, 0.92)" rx="4" />
          <rect x={plotRight} y={mainChartTop} width={priceScaleWidth} height={mainChartH} fill="#060913" stroke="rgba(255, 255, 255, 0.08)" strokeWidth="1" />
          <rect x={plotLeft} y={timeAxisY} width={chartPlotWidth} height={timeAxisH} fill="#060913" stroke="rgba(255, 255, 255, 0.08)" strokeWidth="1" />
          <rect x={plotRight} y={timeAxisY} width={priceScaleWidth} height={timeAxisH} fill="#04060d" stroke="rgba(255, 255, 255, 0.08)" strokeWidth="1" />

          {priceTicks.map((pVal, idx) => {
            const py = getY(pVal);
            return (
              <g key={idx} className="price-grid-row">
                <line x1={plotLeft} y1={py} x2={plotRight} y2={py} stroke="rgba(148, 163, 184, 0.12)" strokeDasharray="3 3" />
                <line x1={plotRight} y1={py} x2={plotRight + 5} y2={py} stroke="rgba(148, 163, 184, 0.4)" strokeWidth="1" />
                <text x={plotRight + 6} y={py + 3.5} fill="#94a3b8" fontSize="9.5" fontFamily="JetBrains Mono, monospace" fontWeight="600">
                  {fmtAxis(pVal)}
                </text>
              </g>
            );
          })}

          {candles
            .filter((_, i) => i % tickInterval === 0 || i === candles.length - 1)
            .map((c, idx) => {
              const cx = getX(c.index);
              return (
                <g key={idx} className="time-grid-col">
                  <line x1={cx} y1={mainChartTop} x2={cx} y2={timeAxisY} stroke="rgba(148, 163, 184, 0.08)" strokeDasharray="2 3" />
                  <line x1={cx} y1={timeAxisY} x2={cx} y2={timeAxisY + 4} stroke="rgba(148, 163, 184, 0.35)" />
                  <text x={cx} y={timeAxisY + 16} textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="JetBrains Mono, monospace" fontWeight="500">
                    {timeframe === '1D' ? c.timeStr : c.dateStr}
                  </text>
                </g>
              );
            })}

          {showOverlays.entryZone &&
            activeHorizon !== 'longTerm' &&
            horizonData.entryZone &&
            entryMinY > mainChartTop &&
            entryMaxY < timeAxisY && (
              <g className="chart-entry-zone-group">
                <rect
                  x={plotLeft}
                  y={Math.min(entryMinY, entryMaxY)}
                  width={chartPlotWidth}
                  height={Math.max(6, Math.abs(entryMinY - entryMaxY))}
                  fill="url(#entryZoneGradDetail)"
                  stroke="#06b6d4"
                  strokeDasharray="4 4"
                  strokeWidth="1.2"
                />
                <text x={plotLeft + 10} y={Math.max(mainChartTop + 12, Math.min(entryMinY, entryMaxY) - 5)} fill="#06b6d4" fontSize="10" fontFamily="JetBrains Mono, monospace" fontWeight="700">
                  ENTRY ZONE ({curr}{horizonData.entryZone.min} - {curr}{horizonData.entryZone.max})
                </text>
              </g>
            )}

          {showOverlays.targets && t1Y > mainChartTop && t1Y < timeAxisY && (
            <g className="chart-target-line-group">
              <line x1={plotLeft} y1={t1Y} x2={plotRight} y2={t1Y} stroke="#10b981" strokeDasharray="5 3" strokeWidth="1.4" />
              <rect x={plotRight} y={t1Y - 9} width={priceScaleWidth} height="18" fill="#10b981" rx="2" />
              <text x={plotRight + 5} y={t1Y + 3.5} fill="#022c22" fontSize="9" fontWeight="800" fontFamily="JetBrains Mono, monospace">
                T1 {fmtAxis(target1PriceUsed)}
              </text>
            </g>
          )}

          {showOverlays.targets && t2Y > mainChartTop && t2Y < timeAxisY && (
            <g className="chart-target-line-group">
              <line x1={plotLeft} y1={t2Y} x2={plotRight} y2={t2Y} stroke="#34d399" strokeDasharray="5 3" strokeWidth="1.4" />
              <rect x={plotRight} y={t2Y - 9} width={priceScaleWidth} height="18" fill="#34d399" rx="2" />
              <text x={plotRight + 5} y={t2Y + 3.5} fill="#022c22" fontSize="9" fontWeight="800" fontFamily="JetBrains Mono, monospace">
                T2 {fmtAxis(target2PriceUsed)}
              </text>
            </g>
          )}

          {showOverlays.stopLoss && slY > mainChartTop && slY < timeAxisY && (
            <g className="chart-sl-line-group">
              <line x1={plotLeft} y1={slY} x2={plotRight} y2={slY} stroke="#f43f5e" strokeDasharray="5 3" strokeWidth="1.4" />
              <rect x={plotRight} y={slY - 9} width={priceScaleWidth} height="18" fill="#f43f5e" rx="2" />
              <text x={plotRight + 5} y={slY + 3.5} fill="#ffffff" fontSize="9" fontWeight="800" fontFamily="JetBrains Mono, monospace">
                SL {fmtAxis(stopLossPriceUsed)}
              </text>
            </g>
          )}

          {chartType === 'candles' ? (
            <g className="japanese-candlesticks-group">
              {candles.map((c, i) => {
                const x = getX(i);
                const wickY1 = getY(c.high);
                const wickY2 = getY(c.low);
                const openY = getY(c.open);
                const closeY = getY(c.close);
                const bodyTop = Math.min(openY, closeY);
                const bodyH = Math.max(2.5, Math.abs(openY - closeY));
                const color = c.isBullish ? '#10b981' : '#f43f5e';
                const isHovered = hoveredCandle && hoveredCandle.index === i;

                return (
                  <g
                    key={i}
                    className={`candle-element ${isHovered ? 'active-hover' : ''}`}
                    onMouseEnter={() => setHoveredCandle(c)}
                    onClick={() => setHoveredCandle(c)}
                    style={{ cursor: 'crosshair' }}
                  >
                    <line x1={x} y1={wickY1} x2={x} y2={wickY2} stroke={color} strokeWidth={isHovered ? '2' : '1.2'} strokeLinecap="round" />
                    <rect
                      x={x - candleWidth / 2}
                      y={bodyTop}
                      width={candleWidth}
                      height={bodyH}
                      fill={color}
                      stroke={color}
                      strokeWidth={isHovered ? '1.6' : '0.8'}
                      rx="1"
                    />
                    <rect x={x - Math.max(candleWidth, 5)} y={mainChartTop} width={Math.max(candleWidth * 2, 10)} height={mainChartH} fill="transparent" />
                  </g>
                );
              })}
            </g>
          ) : (
            <g className="area-curve-group">
              <path d={areaPathData} fill="url(#priceGradientDetail)" />
              <path d={linePathData} fill="none" stroke="#10b981" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
            </g>
          )}

          {showOverlays.ema20 && <path d={emaPoints} fill="none" stroke="#06b6d4" strokeWidth="1.6" strokeDasharray="3 2" opacity="0.9" />}
          {showOverlays.sma50 && <path d={smaPoints} fill="none" stroke="#f59e0b" strokeWidth="1.6" strokeDasharray="4 2" opacity="0.9" />}

          {currentPriceY > mainChartTop && currentPriceY < timeAxisY && (
            <g className="live-price-pill-right">
              <line x1={plotLeft} y1={currentPriceY} x2={plotRight} y2={currentPriceY} stroke="#38bdf8" strokeDasharray="2 2" strokeWidth="1.2" opacity="0.8" />
              <rect x={plotRight} y={currentPriceY - 10} width={priceScaleWidth} height="20" fill="#0284c7" stroke="#38bdf8" strokeWidth="1" rx="3" />
              <text x={plotRight + 5} y={currentPriceY + 3.8} fill="#ffffff" fontSize="9.5" fontWeight="800" fontFamily="JetBrains Mono, monospace">
                {fmtAxis(currentLivePrice)}
              </text>
            </g>
          )}

          {hoveredCandle && (
            <g className="tradingview-crosshair-group">
              <line x1={activeCandleX} y1={mainChartTop} x2={activeCandleX} y2={timeAxisY} stroke="#94a3b8" strokeDasharray="3 3" strokeWidth="1" />
              <line x1={plotLeft} y1={activeCandleY} x2={plotRight} y2={activeCandleY} stroke="#94a3b8" strokeDasharray="3 3" strokeWidth="1" />
              <rect x={Math.max(plotLeft, Math.min(plotRight - 82, activeCandleX - 41))} y={timeAxisY} width="82" height={timeAxisH} fill="#1e293b" stroke="#38bdf8" rx="2" />
              <text
                x={Math.max(plotLeft + 41, Math.min(plotRight - 41, activeCandleX))}
                y={timeAxisY + 16}
                textAnchor="middle"
                fill="#38bdf8"
                fontSize="9"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="700"
              >
                {timeframe === '1D' ? activeCandle.timeStr : activeCandle.dateStr}
              </text>
              <rect x={plotRight} y={activeCandleY - 9} width={priceScaleWidth} height="18" fill="#1e293b" stroke="#cbd5e1" rx="2" />
              <text x={plotRight + 5} y={activeCandleY + 3.5} fill="#ffffff" fontSize="9" fontFamily="JetBrains Mono, monospace" fontWeight="700">
                {fmtAxis(activeCandle.close)}
              </text>
            </g>
          )}

          {showOverlays.rsiSubChart && (
            <g className="rsi-subpanel-group">
              <rect x={plotLeft} y={rsiStartY} width={chartPlotWidth} height={rsiSubH} fill="rgba(8, 12, 22, 0.92)" rx="4" />
              <rect x={plotRight} y={rsiStartY} width={priceScaleWidth} height={rsiSubH} fill="#060913" stroke="rgba(255, 255, 255, 0.08)" />
              <line x1={plotLeft} y1={rsi70Y} x2={plotRight} y2={rsi70Y} stroke="#f43f5e" strokeDasharray="3 3" strokeWidth="1" opacity="0.5" />
              <text x={plotRight + 6} y={rsi70Y + 3} fill="#f43f5e" fontSize="9" fontFamily="JetBrains Mono, monospace" fontWeight="700">70 OB</text>
              <line x1={plotLeft} y1={rsi30Y} x2={plotRight} y2={rsi30Y} stroke="#10b981" strokeDasharray="3 3" strokeWidth="1" opacity="0.5" />
              <text x={plotRight + 6} y={rsi30Y + 3} fill="#10b981" fontSize="9" fontFamily="JetBrains Mono, monospace" fontWeight="700">30 OS</text>
              <text x={plotLeft + 10} y={rsiStartY + 14} fill="#94a3b8" fontSize="10" fontFamily="JetBrains Mono, monospace">
                RSI (14): <tspan fill="#38bdf8" fontWeight="700">{activeCandle.rsi}</tspan>
              </text>
              <path d={rsiPoints} fill="none" stroke="#38bdf8" strokeWidth="1.8" strokeLinecap="round" />
            </g>
          )}

          {showOverlays.macdSubChart && (
            <g className="macd-subpanel-group">
              <rect x={plotLeft} y={macdStartY} width={chartPlotWidth} height={macdSubH} fill="rgba(8, 12, 22, 0.92)" rx="4" />
              <rect x={plotRight} y={macdStartY} width={priceScaleWidth} height={macdSubH} fill="#060913" stroke="rgba(255, 255, 255, 0.08)" />
              <line x1={plotLeft} y1={macdZeroY} x2={plotRight} y2={macdZeroY} stroke="#64748b" strokeWidth="1" opacity="0.5" />
              <text x={plotRight + 6} y={macdZeroY + 3} fill="#94a3b8" fontSize="9" fontFamily="JetBrains Mono, monospace">0.00</text>
              <text x={plotLeft + 10} y={macdStartY + 13} fill="#94a3b8" fontSize="10" fontFamily="JetBrains Mono, monospace">
                MACD HIST: <tspan fill={activeCandle.macdHist >= 0 ? '#10b981' : '#f43f5e'} fontWeight="700">{activeCandle.macdHist >= 0 ? `+${activeCandle.macdHist}` : activeCandle.macdHist}</tspan>
              </text>
              {candles.map((c, idx) => {
                const x = getX(c.index);
                const barH = Math.min(20, Math.max(2, (Math.abs(c.macdHist || 0) / maxAbsMacd) * 19));
                const isGreen = (c.macdHist || 0) >= 0;
                const y = isGreen ? macdZeroY - barH : macdZeroY;
                return <rect key={idx} x={x - 1.8} y={y} width="3.6" height={barH} fill={isGreen ? '#10b981' : '#f43f5e'} opacity="0.85" rx="1" />;
              })}
            </g>
          )}
        </svg>
      </div>
    );
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="stock-modal-container" onClick={(e) => e.stopPropagation()}>
        {/* Modal Header */}
        <div className="modal-header">
          <div className="header-left">
            <div className="ticker-badge-huge">{stock.ticker}</div>
            <div className="company-details">
              <div className="name-exchange-row">
                <h3>{stock.name}</h3>
                <span className="exchange-pill">
                  {stock.exchangeName || (stock.currency === 'INR' ? 'NSE 🇮🇳' : 'NASDAQ/NYSE 🇺🇸')}
                </span>
                <span className="sector-tag-pill">{stock.sector}</span>
              </div>
              <div className="price-movement-strip">
                <span className="current-price-val font-mono">
                  {curr}{currentLivePrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
                <span className={`movement-pill ${isPositive ? 'positive' : 'negative'}`}>
                  {isPositive ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                  <span>
                    {isPositive ? '+' : ''}{stock.change.toFixed(2)} ({isPositive ? '+' : ''}{stock.changePercent.toFixed(2)}%)
                  </span>
                </span>
                <span className="live-pulse-badge">
                  <span className="pulse-dot" style={{ background: stock.isLiveData ? '#38bdf8' : '#f59e0b' }}></span>
                  {stock.isLiveData ? 'REAL EXCHANGE DATA' : 'OFFLINE FALLBACK'}
                </span>
              </div>
            </div>
          </div>

          <div className="header-right">
            <button
              className={`btn-modal-watchlist ${isWatchlisted ? 'active' : ''}`}
              onClick={onToggleWatchlist}
              title={isWatchlisted ? 'Remove from my watchlist' : 'Save to my personal watchlist'}
            >
              <Star size={16} fill={isWatchlisted ? '#f59e0b' : 'none'} className={isWatchlisted ? 'star-gold' : ''} />
              <span>{isWatchlisted ? 'In Watchlist' : 'Add to Watchlist'}</span>
            </button>

            <button className="modal-close-btn" onClick={onClose} id="btn-close-stock-detail">
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Modal Scrollable Body */}
        <div className="modal-body-content">
          {/* Previous Day, Today Range & All-Time Snapshot Strip */}
          <div className="technicals-micro-strip">
            <div className="tech-chip">
              <span className="tech-chip-lbl">Prev Close:</span>
              <span className="tech-chip-val font-mono">{curr}{(stock.previousClose || stock.price).toFixed(2)}</span>
            </div>
            <div className="tech-chip">
              <span className="tech-chip-lbl">Day Range:</span>
              <span className="tech-chip-val font-mono">
                {curr}{(stock.dayLow || stock.price).toFixed(2)} – {curr}{(stock.dayHigh || stock.price).toFixed(2)}
              </span>
            </div>
            {stock.prevDayBar && (
              <div className="tech-chip">
                <span className="tech-chip-lbl">Prev Day ({stock.prevDayBar.dateStr}):</span>
                <span className="tech-chip-val font-mono">
                  O:{curr}{stock.prevDayBar.open} H:{curr}{stock.prevDayBar.high} L:{curr}{stock.prevDayBar.low} C:{curr}{stock.prevDayBar.close}
                </span>
              </div>
            )}
            <div className="tech-chip">
              <span className="tech-chip-lbl">52W Range:</span>
              <span className="tech-chip-val font-mono">{curr}{stock.low52} – {curr}{stock.high52}</span>
            </div>
            {firstTradeYear && (
              <div className="tech-chip">
                <span className="tech-chip-lbl">History Since:</span>
                <span className="tech-chip-val font-mono text-cyan">{firstTradeYear}</span>
              </div>
            )}
          </div>

          {/* SECTION 1: TOP 5 / AI SELECTION REASON */}
          <div className="top5-reason-hero-card">
            <div className="top5-hero-header">
              <div className="top5-badge-gold">
                <Award size={16} />
                <span>QUANTITATIVE SIGNAL SUMMARY</span>
              </div>
              <div className="top5-score-tag">
                <Sparkles size={13} />
                <span>AI Selection Conviction: <strong>{horizonData.confidence || stock.aiOverallScore}/100</strong></span>
              </div>
            </div>

            <div className="top5-hero-body">
              <p className="top5-thesis-text">{whyReason}</p>

              <div className="top5-triggers-row">
                <div className="trigger-chip">
                  <span className="trigger-lbl">VOLUME SURGE:</span>
                  <span className="trigger-val text-emerald font-mono">{stock.rvol}x ({stock.vol24h})</span>
                </div>
                <div className="trigger-chip">
                  <span className="trigger-lbl">RSI(14):</span>
                  <span className="trigger-val text-cyan font-mono">{stock.technicals?.rsi?.value} ({stock.technicals?.rsi?.status})</span>
                </div>
                <div className="trigger-chip">
                  <span className="trigger-lbl">200 SMA:</span>
                  <span className="trigger-val text-purple font-mono">{curr}{stock.technicals?.movingAverages?.sma200}</span>
                </div>
                <div className="trigger-chip">
                  <span className="trigger-lbl">TREND:</span>
                  <span className="trigger-val text-emerald">{stock.technicals?.trend}</span>
                </div>
              </div>
            </div>
          </div>

          {/* SECTION 2: TACTICAL HORIZON SWITCHER */}
          <div className="horizon-subnav-strip">
            <div className="horizon-switch-label">Select Trading Horizon Blueprint:</div>
            <div className="horizon-switch-buttons">
              <button
                className={`horizon-switch-btn ${activeHorizon === 'intraday' ? 'active' : ''}`}
                onClick={() => setActiveHorizon('intraday')}
              >
                <Zap size={14} />
                <span>⚡ Intraday Scalp (5m - 4h)</span>
              </button>
              <button
                className={`horizon-switch-btn ${activeHorizon === 'shortTerm' ? 'active' : ''}`}
                onClick={() => setActiveHorizon('shortTerm')}
              >
                <TrendingUp size={14} />
                <span>🌊 Swing Trade (2 - 15 Days)</span>
              </button>
              <button
                className={`horizon-switch-btn ${activeHorizon === 'longTerm' ? 'active' : ''}`}
                onClick={() => setActiveHorizon('longTerm')}
              >
                <Building size={14} />
                <span>💎 Long-Term Wealth (1 - 3 Yrs)</span>
              </button>
            </div>
          </div>

          {/* SECTION 3: 3 CORE TACTICAL PILLARS */}
          <div className="tactical-blueprint-grid">
            <div className="blueprint-box box-entry">
              <div className="b-header">
                <span className="b-dot dot-entry"></span>
                <span className="b-title">1. WHEN TO ENTER (ENTRY TIMING)</span>
              </div>
              <div className="b-content">
                <div className="b-main-val text-cyan font-mono">
                  {activeHorizon === 'longTerm'
                    ? `Accumulate Below ${curr}${horizonData.intrinsicValue?.toFixed(2)}`
                    : `${curr}${horizonData.entryZone.min.toFixed(2)} - ${curr}${horizonData.entryZone.max.toFixed(2)}`}
                </div>
                <div className="b-sub-rule">
                  <strong>Trigger Condition:</strong> {horizonData.triggerCondition || horizonData.thesis}
                </div>
                <div className="b-badge-wrap">
                  <span className="badge-setup">{horizonData.setupName || 'Algorithmic Breakout'}</span>
                </div>
              </div>
            </div>

            <div className="blueprint-box box-sl">
              <div className="b-header">
                <span className="b-dot dot-sl"></span>
                <span className="b-title">2. STOP LOSS (RISK SHIELD)</span>
              </div>
              <div className="b-content">
                <div className="b-main-val text-crimson font-mono">
                  {curr}{stopLossPriceUsed.toFixed(2)}
                  <span className="b-pct">({horizonData.stopLoss?.distancePercent || -3.5}%)</span>
                </div>
                <div className="b-sub-rule">
                  <strong>Risk Basis:</strong>{' '}
                  {horizonData.stopLoss?.basis || `Placed below structural support at ${curr}${stopLossPriceUsed.toFixed(2)}`}
                </div>
                <div className="b-badge-wrap">
                  <span className="badge-sl-type">{horizonData.stopLoss?.type || 'Dynamic ATR Stop Loss'}</span>
                </div>
              </div>
            </div>

            <div className="blueprint-box box-target">
              <div className="b-header">
                <span className="b-dot dot-target"></span>
                <span className="b-title">3. PROFIT TARGETS & EXIT PLAN</span>
              </div>
              <div className="b-content">
                {horizonData.targets ? (
                  <div className="targets-tier-list">
                    {horizonData.targets.map((tgt, idx) => (
                      <div key={idx} className="target-tier-row">
                        <span className="tgt-name">{tgt.label}:</span>
                        <span className="tgt-price text-emerald font-mono">{curr}{tgt.price.toFixed(2)}</span>
                        <span className="tgt-pct">(+{tgt.profitPercent}%)</span>
                        <span className="tgt-rr badge-rr">{tgt.rr}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="targets-tier-list">
                    <div className="target-tier-row">
                      <span className="tgt-name">1-Year Target:</span>
                      <span className="tgt-price text-emerald font-mono">{curr}{horizonData.target1Yr} (+25%)</span>
                    </div>
                    <div className="target-tier-row">
                      <span className="tgt-name">3-Year Multibagger:</span>
                      <span className="tgt-price text-emerald font-mono">{curr}{horizonData.target3Yr} (+68%)</span>
                    </div>
                  </div>
                )}
                <div className="b-sub-rule">
                  <strong>Trade Discipline:</strong> Lock 50% partials at Target 1, trail stop to breakeven, ride runners to Target 2 & 3.
                </div>
              </div>
            </div>
          </div>

          {/* SECTION 4: INTERACTIVE REAL HISTORICAL & INTRADAY CHART */}
          <div className="chart-section-card">
            <div className="chart-toolbar-header">
              <div className="chart-heading-group">
                <BarChart3 size={18} className="text-emerald" />
                <h4>REAL HISTORICAL & INTRADAY CANDLESTICK CHART</h4>

                <div className="timeframe-buttons-pill">
                  {CHART_TIMEFRAMES.map((tf) => (
                    <button
                      key={tf.id}
                      className={`btn-tf-pill ${timeframe === tf.id ? 'active' : ''}`}
                      onClick={() => setTimeframe(tf.id)}
                      title={tf.desc}
                    >
                      {tf.label}
                    </button>
                  ))}
                </div>

                <div className="chart-type-toggle-group">
                  <button
                    className={`btn-chart-type ${chartType === 'candles' ? 'active' : ''}`}
                    onClick={() => setChartType('candles')}
                    title="Japanese Candlestick Chart (OHLC)"
                  >
                    <CandleIcon size={14} />
                    <span>Candles</span>
                  </button>
                  <button
                    className={`btn-chart-type ${chartType === 'line' ? 'active' : ''}`}
                    onClick={() => setChartType('line')}
                    title="Area / Line Curve"
                  >
                    <LineIcon size={14} />
                    <span>Area</span>
                  </button>
                </div>
              </div>

              <div className="indicator-toggles-strip">
                <label className="overlay-toggle-pill">
                  <input
                    type="checkbox"
                    checked={showOverlays.ema20}
                    onChange={(e) => setShowOverlays({ ...showOverlays, ema20: e.target.checked })}
                  />
                  <span className="toggle-dot dot-cyan"></span>
                  <span>20 EMA</span>
                </label>

                <label className="overlay-toggle-pill">
                  <input
                    type="checkbox"
                    checked={showOverlays.sma50}
                    onChange={(e) => setShowOverlays({ ...showOverlays, sma50: e.target.checked })}
                  />
                  <span className="toggle-dot dot-amber"></span>
                  <span>50 SMA</span>
                </label>

                <label className="overlay-toggle-pill">
                  <input
                    type="checkbox"
                    checked={showOverlays.entryZone}
                    onChange={(e) => setShowOverlays({ ...showOverlays, entryZone: e.target.checked })}
                  />
                  <span className="toggle-dot dot-cyan"></span>
                  <span>Buy Zone</span>
                </label>

                <label className="overlay-toggle-pill">
                  <input
                    type="checkbox"
                    checked={showOverlays.stopLoss}
                    onChange={(e) => setShowOverlays({ ...showOverlays, stopLoss: e.target.checked })}
                  />
                  <span className="toggle-dot dot-crimson"></span>
                  <span>Stop Loss</span>
                </label>

                <label className="overlay-toggle-pill">
                  <input
                    type="checkbox"
                    checked={showOverlays.targets}
                    onChange={(e) => setShowOverlays({ ...showOverlays, targets: e.target.checked })}
                  />
                  <span className="toggle-dot dot-emerald"></span>
                  <span>Targets</span>
                </label>

                <label className="overlay-toggle-pill">
                  <input
                    type="checkbox"
                    checked={showOverlays.rsiSubChart}
                    onChange={(e) => setShowOverlays({ ...showOverlays, rsiSubChart: e.target.checked })}
                  />
                  <span>RSI Panel</span>
                </label>

                <label className="overlay-toggle-pill">
                  <input
                    type="checkbox"
                    checked={showOverlays.macdSubChart}
                    onChange={(e) => setShowOverlays({ ...showOverlays, macdSubChart: e.target.checked })}
                  />
                  <span>MACD Panel</span>
                </label>
              </div>
            </div>

            {periodStats && (
              <div className="technicals-micro-strip" style={{ marginBottom: '10px' }}>
                <div className="tech-chip">
                  <span className="tech-chip-lbl">Range:</span>
                  <span className="tech-chip-val font-mono">
                    {periodStats.firstDate} → {periodStats.lastDate}
                  </span>
                </div>
                <div className="tech-chip">
                  <span className="tech-chip-lbl">Period Return:</span>
                  <span className={`tech-chip-val font-mono ${periodStats.returnPct >= 0 ? 'text-emerald' : 'text-crimson'}`}>
                    {periodStats.returnPct >= 0 ? '+' : ''}{periodStats.returnPct.toFixed(2)}%
                  </span>
                </div>
                <div className="tech-chip">
                  <span className="tech-chip-lbl">Period High/Low:</span>
                  <span className="tech-chip-val font-mono">
                    {curr}{periodStats.periodLow.toFixed(2)} – {curr}{periodStats.periodHigh.toFixed(2)}
                  </span>
                </div>
                <div className="tech-chip">
                  <span className="tech-chip-lbl">Data Points:</span>
                  <span className="tech-chip-val font-mono text-cyan">{periodStats.totalBars} bars</span>
                </div>
              </div>
            )}

            <div className="chart-canvas-container">{renderInteractiveChart()}</div>
          </div>

          {/* SECTION 5: TECHNICAL & FUNDAMENTAL ANALYSIS SPLIT PANELS */}
          <div className="analysis-split-grid">
            <div className="deep-analysis-card technical-card">
              <div className="panel-title-bar">
                <Activity size={16} className="text-cyan" />
                <h4>AI TECHNICAL ANALYSIS RADAR</h4>
                <span className="panel-badge-tech">{stock.technicals?.trend || 'Bullish Uptrend'}</span>
              </div>

              <div className="tech-indicators-grid">
                <div className="tech-box">
                  <div className="tech-box-header">
                    <span>RSI (14-Period)</span>
                    <span className="tech-val font-mono text-cyan">{stock.technicals?.rsi?.value || 58}</span>
                  </div>
                  <div className="rsi-meter-bar">
                    <div className="rsi-meter-fill" style={{ width: `${stock.technicals?.rsi?.value || 58}%` }}></div>
                  </div>
                  <div className="tech-box-sub">
                    {stock.technicals?.rsi?.status} - {stock.technicals?.rsi?.interpretation}
                  </div>
                </div>

                <div className="tech-box">
                  <div className="tech-box-header">
                    <span>MACD (12, 26, 9)</span>
                    <span className="tech-val font-mono text-emerald">{stock.technicals?.macd?.histogram || '+0.45'}</span>
                  </div>
                  <div className="macd-details font-mono">
                    <span>Line: {stock.technicals?.macd?.line || 1.2}</span>
                    <span>Signal: {stock.technicals?.macd?.signal || 0.8}</span>
                  </div>
                  <div className="tech-box-sub text-emerald">{stock.technicals?.macd?.status}</div>
                </div>

                <div className="tech-box full-width">
                  <div className="tech-box-header">
                    <span>Moving Averages Matrix</span>
                    <span className="golden-cross-tag">
                      <Sparkles size={11} /> {stock.technicals?.movingAverages?.goldenCross ? '20 EMA > 50 SMA Bullish' : 'Consolidating Near MAs'}
                    </span>
                  </div>
                  <div className="ma-matrix-row">
                    <div className="ma-chip">
                      <span className="ma-label">20 EMA</span>
                      <span className="ma-val font-mono">{curr}{stock.technicals?.movingAverages?.ema20?.toFixed(2)}</span>
                    </div>
                    <div className="ma-chip">
                      <span className="ma-label">50 SMA</span>
                      <span className="ma-val font-mono">{curr}{stock.technicals?.movingAverages?.sma50?.toFixed(2)}</span>
                    </div>
                    <div className="ma-chip">
                      <span className="ma-label">200 SMA</span>
                      <span className="ma-val font-mono">{curr}{stock.technicals?.movingAverages?.sma200?.toFixed(2)}</span>
                    </div>
                  </div>
                  <div className="tech-box-sub">{stock.technicals?.movingAverages?.verdict}</div>
                </div>

                <div className="tech-box full-width">
                  <div className="tech-box-header">
                    <span>Support & Resistance Structure</span>
                  </div>
                  <div className="sr-matrix-row">
                    <div className="sr-column support-col">
                      <span className="sr-col-title text-emerald">KEY SUPPORT LEVELS:</span>
                      <div className="sr-pills">
                        {(stock.technicals?.supportLevels || []).map((lvl, i) => (
                          <span key={i} className="sr-pill s-pill">S{i + 1}: {curr}{lvl?.toFixed(2)}</span>
                        ))}
                      </div>
                    </div>
                    <div className="sr-column resistance-col">
                      <span className="sr-col-title text-crimson">KEY RESISTANCE LEVELS:</span>
                      <div className="sr-pills">
                        {(stock.technicals?.resistanceLevels || []).map((lvl, i) => (
                          <span key={i} className="sr-pill r-pill">R{i + 1}: {curr}{lvl?.toFixed(2)}</span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="tech-box full-width pattern-box">
                  <div className="pattern-item">
                    <span className="pat-label">CHART STRUCTURE:</span>
                    <span className="pat-value">{stock.technicals?.chartPattern || 'Real Price Structure'}</span>
                  </div>
                  <div className="pattern-item">
                    <span className="pat-label">SESSION SIGNAL:</span>
                    <span className="pat-value">{stock.technicals?.candlestickPattern || 'Bullish Expansion Candle'}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="deep-analysis-card fundamental-card">
              <div className="panel-title-bar">
                <Building size={16} className="text-purple" />
                <h4>VALUATION & KEY METRICS</h4>
                <span className="panel-badge-fund">Score: {stock.aiOverallScore}/100</span>
              </div>

              <div className="fund-metrics-grid">
                <div className="fund-box fair-value-highlight">
                  <div className="fund-box-header">
                    <span>MODEL TARGET VALUE</span>
                    <span className="fund-val text-emerald font-mono">{curr}{stock.longTerm?.intrinsicValue?.toFixed(2)}</span>
                  </div>
                  <div className="fair-val-sub text-emerald font-bold">{stock.longTerm?.valuationStatus}</div>
                </div>

                <div className="fund-stat-chip">
                  <span className="stat-label">Day Volume</span>
                  <span className="stat-val font-mono">{stock.vol24h}</span>
                </div>
                <div className="fund-stat-chip">
                  <span className="stat-label">20D Avg Vol</span>
                  <span className="stat-val font-mono">{stock.avgVolume}</span>
                </div>
                <div className="fund-stat-chip">
                  <span className="stat-label">Rel. Volume</span>
                  <span className="stat-val font-mono text-cyan">{stock.rvol}x</span>
                </div>
                <div className="fund-stat-chip">
                  <span className="stat-label">ATR (14)</span>
                  <span className="stat-val font-mono">{curr}{stock.intraday?.atr14}</span>
                </div>
                <div className="fund-stat-chip">
                  <span className="stat-label">52W High</span>
                  <span className="stat-val font-mono text-emerald">{curr}{stock.high52}</span>
                </div>
                <div className="fund-stat-chip">
                  <span className="stat-label">52W Low</span>
                  <span className="stat-val font-mono text-crimson">{curr}{stock.low52}</span>
                </div>
                <div className="fund-stat-chip">
                  <span className="stat-label">Prev Close</span>
                  <span className="stat-val font-mono">{curr}{(stock.previousClose || stock.price).toFixed(2)}</span>
                </div>
                <div className="fund-stat-chip">
                  <span className="stat-label">Data Source</span>
                  <span className="stat-val font-mono">{stock.isLiveData ? 'Yahoo OHLC' : 'Fallback'}</span>
                </div>

                <div className="fund-box full-width thesis-box">
                  <div className="thesis-title">TECHNICAL & RANGE SUMMARY:</div>
                  <p className="thesis-p">{stock.longTerm?.thesis}</p>

                  <div className="pros-cons-split">
                    <div className="pros-list">
                      <span className="pro-header text-emerald">KEY HIGHLIGHTS:</span>
                      {(stock.fundamentals?.pros || []).map((p, i) => (
                        <div key={i} className="bullet-point">✓ {p}</div>
                      ))}
                    </div>
                    <div className="cons-list">
                      <span className="con-header text-crimson">RISKS TO MONITOR:</span>
                      {(stock.fundamentals?.cons || []).map((c, i) => (
                        <div key={i} className="bullet-point">⚠ {c}</div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="modal-footer">
          <div className="footer-left">
            <span className="footer-disclaimer">
              <Info size={13} />
              Prices & OHLCV charts come from Yahoo Finance ({stock.exchangeName}); technical levels are computed from historical bars.
            </span>
          </div>
          <div className="footer-right">
            <button className="btn-secondary-close" onClick={onClose}>
              Close Inspector
            </button>
            <button
              className={`btn-primary-action ${isWatchlisted ? 'in-watchlist' : ''}`}
              onClick={onToggleWatchlist}
            >
              <Star size={16} fill={isWatchlisted ? '#f59e0b' : 'none'} />
              <span>{isWatchlisted ? 'Saved in Watchlist' : 'Add to My Watchlist'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
