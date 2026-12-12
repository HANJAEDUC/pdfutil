"use client";

import { useState, useRef, useEffect, useCallback } from 'react';
import styles from './PdfRedactClient.module.css';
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
  IoEyeOffOutline,
  IoSparklesOutline,
  IoArrowUndoOutline,
  IoTrashOutline,
  IoAddOutline,
  IoRemoveOutline,
} from 'react-icons/io5';

type MaskStyle = 'black' | 'white' | 'mosaic';

interface MaskRect {
  id: string;
  x: number; // 0..1 normalized
  y: number; // 0..1 normalized
  w: number; // 0..1 normalized
  h: number; // 0..1 normalized
  style: MaskStyle;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

// Regex patterns for automatic sensitive data detection
const SENSITIVE_PATTERNS = [
  /\b\d{6}[-\s]?[1-4]\d{6}\b/g,                              // Korean RRN (주민등록번호)
  /\b01[016789][-\s]?\d{3,4}[-\s]?\d{4}\b/g,                  // Korean mobile phone
  /\b0\d{1,2}[-\s]?\d{3,4}[-\s]?\d{4}\b/g,                    // Korean landline
  /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g,      // Email
  /\b\d{4}[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d{4}\b/g,              // Credit card
];

/**
 * Burns a pixelate mosaic effect directly into a canvas region.
 */
function applyMosaicToCanvas(
  ctx: CanvasRenderingContext2D,
  rx: number,
  ry: number,
  rw: number,
  rh: number
) {
  const x = Math.max(0, Math.floor(rx));
  const y = Math.max(0, Math.floor(ry));
  const w = Math.min(ctx.canvas.width - x, Math.ceil(rw));
  const h = Math.min(ctx.canvas.height - y, Math.ceil(rh));
  if (w <= 0 || h <= 0) return;

  const blockSize = Math.max(6, Math.min(12, Math.round(Math.min(w, h) / 6)));
  const imgData = ctx.getImageData(x, y, w, h);
  const data = imgData.data;

  for (let by = 0; by < h; by += blockSize) {
    for (let bx = 0; bx < w; bx += blockSize) {
      let r = 0;
      let g = 0;
      let b = 0;
      let count = 0;

      for (let py = by; py < Math.min(by + blockSize, h); py++) {
        for (let px = bx; px < Math.min(bx + blockSize, w); px++) {
          const idx = (py * w + px) * 4;
          r += data[idx];
          g += data[idx + 1];
          b += data[idx + 2];
          count++;
        }
      }

      if (count === 0) continue;
      // Softly lighten averaged mosaic block toward white for a cleaner, gentler look
      const ar = Math.round((r / count) * 0.72 + 255 * 0.28);
      const ag = Math.round((g / count) * 0.72 + 255 * 0.28);
      const ab = Math.round((b / count) * 0.72 + 255 * 0.28);

      for (let py = by; py < Math.min(by + blockSize, h); py++) {
        for (let px = bx; px < Math.min(bx + blockSize, w); px++) {
          const idx = (py * w + px) * 4;
          data[idx] = ar;
          data[idx + 1] = ag;
          data[idx + 2] = ab;
        }
      }
    }
  }

  ctx.putImageData(imgData, x, y);
}

export default function PdfRedactClient() {
  const { lang, t } = useLanguage();
  const tRed = (t as any).pdfredact || {};

  const [file, setFile] = useState<File | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(0);

  // Masking & zoom state
  const [maskStyle, setMaskStyle] = useState<MaskStyle>('black');
  const [masksByPage, setMasksByPage] = useState<Record<number, MaskRect[]>>({});
  const [selectedMaskId, setSelectedMaskId] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(1.0);
  const [baseStageSize, setBaseStageSize] = useState<{ width: number; height: number }>({
    width: 560,
    height: 790,
  });
  const [draftRect, setDraftRect] = useState<{ x: number; y: number; w: number; h: number } | null>(
    null
  );
  const [detectMessage, setDetectMessage] = useState<string | null>(null);

  // Export state
  const [applying, setApplying] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [downloaded, setDownloaded] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pdfDocProxyRef = useRef<any>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const currentMasks = masksByPage[currentPage] || [];
  const totalMaskCount = Object.values(masksByPage).reduce((sum, list) => sum + list.length, 0);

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

  const renderPage = useCallback(async (pageIndex: number, zoomLevel: number) => {
    const pdf = pdfDocProxyRef.current;
    const canvas = canvasRef.current;
    if (!pdf || !canvas) return;

    const page = await pdf.getPage(pageIndex + 1);
    const baseVp = page.getViewport({ scale: 1 });

    // Compute clean 100% display size (~600px max width/height)
    const fitScale = Math.min(620 / baseVp.width, 620 / baseVp.height);
    setBaseStageSize({
      width: Math.round(baseVp.width * fitScale),
      height: Math.round(baseVp.height * fitScale),
    });

    // Render crisp high-DPI canvas matching zoom level so zoomed text stays razor-sharp
    const maxDim = Math.max(baseVp.width, baseVp.height);
    const renderScale = clamp((1100 * Math.max(1, zoomLevel)) / maxDim, 1.2, 3.0);
    const vp = page.getViewport({ scale: renderScale });

    canvas.width = Math.floor(vp.width);
    canvas.height = Math.floor(vp.height);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport: vp }).promise;
  }, []);

