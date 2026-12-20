import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  X,
  Upload,
  Camera,
  Sparkles,
  Target,
  ShieldAlert,
  TrendingUp,
  TrendingDown,
  Download,
  RefreshCw,
  Sliders,
  CheckCircle2,
  RotateCcw,
  RotateCw,
  RectangleHorizontal,
  RectangleVertical,
} from 'lucide-react';
import { analyzeChartCanvas, normToRealPrice } from '../services/chartScannerEngine';

export default function ChartScannerModal({ isOpen, onClose, isIndianMarket = true }) {
  const [imageSrc, setImageSrc] = useState(null);
  const [imgDimensions, setImgDimensions] = useState({ w: 1200, h: 675 });
  const [isScanning, setIsScanning] = useState(false);
  const [scanResult, setScanResult] = useState(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [facingMode, setFacingMode] = useState('environment');
  const [cameraOrientation, setCameraOrientation] = useState('horizontal'); // 'horizontal' | 'vertical'

  // Optional price calibration so user gets exact ₹/$ values on SL & Targets
  const [chartLowPrice, setChartLowPrice] = useState('');
  const [chartHighPrice, setChartHighPrice] = useState('');
  const curr = isIndianMarket ? '₹' : '$';

  // Interactive user-adjustable Entry / Stop Loss / Target levels (in 0..100 normalized height)
  const [customEntryNorm, setCustomEntryNorm] = useState(null);
  const [customSLNorm, setCustomSLNorm] = useState(null);
  const [customTargetNorm, setCustomTargetNorm] = useState(null);

  // Layer visibility toggles
  const [layers, setLayers] = useState({
    trend: true,
    structure: true, // BOS / CHoCH
    fvg: true,
    orderBlock: true,
    bag: true, // Liquidity / BAG
    fib: true,
    tradeLevels: true, // Entry, SL, Targets
    detectedCandles: false,
  });

  const fileInputRef = useRef(null);
  const nativeCameraInputRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const loadedImageRef = useRef(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
    }
    return () => stopCamera();
  }, [isOpen, stopCamera]);

  // Run computer-vision SMC scan on an image URL/DataURL
  const processImageSource = useCallback((src) => {
    setImageSrc(src);
    setIsScanning(true);
    setCameraError('');

    const img = new Image();
    img.onload = () => {
      loadedImageRef.current = img;
      const maxDim = 1100;
      const scale = Math.max(img.width, img.height) > maxDim ? maxDim / Math.max(img.width, img.height) : 1;
      const w = Math.max(200, Math.round(img.width * scale));
      const h = Math.max(140, Math.round(img.height * scale));
      setImgDimensions({ w, h });

      const offscreen = document.createElement('canvas');
      offscreen.width = w;
      offscreen.height = h;
      const ctx = offscreen.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);

      setTimeout(() => {
        const result = analyzeChartCanvas(offscreen);
        setScanResult(result);
        setCustomEntryNorm(result.tradePlan.entryNorm);
        setCustomSLNorm(result.tradePlan.stopLossNorm);
        setCustomTargetNorm(result.tradePlan.targets[1]?.levelNorm ?? result.tradePlan.targets[0]?.levelNorm);
        setIsScanning(false);
      }, 240);
    };
    img.onerror = () => {
      setIsScanning(false);
      setCameraError('Could not read the selected image file.');
    };
    img.src = src;
  }, []);

  // Rotate current scanned image by -90 or +90 degrees and immediately re-scan
  const rotateCurrentImage = useCallback(
    (degrees) => {
      const img = loadedImageRef.current;
      if (!img) return;
      const c = document.createElement('canvas');
      const rad = (degrees * Math.PI) / 180;
      const swap = Math.abs(degrees) % 180 === 90;
      c.width = swap ? img.height : img.width;
      c.height = swap ? img.width : img.height;
      const ctx = c.getContext('2d');
      ctx.translate(c.width / 2, c.height / 2);
      ctx.rotate(rad);
      ctx.drawImage(img, -img.width / 2, -img.height / 2);
      processImageSource(c.toDataURL('image/png'));
    },
    [processImageSource]
  );

  // Support Ctrl+V clipboard screenshot paste directly inside modal
  useEffect(() => {
    if (!isOpen) return;
    const handlePaste = (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            const reader = new FileReader();
            reader.onload = (ev) => processImageSource(ev.target.result);
            reader.readAsDataURL(file);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [isOpen, processImageSource]);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopCamera();
    const reader = new FileReader();
    reader.onload = (ev) => processImageSource(ev.target.result);
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleDrop = (e) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    stopCamera();
    const reader = new FileReader();
    reader.onload = (ev) => processImageSource(ev.target.result);
    reader.readAsDataURL(file);
  };

  const startCamera = async (requestedFacing = facingMode, requestedOrient = cameraOrientation) => {
    setCameraError('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      nativeCameraInputRef.current?.click();
      return;
    }

    stopCamera();
    const isHorizontal = requestedOrient === 'horizontal';
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: requestedFacing },
          width: { ideal: isHorizontal ? 1920 : 1080 },
          height: { ideal: isHorizontal ? 1080 : 1920 },
          aspectRatio: { ideal: isHorizontal ? 16 / 9 : 9 / 16 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch (err) {
      setCameraError(
        `Camera permission blocked or unavailable (${err.message}). Opening device photo picker fallback.`
      );
      nativeCameraInputRef.current?.click();
    }
  };

  const handleSwitchOrientation = (orient) => {
    setCameraOrientation(orient);
    if (cameraActive) {
      startCamera(facingMode, orient);
    }
  };

  // Capture exact visible viewfinder area matching selected Horizontal (16:9) or Vertical (9:16) crop
  const captureFromCamera = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const targetAspect = cameraOrientation === 'horizontal' ? 16 / 9 : 9 / 16;
    const videoAspect = vw / vh;

    let sx = 0;
    let sy = 0;
    let sw = vw;
    let sh = vh;

    if (videoAspect > targetAspect) {
      sw = Math.round(vh * targetAspect);
      sx = Math.round((vw - sw) / 2);
    } else if (videoAspect < targetAspect) {
      sh = Math.round(vw / targetAspect);
      sy = Math.round((vh - sh) / 2);
    }

    const c = document.createElement('canvas');
    c.width = sw;
    c.height = sh;
    const ctx = c.getContext('2d');
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, sw, sh);
    const dataUrl = c.toDataURL('image/png');
    stopCamera();
    processImageSource(dataUrl);
  };

  // Convert normalized 0..100 vertical level to SVG pixel Y
  const normToPxY = (normVal) => {
    if (!scanResult) return imgDimensions.h * 0.5;
    const { topPct, bottomPct } = scanResult.plotBounds;
    const span = bottomPct - topPct;
    const yPct = bottomPct - (normVal / 100) * span;
    return (yPct / 100) * imgDimensions.h;
  };

  const pctToPxX = (xPct) => (xPct / 100) * imgDimensions.w;
  const pctToPxY = (yPct) => (yPct / 100) * imgDimensions.h;

  const formatLevel = (normVal) => {
    const real = normToRealPrice(normVal, chartLowPrice, chartHighPrice);
    if (real !== null) return `${curr}${real}`;
    return `${normVal.toFixed(1)}% Height`;
  };

  const activeEntry = customEntryNorm ?? scanResult?.tradePlan?.entryNorm ?? 50;
  const activeSL = customSLNorm ?? scanResult?.tradePlan?.stopLossNorm ?? 40;
  const activeTarget = customTargetNorm ?? scanResult?.tradePlan?.targets?.[1]?.levelNorm ?? 75;
  const isLongSetup = activeTarget >= activeEntry;
  const riskDist = Math.max(0.5, Math.abs(activeEntry - activeSL));
  const rewardDist = Math.max(0.5, Math.abs(activeTarget - activeEntry));
  const computedRR = (rewardDist / riskDist).toFixed(2);

  const handleDownloadAnnotated = () => {
    const svgEl = document.getElementById('chart-scanner-overlay-svg');
    const imgEl = loadedImageRef.current;
    if (!svgEl || !imgEl) return;

    const outCanvas = document.createElement('canvas');
    outCanvas.width = imgDimensions.w;
    outCanvas.height = imgDimensions.h;
    const ctx = outCanvas.getContext('2d');
    ctx.drawImage(imgEl, 0, 0, imgDimensions.w, imgDimensions.h);

    const svgData = new XMLSerializer().serializeToString(svgEl);
    const svgBlob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const overlayImg = new Image();
    overlayImg.onload = () => {
      ctx.drawImage(overlayImg, 0, 0, imgDimensions.w, imgDimensions.h);
      URL.revokeObjectURL(url);
      const link = document.createElement('a');
      link.download = `TradeX-SMC-Scan-${Date.now()}.png`;
      link.href = outCanvas.toDataURL('image/png');
      link.click();
    };
    overlayImg.src = url;
  };

  if (!isOpen) return null;

  const isVerticalPhoto = imgDimensions.h > imgDimensions.w;

  const resetTradeLevels = () => {
    if (!scanResult) return;
    setCustomEntryNorm(scanResult.tradePlan.entryNorm);
    setCustomSLNorm(scanResult.tradePlan.stopLossNorm);
    setCustomTargetNorm(scanResult.tradePlan.targets[1]?.levelNorm ?? scanResult.tradePlan.targets[0]?.levelNorm);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="chart-scanner-modal" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="analyzer-header">
          <div className="analyzer-title-group">
            <div className="analyzer-icon-badge">
              <Camera size={21} className="text-cyan" />
            </div>
            <div>
              <div className="analyzer-title">AI Chart Screenshot & Camera Scanner (SMC)</div>
              <div className="analyzer-sub">
                Upload a chart photo, paste (Ctrl+V), or open camera (Horizontal / Vertical) to detect Trend, BOS, CHoCH, FVG, Order Blocks, BAG, Fib & SL/Target.
              </div>
            </div>
          </div>
          <button className="modal-close-btn" onClick={onClose} id="btn-close-chart-scanner">
            <X size={18} />
          </button>
        </div>

        {/* Hidden Inputs */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          style={{ display: 'none' }}
        />
        <input
          ref={nativeCameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileChange}
          style={{ display: 'none' }}
        />

        {/* Capture Action Bar + Camera Orientation Selector */}
        <div className="scanner-capture-bar">
          <button
            className="btn-scanner-upload"
            onClick={() => fileInputRef.current?.click()}
            id="btn-scanner-upload-photo"
          >
            <Upload size={16} />
            <span>Upload Screenshot</span>
          </button>

          <button
            className={`btn-scanner-camera ${cameraActive ? 'active' : ''}`}
            onClick={() => (cameraActive ? stopCamera() : startCamera())}
            id="btn-scanner-open-camera"
          >
            <Camera size={16} />
            <span>{cameraActive ? 'Close Camera' : 'Open Camera'}</span>
          </button>

          {/* Horizontal vs Vertical Camera Mode Switcher */}
          <div className="camera-orient-pill" role="group" aria-label="Camera Orientation">
            <button
              id="btn-cam-horizontal"
              className={`cam-orient-btn ${cameraOrientation === 'horizontal' ? 'active' : ''}`}
              onClick={() => handleSwitchOrientation('horizontal')}
              title="Horizontal (Landscape 16:9) for desktop/laptop monitor charts"
            >
              <RectangleHorizontal size={15} />
              <span>Horizontal</span>
            </button>
            <button
              id="btn-cam-vertical"
              className={`cam-orient-btn ${cameraOrientation === 'vertical' ? 'active' : ''}`}
              onClick={() => handleSwitchOrientation('vertical')}
              title="Vertical (Portrait 9:16) for mobile trading app charts"
            >
              <RectangleVertical size={15} />
              <span>Vertical</span>
            </button>
          </div>

          {scanResult && (
            <button className="btn-scanner-download" onClick={handleDownloadAnnotated}>
              <Download size={15} />
              <span>Save Photo</span>
            </button>
          )}
        </div>

        {cameraError && (
          <div className="analyzer-error-banner">
            <ShieldAlert size={17} />
            <span>{cameraError}</span>
          </div>
        )}

        {/* Live Camera Viewfinder with Horizontal / Vertical Framing Guide */}
        {cameraActive && (
          <div className="scanner-camera-box">
            <div className={`scanner-video-frame ${cameraOrientation}`}>
              <video ref={videoRef} playsInline muted className="scanner-video-feed" />
              <div className="video-chart-guide">
                <span>
                  {cameraOrientation === 'horizontal'
                    ? 'HORIZONTAL 16:9 • Align chart candles inside frame'
                    : 'VERTICAL 9:16 • Align mobile chart inside frame'}
                </span>
              </div>
            </div>
            <div className="camera-controls-row">
              <button
                className="btn-camera-switch"
                onClick={() => {
                  const next = facingMode === 'environment' ? 'user' : 'environment';
                  setFacingMode(next);
                  startCamera(next, cameraOrientation);
                }}
              >
                <RefreshCw size={14} />
                <span>Flip Camera</span>
              </button>
              <button className="btn-camera-snap" onClick={captureFromCamera} id="btn-snap-chart">
                <Camera size={16} />
                <span>Capture ({cameraOrientation === 'horizontal' ? 'Horizontal' : 'Vertical'}) & Scan</span>
              </button>
            </div>
          </div>
        )}

        {/* Dropzone when no image is loaded yet */}
        {!imageSrc && !cameraActive && (
          <div
            className="scanner-dropzone"
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={34} className="text-cyan" />
            <h4>Drop Chart Screenshot Here, Tap to Upload, or Press Ctrl+V</h4>
            <p>
              Choose <strong>Horizontal</strong> when shooting a laptop/desktop chart or <strong>Vertical</strong> for phone charts. Works with TradingView, Zerodha Kite, Groww, Upstox, and Angel One.
            </p>
          </div>
        )}

        {/* Scanning Spinner */}
        {isScanning && (
          <div className="analyzer-scanning-state">
            <div className="scanner-pulsar"></div>
            <div className="scanner-text">Scanning Candles, Structure & Smart Money Zones...</div>
            <div className="scanner-subtext">Detecting Trend, BOS, CHoCH, FVG, Order Blocks, BAG Liquidity & Fibonacci Levels</div>
          </div>
        )}

        {/* Annotated Photo + Interactive Controls */}
        {imageSrc && !isScanning && scanResult && (
          <div className="scanner-results-layout">
            {/* Orientation Fix + Layer Visibility Toolbar */}
            <div className="scanner-tools-row">
              <div className="scanner-rotate-group">
                <span className="rotate-label">
                  {isVerticalPhoto ? 'Vertical' : 'Horizontal'} ({imgDimensions.w}×{imgDimensions.h})
                </span>
                <button
                  className="btn-rotate-photo"
                  onClick={() => rotateCurrentImage(-90)}
                  title="Rotate 90° Left (if photo is sideways)"
                >
                  <RotateCcw size={13} />
                  <span>Rotate -90°</span>
                </button>
                <button
                  className="btn-rotate-photo"
                  onClick={() => rotateCurrentImage(90)}
                  title="Rotate 90° Right (if photo is sideways)"
                >
                  <RotateCw size={13} />
                  <span>Rotate +90°</span>
                </button>
              </div>

              <div className="indicator-toggles-strip">
                <label className="overlay-toggle-pill">
                  <input
                    type="checkbox"
                    checked={layers.trend}
                    onChange={(e) => setLayers({ ...layers, trend: e.target.checked })}
                  />
                  <span className="toggle-dot dot-cyan"></span>
                  <span>Trendline</span>
                </label>

                <label className="overlay-toggle-pill">
                  <input
                    type="checkbox"
                    checked={layers.structure}
                    onChange={(e) => setLayers({ ...layers, structure: e.target.checked })}
                  />
                  <span>BOS / CHoCH</span>
                </label>

                <label className="overlay-toggle-pill">
                  <input
                    type="checkbox"
                    checked={layers.fvg}
                    onChange={(e) => setLayers({ ...layers, fvg: e.target.checked })}
                  />
                  <span>FVG</span>
                </label>

                <label className="overlay-toggle-pill">
                  <input
                    type="checkbox"
                    checked={layers.orderBlock}
                    onChange={(e) => setLayers({ ...layers, orderBlock: e.target.checked })}
                  />
                  <span>Order Block</span>
                </label>

                <label className="overlay-toggle-pill">
                  <input
                    type="checkbox"
                    checked={layers.bag}
                    onChange={(e) => setLayers({ ...layers, bag: e.target.checked })}
                  />
                  <span className="toggle-dot dot-amber"></span>
                  <span>BAG / Liquidity</span>
                </label>

                <label className="overlay-toggle-pill">
                  <input
                    type="checkbox"
                    checked={layers.fib}
                    onChange={(e) => setLayers({ ...layers, fib: e.target.checked })}
                  />
                  <span>Fib Retracement</span>
                </label>

                <label className="overlay-toggle-pill">
                  <input
                    type="checkbox"
                    checked={layers.tradeLevels}
                    onChange={(e) => setLayers({ ...layers, tradeLevels: e.target.checked })}
                  />
                  <span className="toggle-dot dot-emerald"></span>
                  <span>Entry / SL / Targets</span>
                </label>

                <label className="overlay-toggle-pill">
                  <input
                    type="checkbox"
                    checked={layers.detectedCandles}
                    onChange={(e) => setLayers({ ...layers, detectedCandles: e.target.checked })}
                  />
                  <span>Detected Candles</span>
                </label>
              </div>
            </div>

            {/* Annotated Chart Image Stage (tight wrapper so SVG matches photo 100% in both Horizontal & Vertical) */}
            <div className="scanner-stage-container">
              <div className={`scanner-stage-inner ${isVerticalPhoto ? 'vertical-photo' : 'horizontal-photo'}`}>
                <img src={imageSrc} alt="Scanned Trading Chart" className="scanner-base-image" />

                <svg
                  id="chart-scanner-overlay-svg"
                  viewBox={`0 0 ${imgDimensions.w} ${imgDimensions.h}`}
                  className="scanner-overlay-svg"
                >
                  {/* Auto-detected plot region frame */}
                  <rect
                    x={pctToPxX(scanResult.plotBounds.leftPct)}
                    y={pctToPxY(scanResult.plotBounds.topPct)}
                    width={pctToPxX(scanResult.plotBounds.rightPct - scanResult.plotBounds.leftPct)}
                    height={pctToPxY(scanResult.plotBounds.bottomPct - scanResult.plotBounds.topPct)}
                    fill="none"
                    stroke="rgba(56, 189, 248, 0.28)"
                    strokeDasharray="4 4"
                    strokeWidth="1.2"
                  />

                  {/* Optional visual verification of detected candle lock */}
                  {layers.detectedCandles &&
                    (scanResult.visualCandles || []).map((vc, i) => {
                      const cx = pctToPxX(vc.xPct);
                      const yh = pctToPxY(vc.yHighPct);
                      const yl = pctToPxY(vc.yLowPct);
                      const yo = pctToPxY(vc.yOpenPct);
                      const yc = pctToPxY(vc.yClosePct);
                      const top = Math.min(yo, yc);
                      const bh = Math.max(3, Math.abs(yc - yo));
                      const col = vc.isBullish ? '#22d3ee' : '#f472b6';
                      return (
                        <g key={`vc-${i}`} opacity="0.85">
                          <line x1={cx} y1={yh} x2={cx} y2={yl} stroke={col} strokeWidth="1.5" />
                          <rect x={cx - 3} y={top} width="6" height={bh} fill="none" stroke={col} strokeWidth="1.3" />
                        </g>
                      );
                    })}

                  {/* 1. Fibonacci Retracement Levels + 0.5-0.618 Golden Pocket */}
                  {layers.fib && (() => {
                    const fib50 = scanResult.fibLevels.find((f) => f.ratio === 0.5);
                    const fib618 = scanResult.fibLevels.find((f) => f.ratio === 0.618);
                    const xLeft = pctToPxX(scanResult.plotBounds.leftPct);
                    const xRight = pctToPxX(scanResult.plotBounds.rightPct);
                    return (
                      <g>
                        {fib50 && fib618 && (
                          <rect
                            x={xLeft}
                            y={Math.min(pctToPxY(fib50.yPct), pctToPxY(fib618.yPct))}
                            width={xRight - xLeft}
                            height={Math.max(4, Math.abs(pctToPxY(fib618.yPct) - pctToPxY(fib50.yPct)))}
                            fill="rgba(245, 158, 11, 0.14)"
                          />
                        )}
                        {scanResult.fibLevels.map((f) => {
                          const y = pctToPxY(f.yPct);
                          return (
                            <g key={f.ratio}>
                              <line
                                x1={xLeft}
                                y1={y}
                                x2={xRight}
                                y2={y}
                                stroke={f.isGolden ? '#fbbf24' : 'rgba(148, 163, 184, 0.55)'}
                                strokeDasharray={f.isGolden ? '6 3' : '2 4'}
                                strokeWidth={f.isGolden ? 1.6 : 1}
                              />
                              <rect x={xLeft + 4} y={y - 12} width="84" height="14" rx="3" fill="rgba(8, 12, 20, 0.78)" />
                              <text x={xLeft + 8} y={y - 2} fill={f.isGolden ? '#fbbf24' : '#cbd5e1'} fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                                Fib {f.ratio.toFixed(3)}
                              </text>
                            </g>
                          );
                        })}
                      </g>
                    );
                  })()}

                  {/* 2. Order Blocks (OB) */}
                  {layers.orderBlock &&
                    scanResult.orderBlocks.map((ob, idx) => {
                      const x = pctToPxX(ob.xStartPct);
                      const w = Math.max(40, pctToPxX(ob.xEndPct) - x);
                      const y1 = pctToPxY(ob.yTopPct);
                      const y2 = pctToPxY(ob.yBottomPct);
                      const yTop = Math.min(y1, y2);
                      const h = Math.max(10, Math.abs(y2 - y1));
                      const isBull = ob.bias === 'bullish';
                      const stroke = isBull ? '#10b981' : '#f43f5e';
                      const fill = isBull ? 'rgba(16, 185, 129, 0.22)' : 'rgba(244, 63, 94, 0.22)';
                      return (
                        <g key={`ob-${idx}`}>
                          <rect x={x} y={yTop} width={w} height={h} fill={fill} stroke={stroke} strokeWidth="1.5" rx="2" />
                          <rect x={x + 4} y={yTop + 2} width="84" height="15" rx="3" fill="rgba(8, 12, 20, 0.85)" />
                          <text x={x + 8} y={yTop + 13} fill={stroke} fontSize="10" fontWeight="800" fontFamily="JetBrains Mono, monospace">
                            {isBull ? 'BULLISH OB' : 'BEARISH OB'}
                          </text>
                        </g>
                      );
                    })}

                  {/* 3. Fair Value Gaps (FVG) */}
                  {layers.fvg &&
                    scanResult.fvgs.map((fvg, idx) => {
                      const x = pctToPxX(fvg.xStartPct);
                      const w = Math.max(45, pctToPxX(fvg.xEndPct) - x);
                      const y1 = pctToPxY(fvg.yTopPct);
                      const y2 = pctToPxY(fvg.yBottomPct);
                      const yTop = Math.min(y1, y2);
                      const h = Math.max(8, Math.abs(y2 - y1));
                      const stroke = fvg.bias === 'bullish' ? '#22d3ee' : '#c084fc';
                      const fill = fvg.bias === 'bullish' ? 'rgba(6, 182, 212, 0.22)' : 'rgba(168, 85, 247, 0.22)';
                      return (
                        <g key={`fvg-${idx}`}>
                          <rect x={x} y={yTop} width={w} height={h} fill={fill} stroke={stroke} strokeDasharray="3 2" strokeWidth="1.3" />
                          <rect x={x + 3} y={yTop - 15} width="64" height="14" rx="3" fill="rgba(8, 12, 20, 0.85)" />
                          <text x={x + 7} y={yTop - 4} fill={stroke} fontSize="9.5" fontWeight="800" fontFamily="JetBrains Mono, monospace">
                            {fvg.bias === 'bullish' ? 'BULL FVG' : 'BEAR FVG'}
                          </text>
                        </g>
                      );
                    })}

                  {/* 4. Trendline */}
                  {layers.trend && (
                    <g>
                      <line
                        x1={pctToPxX(scanResult.trend.x1)}
                        y1={pctToPxY(scanResult.trend.y1)}
                        x2={pctToPxX(scanResult.trend.x2)}
                        y2={pctToPxY(scanResult.trend.y2)}
                        stroke={scanResult.trend.direction === 'BEARISH' ? '#fb7185' : '#38bdf8'}
                        strokeWidth="3"
                        strokeDasharray="8 4"
                      />
                    </g>
                  )}

                  {/* 5. BOS / CHoCH Structural Breaks */}
                  {layers.structure &&
                    scanResult.structureEvents.map((ev, idx) => {
                      const x1 = pctToPxX(ev.x1Pct);
                      const x2 = Math.max(x1 + 50, pctToPxX(ev.x2Pct));
                      const y = pctToPxY(ev.yPct);
                      const color = ev.bias === 'bullish' ? '#34d399' : '#fb7185';
                      return (
                        <g key={`str-${idx}`}>
                          <line x1={x1} y1={y} x2={x2} y2={y} stroke={color} strokeWidth="2" />
                          <rect x={(x1 + x2) / 2 - 34} y={y - 17} width="68" height="15" rx="4" fill={color} />
                          <text x={(x1 + x2) / 2} y={y - 6} textAnchor="middle" fill="#04101d" fontSize="9.5" fontWeight="900" fontFamily="JetBrains Mono, monospace">
                            {ev.shortTag}
                          </text>
                        </g>
                      );
                    })}

                  {/* 6. Liquidity Sweep / BAG (Break & Go) */}
                  {layers.bag &&
                    scanResult.liquidityBags.map((bag, idx) => {
                      const x1 = pctToPxX(bag.xStartPct);
                      const x2 = pctToPxX(bag.xEndPct);
                      const y = pctToPxY(bag.yPct);
                      return (
                        <g key={`bag-${idx}`}>
                          <line x1={x1} y1={y} x2={x2} y2={y} stroke="#f59e0b" strokeDasharray="3 3" strokeWidth="1.8" />
                          <rect x={x2 - 88} y={y - 16} width="84" height="15" rx="3" fill="#f59e0b" />
                          <text x={x2 - 46} y={y - 5} textAnchor="middle" fill="#0b1120" fontSize="9.5" fontWeight="900" fontFamily="JetBrains Mono, monospace">
                            {bag.type}
                          </text>
                        </g>
                      );
                    })}

                  {/* 7. Interactive Entry, Stop Loss & Target Lines */}
                  {layers.tradeLevels && (() => {
                    const xLeft = pctToPxX(scanResult.plotBounds.leftPct);
                    const xRight = pctToPxX(scanResult.plotBounds.rightPct);
                    const entryY = normToPxY(activeEntry);
                    const slY = normToPxY(activeSL);
                    const tgtY = normToPxY(activeTarget);
                    const t1Y = normToPxY(scanResult.tradePlan.targets[0]?.levelNorm ?? activeTarget);
                    const t3Y = normToPxY(scanResult.tradePlan.targets[2]?.levelNorm ?? activeTarget);
                    const badgeW = 104;
                    const badgeX = Math.min(imgDimensions.w - badgeW - 4, xRight + 2);

                    return (
                      <g>
                        <rect
                          x={xLeft}
                          y={Math.min(entryY, tgtY)}
                          width={xRight - xLeft}
                          height={Math.max(4, Math.abs(tgtY - entryY))}
                          fill="rgba(16, 185, 129, 0.10)"
                        />
                        <rect
                          x={xLeft}
                          y={Math.min(entryY, slY)}
                          width={xRight - xLeft}
                          height={Math.max(4, Math.abs(slY - entryY))}
                          fill="rgba(244, 63, 94, 0.12)"
                        />

                        <line x1={xLeft} y1={t1Y} x2={xRight} y2={t1Y} stroke="rgba(52, 211, 153, 0.65)" strokeDasharray="4 4" strokeWidth="1.2" />
                        <line x1={xLeft} y1={t3Y} x2={xRight} y2={t3Y} stroke="rgba(52, 211, 153, 0.65)" strokeDasharray="4 4" strokeWidth="1.2" />

                        <line x1={xLeft} y1={tgtY} x2={xRight} y2={tgtY} stroke="#10b981" strokeWidth="2.4" />
                        <rect x={badgeX} y={tgtY - 10} width={badgeW} height="20" rx="4" fill="#10b981" />
                        <text x={badgeX + 6} y={tgtY + 4} fill="#022c22" fontSize="10" fontWeight="900" fontFamily="JetBrains Mono, monospace">
                          TGT {formatLevel(activeTarget)}
                        </text>

                        <line x1={xLeft} y1={entryY} x2={xRight} y2={entryY} stroke="#06b6d4" strokeWidth="2.4" />
                        <rect x={badgeX} y={entryY - 10} width={badgeW} height="20" rx="4" fill="#06b6d4" />
                        <text x={badgeX + 6} y={entryY + 4} fill="#04121f" fontSize="10" fontWeight="900" fontFamily="JetBrains Mono, monospace">
                          ENTRY {formatLevel(activeEntry)}
                        </text>

                        <line x1={xLeft} y1={slY} x2={xRight} y2={slY} stroke="#f43f5e" strokeWidth="2.4" />
                        <rect x={badgeX} y={slY - 10} width={badgeW} height="20" rx="4" fill="#f43f5e" />
                        <text x={badgeX + 6} y={slY + 4} fill="#ffffff" fontSize="10" fontWeight="900" fontFamily="JetBrains Mono, monospace">
                          SL {formatLevel(activeSL)}
                        </text>
                      </g>
                    );
                  })()}
                </svg>
              </div>
            </div>

            {/* Interactive Stop Loss, Entry & Target Setter + Optional Price Calibration */}
            <div className="scanner-sl-target-panel">
              <div className="scanner-panel-header">
                <div className="scanner-panel-title">
                  <Sliders size={15} className="text-cyan" />
                  <span>Set & Adjust Entry, Stop Loss & Target on Screenshot</span>
                </div>
                <button className="btn-reset-levels" onClick={resetTradeLevels}>
                  <RotateCcw size={13} />
                  <span>Auto AI Levels</span>
                </button>
              </div>

              <div className="scanner-calibration-row">
                <div className="calib-field">
                  <label>Chart Bottom Price ({curr})</label>
                  <input
                    type="number"
                    placeholder="Optional e.g. 2400"
                    value={chartLowPrice}
                    onChange={(e) => setChartLowPrice(e.target.value)}
                  />
                </div>
                <div className="calib-field">
                  <label>Chart Top Price ({curr})</label>
                  <input
                    type="number"
                    placeholder="Optional e.g. 2550"
                    value={chartHighPrice}
                    onChange={(e) => setChartHighPrice(e.target.value)}
                  />
                </div>
                <div className="calib-rr-badge">
                  <span>Setup: <strong>{isLongSetup ? 'LONG BUY' : 'SHORT SELL'}</strong></span>
                  <span>R:R = <strong className="text-emerald">1 : {computedRR}</strong></span>
                </div>
              </div>

              <div className="scanner-sliders-grid">
                <div className="slider-card slider-entry">
                  <div className="slider-top">
                    <span>ENTRY ZONE</span>
                    <strong className="text-cyan font-mono">{formatLevel(activeEntry)}</strong>
                  </div>
                  <input
                    type="range"
                    min="2"
                    max="98"
                    step="0.5"
                    value={activeEntry}
                    onChange={(e) => setCustomEntryNorm(Number(e.target.value))}
                  />
                </div>

                <div className="slider-card slider-sl">
                  <div className="slider-top">
                    <span>STOP LOSS (RISK)</span>
                    <strong className="text-crimson font-mono">{formatLevel(activeSL)}</strong>
                  </div>
                  <input
                    type="range"
                    min="1"
                    max="99"
                    step="0.5"
                    value={activeSL}
                    onChange={(e) => setCustomSLNorm(Number(e.target.value))}
                  />
                </div>

                <div className="slider-card slider-target">
                  <div className="slider-top">
                    <span>PROFIT TARGET</span>
                    <strong className="text-emerald font-mono">{formatLevel(activeTarget)}</strong>
                  </div>
                  <input
                    type="range"
                    min="1"
                    max="99"
                    step="0.5"
                    value={activeTarget}
                    onChange={(e) => setCustomTargetNorm(Number(e.target.value))}
                  />
                </div>
              </div>
            </div>

            {/* SMC Findings Breakdown Cards */}
            <div className="scanner-smc-grid">
              <div className="smc-card">
                <div className="smc-card-head">
                  {scanResult.trend.direction === 'BEARISH' ? (
                    <TrendingDown size={15} className="text-crimson" />
                  ) : (
                    <TrendingUp size={15} className="text-emerald" />
                  )}
                  <span>TREND & MARKET STRUCTURE</span>
                </div>
                <div className="smc-val">{scanResult.trend.label}</div>
                <div className="smc-sub">
                  Detected {scanResult.candleCount} candle bins ({scanResult.detectionConfidence} vision lock)
                </div>
                <div className="smc-tags">
                  {scanResult.structureEvents.map((ev, i) => (
                    <span key={i} className={`smc-pill ${ev.bias === 'bullish' ? 'bull' : 'bear'}`}>
                      {ev.label} @ {formatLevel(ev.levelNorm)}
                    </span>
                  ))}
                </div>
              </div>

              <div className="smc-card">
                <div className="smc-card-head">
                  <Sparkles size={15} className="text-cyan" />
                  <span>FVG, ORDER BLOCKS & BAG LIQUIDITY</span>
                </div>
                <div className="smc-list">
                  {scanResult.orderBlocks.map((ob, i) => (
                    <div key={`ob-txt-${i}`} className="smc-row">
                      <CheckCircle2 size={13} className={ob.bias === 'bullish' ? 'text-emerald' : 'text-crimson'} />
                      <span>
                        <strong>{ob.label}:</strong> {formatLevel(ob.bottomNorm)} – {formatLevel(ob.topNorm)}
                      </span>
                    </div>
                  ))}
                  {scanResult.fvgs.length > 0 ? (
                    scanResult.fvgs.map((f, i) => (
                      <div key={`fvg-txt-${i}`} className="smc-row">
                        <CheckCircle2 size={13} className="text-cyan" />
                        <span>
                          <strong>{f.label}:</strong> {formatLevel(f.bottomNorm)} – {formatLevel(f.topNorm)}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="smc-row">
                      <span className="text-dim">No major unmitigated 3-candle FVG gap isolated.</span>
                    </div>
                  )}
                  {scanResult.liquidityBags.map((bag, i) => (
                    <div key={`bag-txt-${i}`} className="smc-row">
                      <Target size={13} className="text-amber" />
                      <span>
                        <strong>{bag.label}:</strong> {formatLevel(bag.levelNorm)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="smc-card">
                <div className="smc-card-head">
                  <Target size={15} className="text-amber" />
                  <span>FIBONACCI RETRACEMENT & TARGETS</span>
                </div>
                <div className="smc-list">
                  {scanResult.fibLevels
                    .filter((f) => f.ratio === 0.382 || f.ratio === 0.5 || f.ratio === 0.618 || f.ratio === 0.786)
                    .map((f) => (
                      <div key={f.ratio} className="smc-row">
                        <span className={f.isGolden ? 'text-amber font-bold' : 'text-muted'}>
                          Fib {f.label}:
                        </span>
                        <strong className="font-mono">{formatLevel(f.levelNorm)}</strong>
                      </div>
                    ))}
                </div>
                <div className="smc-targets-mini">
                  {scanResult.tradePlan.targets.map((t, i) => (
                    <span key={i} className="smc-pill bull">
                      {t.label}: {formatLevel(t.levelNorm)}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
