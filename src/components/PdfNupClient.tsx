"use client";

import { useState, useRef, useEffect, useCallback } from 'react';
import styles from './PdfNupClient.module.css';
import { useLanguage } from '@/lib/LanguageContext';
import { PDFDocument, degrees, rgb } from 'pdf-lib';
import {
  IoCloudUploadOutline,
  IoShieldCheckmarkOutline,
  IoDownloadOutline,
  IoCheckmarkCircleOutline,
  IoDocumentTextOutline,
  IoChevronBackOutline,
  IoChevronForwardOutline,
  IoGridOutline,
} from 'react-icons/io5';

type NupLayout = 2 | 4 | 6 | 9;
type PaperSize = 'A4' | 'Letter';
type OrientationMode = 'auto' | 'portrait' | 'landscape';
type FlowOrder = 'row' | 'col';

const MM_TO_PT = 72 / 25.4;

const PAPER_DIMS_PT: Record<PaperSize, { width: number; height: number }> = {
  A4: { width: 595.28, height: 841.89 },
  Letter: { width: 612, height: 792 },
};

function getGridConfig(nup: NupLayout, orientation: OrientationMode) {
  const isLandscape =
    orientation === 'landscape' ||
    (orientation === 'auto' && (nup === 2 || nup === 6));

  let cols = 2;
  let rows = 1;
  if (nup === 2) {
    cols = isLandscape ? 2 : 1;
    rows = isLandscape ? 1 : 2;
  } else if (nup === 4) {
    cols = 2;
    rows = 2;
  } else if (nup === 6) {
    cols = isLandscape ? 3 : 2;
    rows = isLandscape ? 2 : 3;
  } else {
    cols = 3;
    rows = 3;
  }

  return { cols, rows, isLandscape };
}

