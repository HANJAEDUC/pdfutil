"use client";

import { useState, useRef, useEffect, useCallback } from 'react';
import styles from './PdfCropClient.module.css';
import { useLanguage } from '@/lib/LanguageContext';
import { PDFDocument } from 'pdf-lib';
import {
  IoCloudUploadOutline,
  IoShieldCheckmarkOutline,
  IoDownloadOutline,
  IoCheckmarkCircleOutline,
  IoDocumentTextOutline,
  IoChevronBackOutline,
  IoChevronForwardOutline,
  IoCropOutline,
  IoSparklesOutline,
  IoRefreshOutline,
} from 'react-icons/io5';

interface CropMargins {
  top: number;    // 0..1 ratio of visual height
  right: number;  // 0..1 ratio of visual width
  bottom: number; // 0..1 ratio of visual height
  left: number;   // 0..1 ratio of visual width
}

type DragMode = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e' | null;
type ApplyScope = 'all' | 'current';

const ZERO_CROP: CropMargins = { top: 0, right: 0, bottom: 0, left: 0 };
const PT_TO_MM = 25.4 / 72;
const MIN_BOX_RATIO = 0.08;

const clamp = (val: number, min: number, max: number) => Math.max(min, Math.min(max, val));

export default function PdfCropClient() {
  const { lang, t } = useLanguage();
  const tCrop = (t as any).pdfcrop || {};

  const [file, setFile] = useState<File | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(0); // 0-indexed
  const [pageSizePt, setPageSizePt] = useState({ width: 595, height: 842 });

  // Crop state
  const [applyScope, setApplyScope] = useState<ApplyScope>('all');
  const [globalCrop, setGlobalCrop] = useState<CropMargins>(ZERO_CROP);
  const [perPageCrops, setPerPageCrops] = useState<Record<number, CropMargins>>({});

  // Export state
  const [applying, setApplying] = useState(false);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [downloaded, setDownloaded] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pdfDocProxyRef = useRef<any>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const dragRef = useRef<{
    mode: DragMode;
    startX: number;
    startY: number;
    startCrop: CropMargins;
    rect: DOMRect;
  } | null>(null);

  const activeCrop: CropMargins =
    applyScope === 'all' ? globalCrop : (perPageCrops[currentPage] ?? globalCrop);

  const setActiveCrop = useCallback(
    (updater: CropMargins | ((prev: CropMargins) => CropMargins)) => {
      if (applyScope === 'all') {
        setGlobalCrop((prev) => (typeof updater === 'function' ? updater(prev) : updater));
      } else {
        setPerPageCrops((prev) => {
          const cur = prev[currentPage] ?? globalCrop;
          const next = typeof updater === 'function' ? updater(cur) : updater;
          return { ...prev, [currentPage]: next };
        });
      }
      setDownloaded(false);
    },
    [applyScope, currentPage, globalCrop]
  );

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

  const renderPage = useCallback(async (pageIndex: number) => {
    const pdf = pdfDocProxyRef.current;
    const canvas = canvasRef.current;
    if (!pdf || !canvas) return;

    const page = await pdf.getPage(pageIndex + 1);
    const baseViewport = page.getViewport({ scale: 1 });
    setPageSizePt({ width: baseViewport.width, height: baseViewport.height });

    // Render crisp preview at ~1.5x scale (capped for performance)
    const maxDim = Math.max(baseViewport.width, baseViewport.height);
    const scale = clamp(1100 / maxDim, 1.0, 2.0);
    const viewport = page.getViewport({ scale });

    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport }).promise;
  }, []);

  useEffect(() => {
    if (file && pageCount > 0) {
      renderPage(currentPage);
    }
  }, [file, pageCount, currentPage, renderPage]);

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
    setGlobalCrop(ZERO_CROP);
    setPerPageCrops({});
    setCurrentPage(0);
    setDownloadUrl(null);
    setDownloaded(false);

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

  // Pointer drag handlers for interactive crop box
  const startDrag = (mode: DragMode, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const stage = stageRef.current;
    if (!stage) return;

    const rect = stage.getBoundingClientRect();
    dragRef.current = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      startCrop: { ...activeCrop },
      rect,
    };

    const handleMove = (ev: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || !drag.mode) return;
      const dx = (ev.clientX - drag.startX) / drag.rect.width;
      const dy = (ev.clientY - drag.startY) / drag.rect.height;
      const s = drag.startCrop;
      let { top, right, bottom, left } = s;

      if (drag.mode === 'move') {
        const boxW = 1 - s.left - s.right;
        const boxH = 1 - s.top - s.bottom;
        const nextLeft = clamp(s.left + dx, 0, 1 - boxW);
        const nextTop = clamp(s.top + dy, 0, 1 - boxH);
        left = nextLeft;
        right = 1 - nextLeft - boxW;
        top = nextTop;
        bottom = 1 - nextTop - boxH;
      } else {
        if (drag.mode.includes('n')) {
          top = clamp(s.top + dy, 0, 1 - s.bottom - MIN_BOX_RATIO);
        }
        if (drag.mode.includes('s')) {
          bottom = clamp(s.bottom - dy, 0, 1 - s.top - MIN_BOX_RATIO);
        }
        if (drag.mode.includes('w')) {
          left = clamp(s.left + dx, 0, 1 - s.right - MIN_BOX_RATIO);
        }
        if (drag.mode.includes('e')) {
          right = clamp(s.right - dx, 0, 1 - s.left - MIN_BOX_RATIO);
        }
      }

      setActiveCrop({ top, right, bottom, left });
    };

    const handleUp = () => {
      dragRef.current = null;
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  // Auto-detect white margins on current rendered page
  const handleAutoDetectMargins = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { width, height } = canvas;
    const imgData = ctx.getImageData(0, 0, width, height).data;
    const threshold = 246; // pixels darker than RGB(246,246,246) count as content

    const isContentPixel = (x: number, y: number) => {
      const idx = (y * width + x) * 4;
      return imgData[idx] < threshold || imgData[idx + 1] < threshold || imgData[idx + 2] < threshold;
    };

    let minX = width;
    let maxX = 0;
    let minY = height;
    let maxY = 0;

    // Sample every 2 pixels for fast detection
    const step = 2;
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        if (isContentPixel(x, y)) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (minX >= maxX || minY >= maxY) {
      // Blank page fallback
      setActiveCrop(ZERO_CROP);
      return;
    }

    // Add a small 1.2% breathing padding around detected content
    const padX = Math.round(width * 0.012);
    const padY = Math.round(height * 0.012);

    const left = clamp((minX - padX) / width, 0, 0.45);
    const right = clamp((width - (maxX + padX)) / width, 0, 0.45);
    const top = clamp((minY - padY) / height, 0, 0.45);
    const bottom = clamp((height - (maxY + padY)) / height, 0, 0.45);

    if (1 - left - right < MIN_BOX_RATIO || 1 - top - bottom < MIN_BOX_RATIO) {
      setActiveCrop(ZERO_CROP);
      return;
    }

    setActiveCrop({ top, right, bottom, left });
  };

  const handleResetCrop = () => {
    if (applyScope === 'all') {
      setGlobalCrop(ZERO_CROP);
      setPerPageCrops({});
    } else {
      setActiveCrop(ZERO_CROP);
    }
  };

  // Convert between mm and ratio for current page
  const pageWidthMm = pageSizePt.width * PT_TO_MM;
  const pageHeightMm = pageSizePt.height * PT_TO_MM;

  const setMarginMm = (side: keyof CropMargins, mmValue: number) => {
    const safeMm = isNaN(mmValue) ? 0 : Math.max(0, mmValue);
    setActiveCrop((prev) => {
      if (side === 'left') {
        const ratio = clamp(safeMm / pageWidthMm, 0, 1 - prev.right - MIN_BOX_RATIO);
        return { ...prev, left: ratio };
      }
      if (side === 'right') {
        const ratio = clamp(safeMm / pageWidthMm, 0, 1 - prev.left - MIN_BOX_RATIO);
        return { ...prev, right: ratio };
      }
      if (side === 'top') {
        const ratio = clamp(safeMm / pageHeightMm, 0, 1 - prev.bottom - MIN_BOX_RATIO);
        return { ...prev, top: ratio };
      }
      const ratio = clamp(safeMm / pageHeightMm, 0, 1 - prev.top - MIN_BOX_RATIO);
      return { ...prev, bottom: ratio };
    });
  };

  // Apply crop to PDF: fast vector pdf-lib first, automatic high-DPI pdf.js fallback
  // for owner-password-locked or non-standard PDFs (e.g. datasheets).
  const handleApplyCrop = async () => {
    if (!file) return;
    setApplying(true);

    try {
      let pdfBytes: Uint8Array | null = null;

      // Tier 1: Fast lossless vector crop via pdf-lib
      try {
        const arrayBuffer = await file.arrayBuffer();
        const pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });

        if (!pdfDoc.isEncrypted) {
          const pdfPages = pdfDoc.getPages();

          pdfPages.forEach((pdfPage, idx) => {
            const crop =
              applyScope === 'all'
                ? globalCrop
                : perPageCrops[idx] ?? (idx === currentPage ? activeCrop : ZERO_CROP);

            if (crop.top === 0 && crop.right === 0 && crop.bottom === 0 && crop.left === 0) {
              return;
            }

            const box = pdfPage.getCropBox();
            const rot = ((pdfPage.getRotation().angle % 360) + 360) % 360;

            let trimLeft = 0;
            let trimRight = 0;
            let trimTop = 0;
            let trimBottom = 0;

            if (rot === 90) {
              trimLeft = crop.top * box.width;
              trimRight = crop.bottom * box.width;
              trimTop = crop.right * box.height;
              trimBottom = crop.left * box.height;
            } else if (rot === 180) {
              trimLeft = crop.right * box.width;
              trimRight = crop.left * box.width;
              trimTop = crop.bottom * box.height;
              trimBottom = crop.top * box.height;
            } else if (rot === 270) {
              trimLeft = crop.bottom * box.width;
              trimRight = crop.top * box.width;
              trimTop = crop.left * box.height;
              trimBottom = crop.right * box.height;
            } else {
              trimLeft = crop.left * box.width;
              trimRight = crop.right * box.width;
              trimTop = crop.top * box.height;
              trimBottom = crop.bottom * box.height;
            }

            const newX = box.x + trimLeft;
            const newY = box.y + trimBottom;
            const newW = Math.max(10, box.width - trimLeft - trimRight);
            const newH = Math.max(10, box.height - trimTop - trimBottom);

            pdfPage.setCropBox(newX, newY, newW, newH);
            pdfPage.setMediaBox(newX, newY, newW, newH);
          });

          pdfBytes = await pdfDoc.save();
        }
      } catch (vectorErr) {
        console.warn('Vector crop failed, falling back to high-DPI pdf.js render:', vectorErr);
      }

      // Tier 2: High-DPI pdf.js render fallback for owner-locked PDFs
      if (!pdfBytes) {
        const pdfProxy = pdfDocProxyRef.current;
        if (!pdfProxy) throw new Error('PDF document proxy not available');

        const outDoc = await PDFDocument.create();
        const total = pdfProxy.numPages;

        for (let idx = 0; idx < total; idx++) {
          const crop =
            applyScope === 'all'
              ? globalCrop
              : perPageCrops[idx] ?? (idx === currentPage ? activeCrop : ZERO_CROP);

          const page = await pdfProxy.getPage(idx + 1);
          const baseVp = page.getViewport({ scale: 1 });
          const renderScale = 2.0;
          const vp = page.getViewport({ scale: renderScale });

          const fullCanvas = document.createElement('canvas');
          fullCanvas.width = Math.floor(vp.width);
          fullCanvas.height = Math.floor(vp.height);
          const fullCtx = fullCanvas.getContext('2d');
          if (!fullCtx) continue;

          fullCtx.fillStyle = '#ffffff';
          fullCtx.fillRect(0, 0, fullCanvas.width, fullCanvas.height);
          await page.render({ canvasContext: fullCtx, viewport: vp }).promise;

          const sx = Math.round(crop.left * fullCanvas.width);
          const sy = Math.round(crop.top * fullCanvas.height);
          const sw = Math.max(10, Math.round((1 - crop.left - crop.right) * fullCanvas.width));
          const sh = Math.max(10, Math.round((1 - crop.top - crop.bottom) * fullCanvas.height));

          const cropCanvas = document.createElement('canvas');
          cropCanvas.width = sw;
          cropCanvas.height = sh;
          const cropCtx = cropCanvas.getContext('2d');
          if (cropCtx) {
            cropCtx.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
          }

          fullCanvas.width = 0;
          fullCanvas.height = 0;

          const imgBlob: Blob | null = await new Promise((res) =>
            cropCanvas.toBlob((b) => res(b), 'image/jpeg', 0.92)
          );
          cropCanvas.width = 0;
          cropCanvas.height = 0;
          if (!imgBlob) continue;

          const imgBytes = await imgBlob.arrayBuffer();
          const embeddedImg = await outDoc.embedJpg(imgBytes);
          const outW = Math.max(10, baseVp.width * (1 - crop.left - crop.right));
          const outH = Math.max(10, baseVp.height * (1 - crop.top - crop.bottom));
          const newPage = outDoc.addPage([outW, outH]);
          newPage.drawImage(embeddedImg, { x: 0, y: 0, width: outW, height: outH });
        }

        pdfBytes = await outDoc.save();
      }

      const blob = new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      setDownloadUrl(url);
      setDownloaded(true);

      const outName = file.name.replace(/\.pdf$/i, '') + '_cropped.pdf';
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
          ? 'PDF 자르기 처리 중 오류가 발생했습니다. 암호화된 PDF라면 먼저 암호를 해제해 주세요.'
          : 'Error cropping PDF. If the PDF is encrypted, please unlock it first.'
      );
    } finally {
      setApplying(false);
    }
  };

  const croppedWidthMm = Math.round(pageWidthMm * (1 - activeCrop.left - activeCrop.right));
  const croppedHeightMm = Math.round(pageHeightMm * (1 - activeCrop.top - activeCrop.bottom));

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <span className={styles.badgeTitle}>100% Client-Side PDF Crop</span>
        <h1 className={styles.title}>{tCrop.title || 'PDF ✂️ 여백 자르기'}</h1>
        <p className={styles.subtitle}>
          {tCrop.subtitle ||
            '서버 업로드 없이 100% 브라우저 내부에서 스캔본·강의자료 PDF의 불필요한 여백을 드래그하거나 자동 감지해 깔끔하게 잘라냅니다.'}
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
            {tCrop.dropText || '여백을 자를 PDF 파일을 이곳에 드래그하거나 클릭하세요'}
          </div>
          <div className={styles.subText}>
            {tCrop.subText || '드래그 영역 지정, mm 정밀 조절, 자동 흰 여백 감지를 지원합니다.'}
          </div>
          <button
            type="button"
            className={styles.selectBtn}
            onClick={(e) => {
              e.stopPropagation();
              fileInputRef.current?.click();
            }}
          >
            {tCrop.selectBtn || 'PDF 파일 선택'}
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
          {/* Left: Interactive Preview */}
          <div className={styles.card}>
            <div className={styles.fileHeader}>
              <div className={styles.fileInfo}>
                <IoDocumentTextOutline size={22} color="#8ab4f8" />
                <div style={{ minWidth: 0 }}>
                  <div className={styles.fileName}>{file.name}</div>
                  <div className={styles.fileMeta}>
                    {pageCount} {tCrop.pagesUnit || '페이지'} · {Math.round(pageWidthMm)} ×{' '}
                    {Math.round(pageHeightMm)} mm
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
                }}
              >
                {tCrop.newFile || '다른 파일 선택'}
              </button>
            </div>

            <div className={styles.previewHeader}>
              <span className={styles.hintText}>
                {tCrop.dragHint || '파란 테두리나 모서리를 드래그해 자를 영역을 지정하세요'}
              </span>
              {pageCount > 1 && (
                <div className={styles.pageNav}>
                  <button
                    type="button"
                    className={styles.pageNavBtn}
                    disabled={currentPage === 0}
                    onClick={() => setCurrentPage((p) => Math.max(0, p - 1))}
                    aria-label="Previous page"
                  >
                    <IoChevronBackOutline size={16} />
                  </button>
                  <span className={styles.pageCounter}>
                    {currentPage + 1} / {pageCount}
                  </span>
                  <button
                    type="button"
                    className={styles.pageNavBtn}
                    disabled={currentPage >= pageCount - 1}
                    onClick={() => setCurrentPage((p) => Math.min(pageCount - 1, p + 1))}
                    aria-label="Next page"
                  >
                    <IoChevronForwardOutline size={16} />
                  </button>
                </div>
              )}
            </div>

            <div className={styles.previewWrapper}>
              {loading ? (
                <div className={styles.loadingText}>
                  {tCrop.loading || 'PDF 페이지를 불러오는 중...'}
                </div>
              ) : (
                <>
                  <div className={styles.canvasStage} ref={stageRef}>
                    <canvas ref={canvasRef} className={styles.pdfCanvas} />

                    {/* Dimmed outside regions + interactive crop frame */}
                    <div className={styles.cropOverlay}>
                      {/* Top shade */}
                      <div
                        className={styles.shade}
                        style={{
                          top: 0,
                          left: 0,
                          right: 0,
                          height: `${activeCrop.top * 100}%`,
                        }}
                      />
                      {/* Bottom shade */}
                      <div
                        className={styles.shade}
                        style={{
                          bottom: 0,
                          left: 0,
                          right: 0,
                          height: `${activeCrop.bottom * 100}%`,
                        }}
                      />
                      {/* Left shade */}
                      <div
                        className={styles.shade}
                        style={{
                          top: `${activeCrop.top * 100}%`,
                          bottom: `${activeCrop.bottom * 100}%`,
                          left: 0,
                          width: `${activeCrop.left * 100}%`,
                        }}
                      />
                      {/* Right shade */}
                      <div
                        className={styles.shade}
                        style={{
                          top: `${activeCrop.top * 100}%`,
                          bottom: `${activeCrop.bottom * 100}%`,
                          right: 0,
                          width: `${activeCrop.right * 100}%`,
                        }}
                      />

                      {/* Draggable Crop Box */}
                      <div
                        className={styles.cropBox}
                        style={{
                          top: `${activeCrop.top * 100}%`,
                          right: `${activeCrop.right * 100}%`,
                          bottom: `${activeCrop.bottom * 100}%`,
                          left: `${activeCrop.left * 100}%`,
                        }}
                        onPointerDown={(e) => startDrag('move', e)}
                      >
                        <div className={styles.gridLineH1} />
                        <div className={styles.gridLineH2} />
                        <div className={styles.gridLineV1} />
                        <div className={styles.gridLineV2} />

                        <div
                          className={`${styles.handle} ${styles.handleNW}`}
                          onPointerDown={(e) => startDrag('nw', e)}
                        />
                        <div
                          className={`${styles.handle} ${styles.handleNE}`}
                          onPointerDown={(e) => startDrag('ne', e)}
                        />
                        <div
                          className={`${styles.handle} ${styles.handleSW}`}
                          onPointerDown={(e) => startDrag('sw', e)}
                        />
                        <div
                          className={`${styles.handle} ${styles.handleSE}`}
                          onPointerDown={(e) => startDrag('se', e)}
                        />
                        <div
                          className={`${styles.handle} ${styles.handleN}`}
                          onPointerDown={(e) => startDrag('n', e)}
                        />
                        <div
                          className={`${styles.handle} ${styles.handleS}`}
                          onPointerDown={(e) => startDrag('s', e)}
                        />
                        <div
                          className={`${styles.handle} ${styles.handleW}`}
                          onPointerDown={(e) => startDrag('w', e)}
                        />
                        <div
                          className={`${styles.handle} ${styles.handleE}`}
                          onPointerDown={(e) => startDrag('e', e)}
                        />
                      </div>
                    </div>
                  </div>

                  <div className={styles.dimensionTag}>
                    {tCrop.resultSizeLabel || '자른 후 크기'}: {croppedWidthMm} × {croppedHeightMm}{' '}
                    mm
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Right: Controls */}
          <div className={styles.card}>
            <div className={styles.panelTitle}>
              <IoCropOutline size={20} color="#8ab4f8" />
              <span>{tCrop.settingsTitle || '여백 자르기 설정'}</span>
            </div>

            {/* Auto-detect & Reset */}
            <div className={styles.section}>
              <div className={styles.quickActions}>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={handleAutoDetectMargins}
                >
                  <IoSparklesOutline size={16} />
                  <span>{tCrop.autoDetect || '자동 여백 감지'}</span>
                </button>
                <button
                  type="button"
                  className={`${styles.secondaryBtn} ${styles.resetBtn}`}
                  onClick={handleResetCrop}
                >
                  <IoRefreshOutline size={16} />
                  <span>{tCrop.reset || '초기화'}</span>
                </button>
              </div>
            </div>

            {/* Apply Scope */}
            <div className={styles.section}>
              <span className={styles.sectionLabel}>{tCrop.scopeLabel || '적용 범위'}</span>
              <div className={styles.scopeToggle}>
                <button
                  type="button"
                  className={`${styles.scopeBtn} ${
                    applyScope === 'all' ? styles.scopeBtnActive : ''
                  }`}
                  onClick={() => setApplyScope('all')}
                >
                  {tCrop.scopeAll || '전체 페이지 일괄'}
                </button>
                <button
                  type="button"
                  className={`${styles.scopeBtn} ${
                    applyScope === 'current' ? styles.scopeBtnActive : ''
                  }`}
                  onClick={() => setApplyScope('current')}
                >
                  {tCrop.scopeCurrent || '페이지별 개별 지정'}
                </button>
              </div>
            </div>

            {/* Numeric mm controls */}
            <div className={styles.section}>
              <span className={styles.sectionLabel}>
                {tCrop.marginsLabel || '잘라낼 여백 (mm)'}
              </span>
              <div className={styles.marginGrid}>
                {(
                  [
                    { key: 'top', label: tCrop.top || '위쪽 (Top)', max: pageHeightMm * 0.45 },
                    { key: 'bottom', label: tCrop.bottom || '아래쪽 (Bottom)', max: pageHeightMm * 0.45 },
                    { key: 'left', label: tCrop.left || '왼쪽 (Left)', max: pageWidthMm * 0.45 },
                    { key: 'right', label: tCrop.right || '오른쪽 (Right)', max: pageWidthMm * 0.45 },
                  ] as const
                ).map(({ key, label, max }) => {
                  const totalMm = key === 'left' || key === 'right' ? pageWidthMm : pageHeightMm;
                  const valMm = Math.round(activeCrop[key] * totalMm * 10) / 10;
                  return (
                    <div key={key} className={styles.marginField}>
                      <div className={styles.marginFieldTop}>
                        <span className={styles.marginFieldLabel}>{label}</span>
                        <div className={styles.marginInputWrap}>
                          <input
                            type="number"
                            min={0}
                            max={Math.round(max)}
                            step={1}
                            value={valMm}
                            onChange={(e) => setMarginMm(key, parseFloat(e.target.value))}
                            className={styles.marginInput}
                          />
                          <span className={styles.unitLabel}>mm</span>
                        </div>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={Math.round(max)}
                        step={0.5}
                        value={valMm}
                        onChange={(e) => setMarginMm(key, parseFloat(e.target.value))}
                        className={styles.rangeSlider}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Apply & Download */}
            <button
              type="button"
              className={styles.primaryBtn}
              disabled={applying || loading}
              onClick={handleApplyCrop}
            >
              <IoDownloadOutline size={20} />
              <span>
                {applying
                  ? tCrop.applying || 'PDF 여백 자르는 중...'
                  : tCrop.applyBtn || '여백 자르고 PDF 다운로드'}
              </span>
            </button>

            {downloaded && downloadUrl && (
              <div className={styles.successBox}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <IoCheckmarkCircleOutline size={18} />
                  <span>{tCrop.successText || '여백 자르기가 완료되었습니다!'}</span>
                </div>
                <a
                  href={downloadUrl}
                  download={file.name.replace(/\.pdf$/i, '') + '_cropped.pdf'}
                  className={styles.downloadAgainLink}
                >
                  {tCrop.downloadAgain || '다시 받기'}
                </a>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