  useEffect(() => {
    if (file && pageCount > 0) {
      renderPage(currentPage, zoom);
    }
  }, [file, pageCount, currentPage, zoom, renderPage]);

  useEffect(() => {
    setSelectedMaskId(null);
    setDetectMessage(null);
  }, [currentPage]);

  // Keyboard shortcuts: Escape fixes (deselects) active box; Delete removes it
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!selectedMaskId) return;
      if (e.key === 'Escape') {
        setSelectedMaskId(null);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        setMasksByPage((prev) => ({
          ...prev,
          [currentPage]: (prev[currentPage] || []).filter((m) => m.id !== selectedMaskId),
        }));
        setSelectedMaskId(null);
        setDownloaded(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedMaskId, currentPage]);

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
    setMasksByPage({});
    setCurrentPage(0);
    setDownloadUrl(null);
    setDownloaded(false);
    setDetectMessage(null);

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

  // Draw new redaction rectangle on stage (or simple click fixes/deselects current mask)
  const handleStagePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const stage = stageRef.current;
    if (!stage) return;

    // Clicking anywhere outside the currently selected mask immediately fixes (deselects) it
    setSelectedMaskId(null);

    const rect = stage.getBoundingClientRect();
    const startX = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    const startY = clamp((e.clientY - rect.top) / rect.height, 0, 1);

    setDraftRect({ x: startX, y: startY, w: 0, h: 0 });

    const onMove = (ev: PointerEvent) => {
      const curX = clamp((ev.clientX - rect.left) / rect.width, 0, 1);
      const curY = clamp((ev.clientY - rect.top) / rect.height, 0, 1);
      setDraftRect({
        x: Math.min(startX, curX),
        y: Math.min(startY, curY),
        w: Math.abs(curX - startX),
        h: Math.abs(curY - startY),
      });
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);

      const curX = clamp((ev.clientX - rect.left) / rect.width, 0, 1);
      const curY = clamp((ev.clientY - rect.top) / rect.height, 0, 1);
      const w = Math.abs(curX - startX);
      const h = Math.abs(curY - startY);

      setDraftRect(null);

      // Ignore tiny accidental clicks
      if (w < 0.012 || h < 0.008) return;

      const newMask: MaskRect = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        x: Math.min(startX, curX),
        y: Math.min(startY, curY),
        w,
        h,
        style: maskStyle,
      };

      setMasksByPage((prev) => ({
        ...prev,
        [currentPage]: [...(prev[currentPage] || []), newMask],
      }));
      setSelectedMaskId(newMask.id);
      setDownloaded(false);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Click a fixed mask to enter edit mode; drag an active mask to reposition
  const handleMaskPointerDown = (mask: MaskRect, e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const wasSelected = selectedMaskId === mask.id;
    setSelectedMaskId(mask.id);
    setMaskStyle(mask.style);

    // If it was fixed, first click enters edit mode without accidentally shifting position
    if (!wasSelected) return;

    const stage = stageRef.current;
    if (!stage) return;

    const rect = stage.getBoundingClientRect();
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const origX = mask.x;
    const origY = mask.y;

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startClientX) / rect.width;
      const dy = (ev.clientY - startClientY) / rect.height;
      const nextX = clamp(origX + dx, 0, 1 - mask.w);
      const nextY = clamp(origY + dy, 0, 1 - mask.h);

      setMasksByPage((prev) => ({
        ...prev,
        [currentPage]: (prev[currentPage] || []).map((m) =>
          m.id === mask.id ? { ...m, x: nextX, y: nextY } : m
        ),
      }));
      setDownloaded(false);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Resize existing mask box from corners or edges
  const handleResizePointerDown = (
    mask: MaskRect,
    dir: 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e',
    e: React.PointerEvent
  ) => {
    e.stopPropagation();
    e.preventDefault();
    setSelectedMaskId(mask.id);
    const stage = stageRef.current;
    if (!stage) return;

    const rect = stage.getBoundingClientRect();
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const orig = { ...mask };
    const minW = 0.015;
    const minH = 0.01;

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startClientX) / rect.width;
      const dy = (ev.clientY - startClientY) / rect.height;

      let left = orig.x;
      let right = orig.x + orig.w;
      let top = orig.y;
      let bottom = orig.y + orig.h;

      if (dir.includes('w')) left = clamp(orig.x + dx, 0, right - minW);
      if (dir.includes('e')) right = clamp(orig.x + orig.w + dx, left + minW, 1);
      if (dir.includes('n')) top = clamp(orig.y + dy, 0, bottom - minH);
      if (dir.includes('s')) bottom = clamp(orig.y + orig.h + dy, top + minH, 1);

      setMasksByPage((prev) => ({
        ...prev,
        [currentPage]: (prev[currentPage] || []).map((m) =>
          m.id === mask.id ? { ...m, x: left, y: top, w: right - left, h: bottom - top } : m
        ),
      }));
      setDownloaded(false);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleStyleSelect = (nextStyle: MaskStyle) => {
    setMaskStyle(nextStyle);
    if (selectedMaskId) {
      setMasksByPage((prev) => ({
        ...prev,
        [currentPage]: (prev[currentPage] || []).map((m) =>
          m.id === selectedMaskId ? { ...m, style: nextStyle } : m
        ),
      }));
      setDownloaded(false);
    }
  };

  const handleDeleteMask = (maskId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setMasksByPage((prev) => ({
      ...prev,
      [currentPage]: (prev[currentPage] || []).filter((m) => m.id !== maskId),
    }));
    setDownloaded(false);
  };

  const handleUndoPage = () => {
    setMasksByPage((prev) => {
      const list = prev[currentPage] || [];
      if (list.length === 0) return prev;
      return { ...prev, [currentPage]: list.slice(0, -1) };
    });
    setDownloaded(false);
  };

  const handleClearPage = () => {
    setMasksByPage((prev) => ({ ...prev, [currentPage]: [] }));
    setDownloaded(false);
  };

  // Auto-detect sensitive patterns on current page using pdf.js text content
  const handleAutoDetectSensitive = async () => {
    const pdf = pdfDocProxyRef.current;
    if (!pdf) return;

    try {
      const page = await pdf.getPage(currentPage + 1);
      const vp = page.getViewport({ scale: 1 });
      const textContent = await page.getTextContent();

      const detected: MaskRect[] = [];

      for (const item of textContent.items as any[]) {
        const str: string = item.str || '';
        if (!str.trim()) continue;

        const hasSensitive = SENSITIVE_PATTERNS.some((regex) => {
          regex.lastIndex = 0;
          return regex.test(str);
        });

        if (hasSensitive && Array.isArray(item.transform)) {
          // Convert PDF text item coordinates to normalized viewport coordinates
          const pdfjsLib = (window as any).pdfjsLib;
          const tx = pdfjsLib.Util.transform(vp.transform, item.transform);
          const fontHeight = Math.hypot(tx[2], tx[3]) || 12;
          const itemWidth = (item.width || str.length * fontHeight * 0.55) * vp.scale;

          const x = clamp((tx[4] - 2) / vp.width, 0, 0.98);
          const y = clamp((tx[5] - fontHeight * 0.95) / vp.height, 0, 0.98);
          const w = clamp((itemWidth + 6) / vp.width, 0.02, 1 - x);
          const h = clamp((fontHeight * 1.25) / vp.height, 0.015, 1 - y);

          detected.push({
            id: `auto-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            x,
            y,
            w,
            h,
            style: maskStyle,
          });
        }
      }

      if (detected.length === 0) {
        setDetectMessage(
          tRed.detectNone ||
            '현재 페이지에서 자동 탐지된 텍스트 패턴이 없습니다. 직접 드래그해 가려주세요.'
        );
      } else {
        setMasksByPage((prev) => ({
          ...prev,
          [currentPage]: [...(prev[currentPage] || []), ...detected],
        }));
        setDetectMessage(
          (tRed.detectFound || '{count}개의 민감정보 후보를 찾아 마스킹했습니다.').replace(
            '{count}',
            String(detected.length)
          )
        );
        setDownloaded(false);
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Permanently burn masks into high-DPI flattened PDF (underlying text 100% destroyed)
  const handleApplyPermanentRedaction = async () => {
    const pdfProxy = pdfDocProxyRef.current;
    if (!file || !pdfProxy) return;

    if (totalMaskCount === 0) {
      alert(
        lang === 'ko'
          ? '가릴 영역을 하나 이상 드래그해 지정해 주세요.'
          : 'Please draw at least one redaction box first.'
      );
      return;
    }

    setApplying(true);
    setProgress({ current: 0, total: pageCount });

    try {
      const outPdf = await PDFDocument.create();
      // Strip metadata for privacy
      outPdf.setTitle('');
      outPdf.setAuthor('');
      outPdf.setSubject('');
      outPdf.setCreator('');
      outPdf.setProducer('');

      const renderScale = 2.0;

      for (let i = 0; i < pageCount; i++) {
        const page = await pdfProxy.getPage(i + 1);
        const baseVp = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: renderScale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(vp.width);
        canvas.height = Math.floor(vp.height);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });

        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport: vp }).promise;

          const pageMasks = masksByPage[i] || [];
          for (const m of pageMasks) {
            const rx = m.x * canvas.width;
            const ry = m.y * canvas.height;
            const rw = m.w * canvas.width;
            const rh = m.h * canvas.height;

            if (m.style === 'black') {
              ctx.fillStyle = '#000000';
              ctx.fillRect(rx, ry, rw, rh);
            } else if (m.style === 'white') {
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(rx, ry, rw, rh);
            } else {
              applyMosaicToCanvas(ctx, rx, ry, rw, rh);
            }
          }

          const imgBlob: Blob | null = await new Promise((res) =>
            canvas.toBlob((b) => res(b), 'image/jpeg', 0.92)
          );
          canvas.width = 0;
          canvas.height = 0;

          if (imgBlob) {
            const imgBytes = await imgBlob.arrayBuffer();
            const embedded = await outPdf.embedJpg(imgBytes);
            const outPage = outPdf.addPage([baseVp.width, baseVp.height]);
            outPage.drawImage(embedded, {
              x: 0,
              y: 0,
              width: baseVp.width,
              height: baseVp.height,
            });
          }
        }

        setProgress({ current: i + 1, total: pageCount });
      }

      const outBytes = await outPdf.save();
      const blob = new Blob([new Uint8Array(outBytes)], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      setDownloadUrl(url);
      setDownloaded(true);

      const outName = file.name.replace(/\.pdf$/i, '') + '_redacted.pdf';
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
          ? 'PDF 마스킹 저장 중 오류가 발생했습니다.'
          : 'Error saving redacted PDF.'
      );
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <span className={styles.badgeTitle}>100% Local Permanent Redaction</span>
        <h1 className={styles.title}>{tRed.title || 'PDF 🛡️ 민감정보 가리기 (마스킹)'}</h1>
        <p className={styles.subtitle}>
          {tRed.subtitle ||
            '서버 업로드 없이 100% 브라우저 내부에서 주민번호·계좌번호·주소·금액을 검은 박스나 모자이크로 가리고, 텍스트 복사도 불가능하게 영구 삭제 저장합니다.'}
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
            {tRed.dropText || '민감정보를 가릴 PDF 파일을 이곳에 드래그하거나 클릭하세요'}
          </div>
          <div className={styles.subText}>
            {tRed.subText || '신분증·통장사본·계약서·견적서 등 보안 문서를 외부 전송 없이 안전하게 마스킹합니다.'}
          </div>
          <button
            type="button"
            className={styles.selectBtn}
            onClick={(e) => {
              e.stopPropagation();
              fileInputRef.current?.click();
            }}
          >
            {tRed.selectBtn || 'PDF 파일 선택'}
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
          {/* Left: Interactive Drawing Canvas */}
          <div className={styles.card}>
            <div className={styles.fileHeader}>
              <div className={styles.fileInfo}>
                <IoDocumentTextOutline size={22} color="#f28b82" />
                <div style={{ minWidth: 0 }}>
                  <div className={styles.fileName}>{file.name}</div>
                  <div className={styles.fileMeta}>
                    {pageCount} {tRed.pagesUnit || '페이지'} ·{' '}
                    {(tRed.totalMasksLabel || '총 {count}개 가림 영역').replace(
                      '{count}',
                      String(totalMaskCount)
                    )}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className={styles.changeFileBtn}
                disabled={applying}
                onClick={() => {
                  setFile(null);
                  setPageCount(0);
                  setMasksByPage({});
                  setDownloadUrl(null);
                  setDownloaded(false);
                }}
              >
                {tRed.newFile || '다른 파일 선택'}
              </button>
            </div>

            <div className={styles.previewHeader}>
              <span className={styles.hintText}>
                {selectedMaskId
                  ? tRed.editHint || '편집 모드: 모서리 크기 조절 · 이동 · 바깥 클릭 시 고정'
                  : tRed.drawHint || '드래그해 영역을 그리거나, 고정된 영역을 클릭해 편집하세요'}
              </span>

              <div className={styles.previewControls}>
                {/* Zoom Controls */}
                <div className={styles.zoomControls}>
                  <button
                    type="button"
                    className={styles.zoomBtn}
                    disabled={zoom <= 0.5}
                    onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))}
                    aria-label="Zoom out"
                    title="축소"
                  >
                    <IoRemoveOutline size={16} />
                  </button>
                  <button
                    type="button"
                    className={styles.zoomValue}
                    onClick={() => setZoom(1.0)}
                    title="100%로 초기화"
                  >
                    {Math.round(zoom * 100)}%
                  </button>
                  <button
                    type="button"
                    className={styles.zoomBtn}
                    disabled={zoom >= 3.0}
                    onClick={() => setZoom((z) => Math.min(3.0, Math.round((z + 0.25) * 100) / 100))}
                    aria-label="Zoom in"
                    title="확대"
                  >
                    <IoAddOutline size={16} />
                  </button>
                </div>

                {pageCount > 1 && (
                  <div className={styles.pageNav}>
                    <button
                      type="button"
                      className={styles.pageNavBtn}
                      disabled={currentPage === 0 || applying}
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
                      disabled={currentPage >= pageCount - 1 || applying}
                      onClick={() => setCurrentPage((p) => Math.min(pageCount - 1, p + 1))}
                      aria-label="Next page"
                    >
                      <IoChevronForwardOutline size={16} />
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div
              className={styles.previewWrapper}
              onPointerDown={(e) => {
                if (e.target === e.currentTarget) setSelectedMaskId(null);
              }}
            >
              {loading ? (
                <div className={styles.loadingText} style={{ margin: 'auto' }}>
                  {tRed.loading || 'PDF 페이지를 불러오는 중...'}
                </div>
              ) : (
                <>
                  <div
                    className={styles.previewViewport}
                    onPointerDown={(e) => {
                      if (e.target === e.currentTarget) setSelectedMaskId(null);
                    }}
                    onWheel={(e) => {
                      if (e.ctrlKey) {
                        e.preventDefault();
                        const delta = e.deltaY < 0 ? 0.25 : -0.25;
                        setZoom((z) => clamp(Math.round((z + delta) * 100) / 100, 0.5, 3.0));
                      }
                    }}
                  >
                    <div
                      className={styles.canvasStage}
                      ref={stageRef}
                      style={{
                        width: `${Math.round(baseStageSize.width * zoom)}px`,
                        height: `${Math.round(baseStageSize.height * zoom)}px`,
                      }}
                      onPointerDown={handleStagePointerDown}
                    >
                      <canvas ref={canvasRef} className={styles.pdfCanvas} />

                      <div className={styles.overlayLayer}>
                        {currentMasks.map((m) => {
                          const isSelected = selectedMaskId === m.id;
                          return (
                            <div
                              key={m.id}
                              className={`${styles.maskBox} ${
                                isSelected ? styles.maskBoxSelected : ''
                              } ${
                                m.style === 'black'
                                  ? styles.maskBoxBlack
                                  : m.style === 'white'
                                  ? styles.maskBoxWhite
                                  : styles.maskBoxMosaic
                              }`}
                              style={{
                                left: `${m.x * 100}%`,
                                top: `${m.y * 100}%`,
                                width: `${m.w * 100}%`,
                                height: `${m.h * 100}%`,
                              }}
                              onPointerDown={(e) => handleMaskPointerDown(m, e)}
                            >
                              {isSelected && (
                                <>
                                  <button
                                    type="button"
                                    className={styles.maskDeleteBtn}
                                    onClick={(e) => handleDeleteMask(m.id, e)}
                                    onPointerDown={(e) => e.stopPropagation()}
                                    aria-label="Delete mask"
                                  >
                                    ×
                                  </button>

                                  {/* Corner & edge resize handles (shown only in edit mode) */}
                                  <div
                                    className={`${styles.resizeHandle} ${styles.handleNW}`}
                                    onPointerDown={(e) => handleResizePointerDown(m, 'nw', e)}
                                  />
                                  <div
                                    className={`${styles.resizeHandle} ${styles.handleNE}`}
                                    onPointerDown={(e) => handleResizePointerDown(m, 'ne', e)}
                                  />
                                  <div
                                    className={`${styles.resizeHandle} ${styles.handleSW}`}
                                    onPointerDown={(e) => handleResizePointerDown(m, 'sw', e)}
                                  />
                                  <div
                                    className={`${styles.resizeHandle} ${styles.handleSE}`}
                                    onPointerDown={(e) => handleResizePointerDown(m, 'se', e)}
                                  />
                                  <div
                                    className={`${styles.resizeHandle} ${styles.handleN}`}
                                    onPointerDown={(e) => handleResizePointerDown(m, 'n', e)}
                                  />
                                  <div
                                    className={`${styles.resizeHandle} ${styles.handleS}`}
                                    onPointerDown={(e) => handleResizePointerDown(m, 's', e)}
                                  />
                                  <div
                                    className={`${styles.resizeHandle} ${styles.handleW}`}
                                    onPointerDown={(e) => handleResizePointerDown(m, 'w', e)}
                                  />
                                  <div
                                    className={`${styles.resizeHandle} ${styles.handleE}`}
                                    onPointerDown={(e) => handleResizePointerDown(m, 'e', e)}
                                  />
                                </>
                              )}
                            </div>
                          );
                        })}

                        {draftRect && (
                          <div
                            className={styles.draftBox}
                            style={{
                              left: `${draftRect.x * 100}%`,
                              top: `${draftRect.y * 100}%`,
                              width: `${draftRect.w * 100}%`,
                              height: `${draftRect.h * 100}%`,
                            }}
                          />
                        )}
                      </div>
                    </div>
                  </div>

                  <div className={styles.statusPill} style={{ alignSelf: 'center' }}>
                    {(tRed.pageMasksCount || '현재 페이지 가림 영역: {count}개').replace(
                      '{count}',
                      String(currentMasks.length)
                    )}{' '}
                    · {Math.round(zoom * 100)}%
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Right: Redaction Controls */}
          <div className={styles.card}>
            <div className={styles.panelTitle}>
              <IoEyeOffOutline size={20} color="#f28b82" />
              <span>{tRed.settingsTitle || '민감정보 마스킹 도구'}</span>
            </div>

            {/* Mask Style */}
            <div className={styles.section}>
              <span className={styles.sectionLabel}>{tRed.styleLabel || '가리기 스타일'}</span>
              <div className={styles.styleGrid}>
                <button
                  type="button"
                  className={`${styles.styleBtn} ${
                    maskStyle === 'black' ? styles.styleBtnActive : ''
                  }`}
                  onClick={() => handleStyleSelect('black')}
                >
                  ⬛ {tRed.styleBlack || '검정 가리기'}
                </button>
                <button
                  type="button"
                  className={`${styles.styleBtn} ${
                    maskStyle === 'white' ? styles.styleBtnActive : ''
                  }`}
                  onClick={() => handleStyleSelect('white')}
                >
                  ⬜ {tRed.styleWhite || '흰색 지우기'}
                </button>
                <button
                  type="button"
                  className={`${styles.styleBtn} ${
                    maskStyle === 'mosaic' ? styles.styleBtnActive : ''
                  }`}
                  onClick={() => handleStyleSelect('mosaic')}
                >
                  🟦 {tRed.styleMosaic || '모자이크'}
                </button>
              </div>
            </div>

            {/* Auto-Detect Sensitive Text */}
            <div className={styles.section}>
              <span className={styles.sectionLabel}>{tRed.autoSection || '스마트 자동 탐지'}</span>
              <button
                type="button"
                className={styles.autoDetectBtn}
                onClick={handleAutoDetectSensitive}
              >
                <IoSparklesOutline size={17} />
                <span>{tRed.autoBtn || '주민번호 · 전화번호 · 이메일 자동 찾기'}</span>
              </button>
              <div className={styles.autoDetectNote}>
                {detectMessage ||
                  tRed.autoDesc ||
                  '텍스트 기반 PDF에서 주민번호·전화번호·이메일·카드번호를 찾아 자동으로 마스킹 박스를 올립니다.'}
              </div>
            </div>

            {/* Undo / Clear Page */}
            <div className={styles.section}>
              <div className={styles.actionRow}>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={currentMasks.length === 0}
                  onClick={handleUndoPage}
                >
                  <IoArrowUndoOutline size={15} />
                  <span>{tRed.undoBtn || '실행 취소'}</span>
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={currentMasks.length === 0}
                  onClick={handleClearPage}
                >
                  <IoTrashOutline size={15} />
                  <span>{tRed.clearPageBtn || '현재 페이지 비우기'}</span>
                </button>
              </div>
            </div>

            {/* Security Explanation */}
            <div className={styles.securityNote}>
              {tRed.securityNote ||
                '🔒 영구 삭제 방식: 단순히 도형만 덮는 것이 아니라 고해상도 이미지로 평탄화(래스터화)하여 가린 영역의 원본 텍스트와 메타데이터를 완전히 제거합니다.'}
            </div>

            {/* Apply Button */}
            <button
              type="button"
              className={styles.primaryBtn}
              disabled={applying || loading || totalMaskCount === 0}
              onClick={handleApplyPermanentRedaction}
            >
              <IoDownloadOutline size={20} />
              <span>
                {applying
                  ? (tRed.applyingBtn || '영구 마스킹 저장 중... ({current}/{total})')
                      .replace('{current}', String(progress.current))
                      .replace('{total}', String(progress.total))
                  : tRed.applyBtn || '영구 마스킹 PDF 다운로드'}
              </span>
            </button>

            {applying && progress.total > 0 && (
              <div className={styles.progressWrap}>
                <div className={styles.progressTrack}>
                  <div
                    className={styles.progressBar}
                    style={{ width: `${Math.round((progress.current / progress.total) * 100)}%` }}
                  />
                </div>
                <div className={styles.progressLabel}>
                  {progress.current} / {progress.total} {tRed.pagesUnit || '페이지'}
                </div>
              </div>
            )}

            {downloaded && downloadUrl && !applying && (
              <div className={styles.successBox}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <IoCheckmarkCircleOutline size={18} />
                  <span>{tRed.successText || '영구 마스킹 PDF 저장 완료!'}</span>
                </div>
                <a
                  href={downloadUrl}
                  download={file.name.replace(/\.pdf$/i, '') + '_redacted.pdf'}
                  className={styles.downloadAgainLink}
                >
                  {tRed.downloadAgain || '다시 받기'}
                </a>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