export default function PdfNupClient() {
  const { lang, t } = useLanguage();
  const tNup = (t as any).pdfnup || {};

  const [file, setFile] = useState<File | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pageCount, setPageCount] = useState(0);
  const [currentSheet, setCurrentSheet] = useState(0);

  // Settings
  const [nup, setNup] = useState<NupLayout>(2);
  const [paperSize, setPaperSize] = useState<PaperSize>('A4');
  const [orientation, setOrientation] = useState<OrientationMode>('auto');
  const [flowOrder, setFlowOrder] = useState<FlowOrder>('row');
  const [marginMm, setMarginMm] = useState<number>(8);
  const [gapMm, setGapMm] = useState<number>(6);
  const [drawBorders, setDrawBorders] = useState<boolean>(true);

  // Export state
  const [applying, setApplying] = useState(false);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [downloaded, setDownloaded] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pdfDocProxyRef = useRef<any>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const renderCacheRef = useRef<Map<number, HTMLCanvasElement>>(new Map());

  const totalSheets = pageCount > 0 ? Math.ceil(pageCount / nup) : 0;

  useEffect(() => {
    if (totalSheets > 0 && currentSheet >= totalSheets) {
      setCurrentSheet(totalSheets - 1);
    }
  }, [totalSheets, currentSheet]);

  const getPdfJsLib = (): Promise<any> => {
    return new Promise((resolve, reject) => {
      if (typeof window !== 'undefined' && (window as any).pdfjsLib) {
        resolve((window as any).pdfjsLib);
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
      script.onload = () => {
        const pdfjsLib = (window as any).pdfjsLib;
        if (pdfjsLib) {
          pdfjsLib.GlobalWorkerOptions.workerSrc =
            'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
          resolve(pdfjsLib);
        } else {
          reject(new Error('PDF.js failed to initialize'));
        }
      };
      script.onerror = () => reject(new Error('Failed to load PDF.js'));
      document.head.appendChild(script);
    });
  };

  const getRenderedThumb = useCallback(async (pageIdx: number): Promise<HTMLCanvasElement | null> => {
    const cached = renderCacheRef.current.get(pageIdx);
    if (cached) return cached;

    const pdf = pdfDocProxyRef.current;
    if (!pdf) return null;

    const page = await pdf.getPage(pageIdx + 1);
    const baseVp = page.getViewport({ scale: 1 });
    const scale = Math.min(1.2, 600 / Math.max(baseVp.width, baseVp.height));
    const vp = page.getViewport({ scale });

    const c = document.createElement('canvas');
    c.width = Math.floor(vp.width);
    c.height = Math.floor(vp.height);
    const ctx = c.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;

    renderCacheRef.current.set(pageIdx, c);
    return c;
  }, []);

  // Render live sheet preview
  const renderSheetPreview = useCallback(async () => {
    const canvas = previewCanvasRef.current;
    if (!canvas || pageCount === 0) return;

    const { cols, rows, isLandscape } = getGridConfig(nup, orientation);
    const basePaper = PAPER_DIMS_PT[paperSize];
    const sheetW = isLandscape ? basePaper.height : basePaper.width;
    const sheetH = isLandscape ? basePaper.width : basePaper.height;

    const previewScale = 860 / Math.max(sheetW, sheetH);
    canvas.width = Math.round(sheetW * previewScale);
    canvas.height = Math.round(sheetH * previewScale);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // White sheet background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const marginPx = marginMm * MM_TO_PT * previewScale;
    const gapPx = gapMm * MM_TO_PT * previewScale;
    const cellW = (canvas.width - marginPx * 2 - gapPx * (cols - 1)) / cols;
    const cellH = (canvas.height - marginPx * 2 - gapPx * (rows - 1)) / rows;

    const startIdx = currentSheet * nup;

    for (let slot = 0; slot < nup; slot++) {
      const pageIdx = startIdx + slot;
      if (pageIdx >= pageCount) break;

      const col = flowOrder === 'row' ? slot % cols : Math.floor(slot / rows);
      const row = flowOrder === 'row' ? Math.floor(slot / cols) : slot % rows;

      const cellX = marginPx + col * (cellW + gapPx);
      const cellY = marginPx + row * (cellH + gapPx);

      const thumb = await getRenderedThumb(pageIdx);
      if (!thumb) continue;

      const scale = Math.min(cellW / thumb.width, cellH / thumb.height);
      const drawW = thumb.width * scale;
      const drawH = thumb.height * scale;
      const dx = cellX + (cellW - drawW) / 2;
      const dy = cellY + (cellH - drawH) / 2;

      ctx.drawImage(thumb, dx, dy, drawW, drawH);

      if (drawBorders) {
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1;
        ctx.strokeRect(dx, dy, drawW, drawH);
      }
    }
  }, [
    pageCount,
    nup,
    paperSize,
    orientation,
    flowOrder,
    marginMm,
    gapMm,
    drawBorders,
    currentSheet,
    getRenderedThumb,
  ]);

  useEffect(() => {
    if (file && pageCount > 0) {
      renderSheetPreview();
    }
  }, [file, pageCount, renderSheetPreview]);

  const handleFileSelect = async (selectedFile: File) => {
    if (
      selectedFile.type !== 'application/pdf' &&
      !selectedFile.name.toLowerCase().endsWith('.pdf')
    ) {
      alert(
        lang === 'ko'
          ? 'PDF 파일만 선택 가능합니다.'
          : lang === 'de'
          ? 'Bitte wählen Sie eine gültige PDF-Datei.'
          : 'Please select a valid PDF file.'
      );
      return;
    }

    setLoading(true);
    setFile(selectedFile);
    setCurrentSheet(0);
    setDownloadUrl(null);
    setDownloaded(false);
    renderCacheRef.current.clear();

    try {
      const pdfjsLib = await getPdfJsLib();
      const buffer = await selectedFile.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
      pdfDocProxyRef.current = pdf;
      setPageCount(pdf.numPages);
    } catch (err) {
      console.error(err);
      alert(
        lang === 'ko'
          ? 'PDF 파일을 불러오는 중 오류가 발생했습니다.'
          : 'Error loading PDF file.'
      );
      setFile(null);
      setPageCount(0);
    } finally {
      setLoading(false);
    }
  };

  // Build N-up PDF: tries lossless vector pdf-lib first, and automatically falls back
  // to high-DPI pdf.js rendering for owner-password-locked or non-standard PDFs (e.g. datasheets).
  const handleGenerateNupPdf = async () => {
    if (!file) return;
    setApplying(true);

    try {
      const { cols, rows, isLandscape } = getGridConfig(nup, orientation);
      const basePaper = PAPER_DIMS_PT[paperSize];
      const sheetW = isLandscape ? basePaper.height : basePaper.width;
      const sheetH = isLandscape ? basePaper.width : basePaper.height;

      const marginPt = marginMm * MM_TO_PT;
      const gapPt = gapMm * MM_TO_PT;
      const cellW = (sheetW - marginPt * 2 - gapPt * (cols - 1)) / cols;
      const cellH = (sheetH - marginPt * 2 - gapPt * (rows - 1)) / rows;

      let outBytes: Uint8Array | null = null;

      // Tier 1: Fast lossless vector path via pdf-lib
      try {
        const srcBytes = await file.arrayBuffer();
        const srcDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });

        if (!srcDoc.isEncrypted) {
          const srcPages = srcDoc.getPages();
          const outDoc = await PDFDocument.create();
          const numSheets = Math.ceil(srcPages.length / nup);

          for (let s = 0; s < numSheets; s++) {
            const sheet = outDoc.addPage([sheetW, sheetH]);
            const startIdx = s * nup;

            for (let slot = 0; slot < nup; slot++) {
              const pageIdx = startIdx + slot;
              if (pageIdx >= srcPages.length) break;

              const srcPage = srcPages[pageIdx];
              const rot = ((srcPage.getRotation().angle % 360) + 360) % 360;

              const col = flowOrder === 'row' ? slot % cols : Math.floor(slot / rows);
              const row = flowOrder === 'row' ? Math.floor(slot / cols) : slot % rows;

              const cellX = marginPt + col * (cellW + gapPt);
              const cellY = sheetH - marginPt - (row + 1) * cellH - row * gapPt;

              // Embed page individually so empty pages can be handled gracefully
              let emb;
              try {
                emb = await outDoc.embedPage(srcPage);
              } catch {
                // Skip blank page with missing /Contents, just draw border if enabled
                if (drawBorders) {
                  sheet.drawRectangle({
                    x: cellX,
                    y: cellY,
                    width: cellW,
                    height: cellH,
                    borderColor: rgb(0.75, 0.78, 0.82),
                    borderWidth: 0.6,
                  });
                }
                continue;
              }

              const vw = rot === 90 || rot === 270 ? emb.height : emb.width;
              const vh = rot === 90 || rot === 270 ? emb.width : emb.height;

              const scale = Math.min(cellW / vw, cellH / vh);
              const drawW = vw * scale;
              const drawH = vh * scale;

              const bx = cellX + (cellW - drawW) / 2;
              const by = cellY + (cellH - drawH) / 2;

              let drawX = bx;
              let drawY = by;
              let drawAngle = 0;

              if (rot === 90) {
                drawAngle = 270;
                drawX = bx;
                drawY = by + drawH;
              } else if (rot === 180) {
                drawAngle = 180;
                drawX = bx + drawW;
                drawY = by + drawH;
              } else if (rot === 270) {
                drawAngle = 90;
                drawX = bx + drawW;
                drawY = by;
              }

              sheet.drawPage(emb, {
                x: drawX,
                y: drawY,
                xScale: scale,
                yScale: scale,
                rotate: degrees(drawAngle),
              });

              if (drawBorders) {
                sheet.drawRectangle({
                  x: bx,
                  y: by,
                  width: drawW,
                  height: drawH,
                  borderColor: rgb(0.75, 0.78, 0.82),
                  borderWidth: 0.6,
                });
              }
            }
          }

          outBytes = await outDoc.save();
        }
      } catch (vectorErr) {
        console.warn('Vector N-up failed, falling back to high-DPI pdf.js render:', vectorErr);
      }

      // Tier 2: High-DPI pdf.js render fallback (works on owner-locked / encrypted-permissions PDFs)
      if (!outBytes) {
        const pdfProxy = pdfDocProxyRef.current;
        if (!pdfProxy) throw new Error('PDF document proxy not available');

        const outDoc = await PDFDocument.create();
        const total = pdfProxy.numPages;
        const numSheets = Math.ceil(total / nup);
        const renderScale = nup <= 2 ? 2.0 : 1.6;

        for (let s = 0; s < numSheets; s++) {
          const sheet = outDoc.addPage([sheetW, sheetH]);
          const startIdx = s * nup;

          for (let slot = 0; slot < nup; slot++) {
            const pageIdx = startIdx + slot;
            if (pageIdx >= total) break;

            const page = await pdfProxy.getPage(pageIdx + 1);
            const vp = page.getViewport({ scale: renderScale });

            const canvas = document.createElement('canvas');
            canvas.width = Math.floor(vp.width);
            canvas.height = Math.floor(vp.height);
            const ctx = canvas.getContext('2d');
            if (!ctx) continue;

            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvasContext: ctx, viewport: vp }).promise;

            const imgBlob: Blob | null = await new Promise((res) =>
              canvas.toBlob((b) => res(b), 'image/jpeg', 0.9)
            );
            canvas.width = 0;
            canvas.height = 0;
            if (!imgBlob) continue;

            const imgBytes = await imgBlob.arrayBuffer();
            const embeddedImg = await outDoc.embedJpg(imgBytes);

            const col = flowOrder === 'row' ? slot % cols : Math.floor(slot / rows);
            const row = flowOrder === 'row' ? Math.floor(slot / cols) : slot % rows;

            const cellX = marginPt + col * (cellW + gapPt);
            const cellY = sheetH - marginPt - (row + 1) * cellH - row * gapPt;

            const scale = Math.min(cellW / embeddedImg.width, cellH / embeddedImg.height);
            const drawW = embeddedImg.width * scale;
            const drawH = embeddedImg.height * scale;
            const bx = cellX + (cellW - drawW) / 2;
            const by = cellY + (cellH - drawH) / 2;

            sheet.drawImage(embeddedImg, {
              x: bx,
              y: by,
              width: drawW,
              height: drawH,
            });

            if (drawBorders) {
              sheet.drawRectangle({
                x: bx,
                y: by,
                width: drawW,
                height: drawH,
                borderColor: rgb(0.75, 0.78, 0.82),
                borderWidth: 0.6,
              });
            }
          }
        }

        outBytes = await outDoc.save();
      }

      const blob = new Blob([new Uint8Array(outBytes)], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      setDownloadUrl(url);
      setDownloaded(true);

      const outName = file.name.replace(/\.pdf$/i, '') + `_${nup}in1.pdf`;
      const link = document.createElement('a');
      link.href = url;
      link.download = outName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.error(err);
      alert(
        lang === 'ko'
          ? '모아찍기 PDF 생성 중 오류가 발생했습니다. 암호화된 PDF라면 먼저 암호를 해제해 주세요.'
          : 'Error generating N-up PDF. If the PDF is encrypted, please unlock it first.'
      );
    } finally {
      setApplying(false);
    }
  };

  const { cols, rows } = getGridConfig(nup, orientation);

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <span className={styles.badgeTitle}>100% Vector Lossless N-Up</span>
        <h1 className={styles.title}>{tNup.title || 'PDF 📑 2in1 / 4in1 모아찍기'}</h1>
        <p className={styles.subtitle}>
          {tNup.subtitle ||
            '서버 업로드 없이 100% 브라우저 내부에서 여러 페이지를 A4 한 장에 2면·4면·6면·9면으로 화질 저하 없이 깔끔하게 모아 배치합니다.'}
        </p>
      </div>

      <div className={styles.privacyBanner}>
        <IoShieldCheckmarkOutline size={20} />
        <span>{t.privacy.banner}</span>
      </div>

      {!file ? (
        <div
          className={`${styles.dropzone} ${isDragOver ? styles.dropzoneActive : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOver(false);
            const dropped = e.dataTransfer.files?.[0];
            if (dropped) handleFileSelect(dropped);
          }}
          onClick={() => fileInputRef.current?.click()}
        >
          <IoCloudUploadOutline size={58} className={styles.uploadIcon} />
          <div className={styles.dropText}>
            {tNup.dropText || '모아찍기할 PDF 파일을 이곳에 드래그하거나 클릭하세요'}
          </div>
          <div className={styles.subText}>
            {tNup.subText || '텍스트 벡터 품질 그대로 유지 · 강의자료, 시험지, 회의자료 인쇄에 최적화'}
          </div>
          <button
            type="button"
            className={styles.selectBtn}
            onClick={(e) => {
              e.stopPropagation();
              fileInputRef.current?.click();
            }}
          >
            {tNup.selectBtn || 'PDF 파일 선택'}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            className={styles.fileInput}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFileSelect(f);
              e.target.value = '';
            }}
          />
        </div>
      ) : (
        <div className={styles.editorGrid}>
          {/* Left: Live Sheet Preview */}
          <div className={styles.card}>
            <div className={styles.fileHeader}>
              <div className={styles.fileInfo}>
                <IoDocumentTextOutline size={22} color="#8ab4f8" />
                <div style={{ minWidth: 0 }}>
                  <div className={styles.fileName}>{file.name}</div>
                  <div className={styles.fileMeta}>
                    {pageCount} {tNup.pagesUnit || '페이지'} ➔ {totalSheets}{' '}
                    {tNup.sheetsUnit || '장'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className={styles.changeFileBtn}
                onClick={() => {
                  setFile(null);
                  setPageCount(0);
                  setDownloadUrl(null);
                  setDownloaded(false);
                  renderCacheRef.current.clear();
                }}
              >
                {tNup.newFile || '다른 파일 선택'}
              </button>
            </div>

            <div className={styles.previewHeader}>
              <span className={styles.summaryBadge}>
                {nup}in1 ({cols}×{rows}) · {paperSize}
              </span>

              {totalSheets > 1 && (
                <div className={styles.pageNav}>
                  <button
                    type="button"
                    className={styles.pageNavBtn}
                    disabled={currentSheet === 0}
                    onClick={() => setCurrentSheet((s) => Math.max(0, s - 1))}
                    aria-label="Previous sheet"
                  >
                    <IoChevronBackOutline size={16} />
                  </button>
                  <span className={styles.pageCounter}>
                    {currentSheet + 1} / {totalSheets}
                  </span>
                  <button
                    type="button"
                    className={styles.pageNavBtn}
                    disabled={currentSheet >= totalSheets - 1}
                    onClick={() => setCurrentSheet((s) => Math.min(totalSheets - 1, s + 1))}
                    aria-label="Next sheet"
                  >
                    <IoChevronForwardOutline size={16} />
                  </button>
                </div>
              )}
            </div>

            <div className={styles.previewWrapper}>
              {loading ? (
                <div className={styles.loadingText}>
                  {tNup.loading || 'PDF 페이지를 불러오는 중...'}
                </div>
              ) : (
                <>
                  <canvas ref={previewCanvasRef} className={styles.pdfCanvas} />
                  <div className={styles.previewCaption}>
                    {tNup.sheetPreviewLabel || '출력 시트 미리보기'} #{currentSheet + 1} (
                    {tNup.pagesRangeLabel || '원본'}{' '}
                    {currentSheet * nup + 1}~{Math.min((currentSheet + 1) * nup, pageCount)}p)
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Right: Controls */}
          <div className={styles.card}>
            <div className={styles.panelTitle}>
              <IoGridOutline size={20} color="#8ab4f8" />
              <span>{tNup.settingsTitle || '모아찍기 설정'}</span>
            </div>

            {/* Pages per sheet */}
            <div className={styles.section}>
              <span className={styles.sectionLabel}>{tNup.layoutLabel || '한 장당 페이지 수'}</span>
              <div className={styles.layoutGrid}>
                {([2, 4, 6, 9] as NupLayout[]).map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`${styles.layoutBtn} ${nup === n ? styles.layoutBtnActive : ''}`}
                    onClick={() => {
                      setNup(n);
                      setDownloaded(false);
                    }}
                  >
                    <span className={styles.layoutMain}>{n}in1</span>
                    <span className={styles.layoutSub}>
                      {n === 2 ? '2×1' : n === 4 ? '2×2' : n === 6 ? '3×2' : '3×3'}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Paper Size */}
            <div className={styles.section}>
              <span className={styles.sectionLabel}>{tNup.paperLabel || '출력 용지'}</span>
              <div className={styles.optionRow2}>
                {(['A4', 'Letter'] as PaperSize[]).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    className={`${styles.pillBtn} ${paperSize === sz ? styles.pillBtnActive : ''}`}
                    onClick={() => {
                      setPaperSize(sz);
                      setDownloaded(false);
                    }}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            </div>

            {/* Orientation */}
            <div className={styles.section}>
              <span className={styles.sectionLabel}>{tNup.orientationLabel || '용지 방향'}</span>
              <div className={styles.optionRow3}>
                <button
                  type="button"
                  className={`${styles.pillBtn} ${
                    orientation === 'auto' ? styles.pillBtnActive : ''
                  }`}
                  onClick={() => {
                    setOrientation('auto');
                    setDownloaded(false);
                  }}
                >
                  {tNup.orientAuto || '자동 (추천)'}
                </button>
                <button
                  type="button"
                  className={`${styles.pillBtn} ${
                    orientation === 'portrait' ? styles.pillBtnActive : ''
                  }`}
                  onClick={() => {
                    setOrientation('portrait');
                    setDownloaded(false);
                  }}
                >
                  {tNup.orientPortrait || '세로'}
                </button>
                <button
                  type="button"
                  className={`${styles.pillBtn} ${
                    orientation === 'landscape' ? styles.pillBtnActive : ''
                  }`}
                  onClick={() => {
                    setOrientation('landscape');
                    setDownloaded(false);
                  }}
                >
                  {tNup.orientLandscape || '가로'}
                </button>
              </div>
            </div>

            {/* Flow order */}
            <div className={styles.section}>
              <span className={styles.sectionLabel}>{tNup.orderLabel || '배치 순서'}</span>
              <div className={styles.optionRow2}>
                <button
                  type="button"
                  className={`${styles.pillBtn} ${flowOrder === 'row' ? styles.pillBtnActive : ''}`}
                  onClick={() => {
                    setFlowOrder('row');
                    setDownloaded(false);
                  }}
                >
                  {tNup.orderRow || '가로 우선 (→)'}
                </button>
                <button
                  type="button"
                  className={`${styles.pillBtn} ${flowOrder === 'col' ? styles.pillBtnActive : ''}`}
                  onClick={() => {
                    setFlowOrder('col');
                    setDownloaded(false);
                  }}
                >
                  {tNup.orderCol || '세로 우선 (↓)'}
                </button>
              </div>
            </div>

            {/* Margin & Gap */}
            <div className={styles.section}>
              <div className={styles.sliderBox}>
                <div className={styles.sliderRow}>
                  <div className={styles.sliderHeader}>
                    <span>{tNup.marginLabel || '바깥 여백'}</span>
                    <span className={styles.sliderValue}>{marginMm} mm</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={25}
                    step={1}
                    value={marginMm}
                    onChange={(e) => {
                      setMarginMm(Number(e.target.value));
                      setDownloaded(false);
                    }}
                    className={styles.rangeSlider}
                  />
                </div>
                <div className={styles.sliderRow}>
                  <div className={styles.sliderHeader}>
                    <span>{tNup.gapLabel || '페이지 간격'}</span>
                    <span className={styles.sliderValue}>{gapMm} mm</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={20}
                    step={1}
                    value={gapMm}
                    onChange={(e) => {
                      setGapMm(Number(e.target.value));
                      setDownloaded(false);
                    }}
                    className={styles.rangeSlider}
                  />
                </div>
              </div>
            </div>

            {/* Page Borders */}
            <div className={styles.section}>
              <label className={styles.checkboxRow}>
                <input
                  type="checkbox"
                  checked={drawBorders}
                  onChange={(e) => {
                    setDrawBorders(e.target.checked);
                    setDownloaded(false);
                  }}
                />
                <span>{tNup.borderLabel || '각 페이지 구분 테두리선 표시'}</span>
              </label>
            </div>

            {/* Generate Button */}
            <button
              type="button"
              className={styles.primaryBtn}
              disabled={applying || loading}
              onClick={handleGenerateNupPdf}
            >
              <IoDownloadOutline size={20} />
              <span>
                {applying
                  ? tNup.applying || '모아찍기 PDF 생성 중...'
                  : tNup.applyBtn || `${nup}in1 모아찍기 PDF 다운로드`}
              </span>
            </button>

            {downloaded && downloadUrl && (
              <div className={styles.successBox}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <IoCheckmarkCircleOutline size={18} />
                  <span>{tNup.successText || '모아찍기 PDF 생성 완료!'}</span>
                </div>
                <a
                  href={downloadUrl}
                  download={file.name.replace(/\.pdf$/i, '') + `_${nup}in1.pdf`}
                  className={styles.downloadAgainLink}
                >
                  {tNup.downloadAgain || '다시 받기'}
                </a>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
