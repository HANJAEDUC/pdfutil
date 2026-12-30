"use client";

import { useState, useRef, useEffect, useCallback } from 'react';
import styles from './PdfTextClient.module.css';
import { useLanguage } from '@/lib/LanguageContext';
import { PDFDocument, degrees } from 'pdf-lib';
import {
  IoCloudUploadOutline,
  IoShieldCheckmarkOutline,
  IoDownloadOutline,
  IoCheckmarkCircleOutline,
  IoDocumentTextOutline,
  IoChevronBackOutline,
  IoChevronForwardOutline,
  IoTextOutline,
  IoAddOutline,
  IoRemoveOutline,
  IoArrowUndoOutline,
  IoTrashOutline,
  IoCalendarOutline,
  IoCheckmarkOutline,
} from 'react-icons/io5';

interface FontOption {
  id: string;
  labelKo: string;
  labelEn: string;
  family: string;
}

const FONT_OPTIONS: FontOption[] = [
  {
    id: 'sans',
    labelKo: '고딕 (맑은 고딕 / Sans)',
    labelEn: 'Sans-Serif (Gothic)',
    family: "'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif",
  },
  {
    id: 'serif',
    labelKo: '명조 (바탕 / Serif)',
    labelEn: 'Serif (Batang)',
    family: "'Batang', 'AppleMyungjo', Georgia, serif",
  },
  {
    id: 'mono',
    labelKo: '고정폭 (Monospace)',
    labelEn: 'Monospace',
    family: "Consolas, 'Courier New', monospace",
  },
  {
    id: 'cursive',
    labelKo: '필기체 (Cursive)',
    labelEn: 'Handwriting (Cursive)',
    family: "'Segoe Script', 'Comic Sans MS', cursive",
  },
];

const COLOR_SWATCHES = ['#111827', '#1d4ed8', '#dc2626', '#047857', '#4b5563', '#7c3aed'];

interface TextAnnotation {
  id: string;
  text: string;
  x: number; // 0..1 normalized left
  y: number; // 0..1 normalized top
  fontSizePt: number; // PDF points (e.g., 14)
  color: string;
  fontId: string;
  bold: boolean;
  italic: boolean;
  bgWhite: boolean;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

const getFontFamily = (fontId: string) =>
  FONT_OPTIONS.find((f) => f.id === fontId)?.family || FONT_OPTIONS[0].family;

/**
 * Renders a single TextAnnotation to a high-DPI PNG Blob and returns its logical PDF pt size.
 */
async function renderTextAnnotationToPng(
  item: TextAnnotation
): Promise<{ pngBytes: ArrayBuffer; widthPt: number; heightPt: number } | null> {
  const lines = (item.text || ' ').split('\n');
  const scale = 4; // 4x supersampling for razor-sharp Korean & English text
  const fontSize = item.fontSizePt;
  const lineHeight = fontSize * 1.28;
  const padX = 4;
  const padY = 2;

  const fontStyle = `${item.italic ? 'italic ' : ''}${item.bold ? '700 ' : '400 '}${fontSize}px ${getFontFamily(
    item.fontId
  )}`;

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) return null;
  mCtx.font = fontStyle;

  let maxLineW = 10;
  for (const line of lines) {
    const w = mCtx.measureText(line || ' ').width;
    if (w > maxLineW) maxLineW = w;
  }

  const widthPt = maxLineW + padX * 2;
  const heightPt = lines.length * lineHeight + padY * 2;

  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(widthPt * scale);
  canvas.height = Math.ceil(heightPt * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.scale(scale, scale);

  if (item.bgWhite) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, widthPt, heightPt);
  }

  ctx.font = fontStyle;
  ctx.fillStyle = item.color;
  ctx.textBaseline = 'top';

  lines.forEach((line, idx) => {
    ctx.fillText(line, padX, padY + idx * lineHeight + fontSize * 0.12);
  });

  const blob: Blob | null = await new Promise((res) => canvas.toBlob((b) => res(b), 'image/png'));
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) return null;

  return {
    pngBytes: await blob.arrayBuffer(),
    widthPt,
    heightPt,
  };
}

export default function PdfTextClient() {
  const { lang, t } = useLanguage();
  const tText = (t as any).pdftext || {};

  const [file, setFile] = useState<File | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(0);
  const [pageSizePt, setPageSizePt] = useState({ width: 595, height: 842 });

  // Zoom & stage sizing
  const [zoom, setZoom] = useState(1.0);
  const [baseStageSize, setBaseStageSize] = useState({ width: 560, height: 790 });

  // Text annotations per page
  const [itemsByPage, setItemsByPage] = useState<Record<number, TextAnnotation[]>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [inlineEditId, setInlineEditId] = useState<string | null>(null);

  // Default tool settings (applied to new items & synced with selected item)
  const [draftText, setDraftText] = useState(lang === 'ko' ? '텍스트 입력' : 'Sample Text');
  const [fontSizePt, setFontSizePt] = useState(16);
  const [color, setColor] = useState('#111827');
  const [fontId, setFontId] = useState('sans');
  const [bold, setBold] = useState(false);
  const [italic, setItalic] = useState(false);
  const [bgWhite, setBgWhite] = useState(false);

  // Export state
  const [applying, setApplying] = useState(false);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [downloaded, setDownloaded] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pdfDocProxyRef = useRef<any>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const currentItems = itemsByPage[currentPage] || [];
  const selectedItem = currentItems.find((item) => item.id === selectedId) || null;
  const totalCount = Object.values(itemsByPage).reduce((sum, list) => sum + list.length, 0);

  // Visual pixel-to-pt ratio so on-screen font size matches exported PDF size 1:1
  const ptToScreenPx = (baseStageSize.width * zoom) / pageSizePt.width;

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
    setPageSizePt({ width: baseVp.width, height: baseVp.height });

    const fitScale = Math.min(620 / baseVp.width, 620 / baseVp.height);
    setBaseStageSize({
      width: Math.round(baseVp.width * fitScale),
      height: Math.round(baseVp.height * fitScale),
    });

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
    setSelectedId(null);
    setInlineEditId(null);
  }, [currentPage]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!selectedId) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key === 'Escape') {
        setSelectedId(null);
        setInlineEditId(null);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && tag !== 'INPUT' && tag !== 'TEXTAREA') {
        setItemsByPage((prev) => ({
          ...prev,
          [currentPage]: (prev[currentPage] || []).filter((item) => item.id !== selectedId),
        }));
        setSelectedId(null);
        setInlineEditId(null);
        setDownloaded(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedId, currentPage]);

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
    setItemsByPage({});
    setSelectedId(null);
    setInlineEditId(null);
    setCurrentPage(0);
    setZoom(1.0);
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

  const addTextAt = (x: number, y: number, overrideText?: string) => {
    const textValue = overrideText ?? (draftText.trim() ? draftText : lang === 'ko' ? '텍스트 입력' : 'Text');
    const newItem: TextAnnotation = {
      id: `txt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      text: textValue,
      x: clamp(x, 0.01, 0.9),
      y: clamp(y, 0.01, 0.92),
      fontSizePt,
      color,
      fontId,
      bold,
      italic,
      bgWhite,
    };

    setItemsByPage((prev) => ({
      ...prev,
      [currentPage]: [...(prev[currentPage] || []), newItem],
    }));
    setSelectedId(newItem.id);
    setDraftText(textValue);
    setDownloaded(false);
  };

  const updateSelected = (patch: Partial<TextAnnotation>) => {
    if (!selectedId) return;
    setItemsByPage((prev) => ({
      ...prev,
      [currentPage]: (prev[currentPage] || []).map((item) =>
        item.id === selectedId ? { ...item, ...patch } : item
      ),
    }));
    setDownloaded(false);
  };

  // Click empty area on PDF: if an item is selected, fix (deselect) it; otherwise add new text right there
  const handleStageClick = (e: React.MouseEvent) => {
    if (selectedId || inlineEditId) {
      setSelectedId(null);
      setInlineEditId(null);
      return;
    }

    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    addTextAt(x, y);
  };

  const handleItemPointerDown = (item: TextAnnotation, e: React.PointerEvent) => {
    e.stopPropagation();
    if (inlineEditId === item.id) return;

    const wasSelected = selectedId === item.id;
    setSelectedId(item.id);
    setInlineEditId(null);
    // Sync right panel controls with selected item
    setDraftText(item.text);
    setFontSizePt(item.fontSizePt);
    setColor(item.color);
    setFontId(item.fontId);
    setBold(item.bold);
    setItalic(item.italic);
    setBgWhite(item.bgWhite);

    if (!wasSelected) return;

    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = item.x;
    const origY = item.y;

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / rect.width;
      const dy = (ev.clientY - startY) / rect.height;
      const nextX = clamp(origX + dx, 0, 0.96);
      const nextY = clamp(origY + dy, 0, 0.96);

      setItemsByPage((prev) => ({
        ...prev,
        [currentPage]: (prev[currentPage] || []).map((it) =>
          it.id === item.id ? { ...it, x: nextX, y: nextY } : it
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

  const handleDeleteItem = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setItemsByPage((prev) => ({
      ...prev,
      [currentPage]: (prev[currentPage] || []).filter((it) => it.id !== id),
    }));
    if (selectedId === id) setSelectedId(null);
    if (inlineEditId === id) setInlineEditId(null);
    setDownloaded(false);
  };

  const handleUndoPage = () => {
    setItemsByPage((prev) => {
      const list = prev[currentPage] || [];
      if (list.length === 0) return prev;
      return { ...prev, [currentPage]: list.slice(0, -1) };
    });
    setSelectedId(null);
    setInlineEditId(null);
    setDownloaded(false);
  };

  const handleClearPage = () => {
    setItemsByPage((prev) => ({ ...prev, [currentPage]: [] }));
    setSelectedId(null);
    setInlineEditId(null);
    setDownloaded(false);
  };

  // Export PDF with crisp high-DPI text PNG overlays (Tier 1 vector pdf-lib + Tier 2 pdf.js fallback)
  const handleSavePdf = async () => {
    if (!file) return;
    if (totalCount === 0) {
      alert(
        lang === 'ko'
          ? 'PDF에 추가할 텍스트를 하나 이상 입력해 주세요.'
          : 'Please add at least one text box before saving.'
      );
      return;
    }

    setApplying(true);
    try {
      let outBytes: Uint8Array | null = null;

      // Tier 1: Preserve original vector PDF via pdf-lib
      try {
        const srcBytes = await file.arrayBuffer();
        const pdfDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });

        if (!pdfDoc.isEncrypted) {
          const pages = pdfDoc.getPages();

          for (let pageIdx = 0; pageIdx < pages.length; pageIdx++) {
            const pageItems = itemsByPage[pageIdx] || [];
            if (pageItems.length === 0) continue;

            const pdfPage = pages[pageIdx];
            const box = pdfPage.getCropBox();
            const rot = ((pdfPage.getRotation().angle % 360) + 360) % 360;
            const visW = rot === 90 || rot === 270 ? box.height : box.width;
            const visH = rot === 90 || rot === 270 ? box.width : box.height;

            for (const item of pageItems) {
              const rendered = await renderTextAnnotationToPng(item);
              if (!rendered) continue;

              const pngImg = await pdfDoc.embedPng(rendered.pngBytes);
              const vx = item.x * visW;
              const vy = item.y * visH; // top-down visual coordinate
              const w = rendered.widthPt;
              const h = rendered.heightPt;

              // Map visual (vx, vy, w, h) into unrotated PDF user space
              if (rot === 90) {
                pdfPage.drawImage(pngImg, {
                  x: box.x + vy + h,
                  y: box.y + vx,
                  width: w,
                  height: h,
                  rotate: degrees(90),
                });
              } else if (rot === 180) {
                pdfPage.drawImage(pngImg, {
                  x: box.x + box.width - vx,
                  y: box.y + vy + h,
                  width: w,
                  height: h,
                  rotate: degrees(180),
                });
              } else if (rot === 270) {
                pdfPage.drawImage(pngImg, {
                  x: box.x + box.width - vy - h,
                  y: box.y + box.height - vx,
                  width: w,
                  height: h,
                  rotate: degrees(270),
                });
              } else {
                pdfPage.drawImage(pngImg, {
                  x: box.x + vx,
                  y: box.y + box.height - vy - h,
                  width: w,
                  height: h,
                });
              }
            }
          }

          outBytes = await pdfDoc.save();
        }
      } catch (vecErr) {
        console.warn('Vector text overlay failed, falling back to pdf.js render:', vecErr);
      }

      // Tier 2: High-DPI pdf.js fallback for owner-password-locked PDFs
      if (!outBytes) {
        const pdfProxy = pdfDocProxyRef.current;
        if (!pdfProxy) throw new Error('PDF document proxy unavailable');

        const outDoc = await PDFDocument.create();
        const total = pdfProxy.numPages;

        for (let idx = 0; idx < total; idx++) {
          const page = await pdfProxy.getPage(idx + 1);
          const baseVp = page.getViewport({ scale: 1 });
          const renderScale = 2.0;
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
            canvas.toBlob((b) => res(b), 'image/jpeg', 0.92)
          );
          canvas.width = 0;
          canvas.height = 0;
          if (!imgBlob) continue;

          const bgImg = await outDoc.embedJpg(await imgBlob.arrayBuffer());
          const outPage = outDoc.addPage([baseVp.width, baseVp.height]);
          outPage.drawImage(bgImg, { x: 0, y: 0, width: baseVp.width, height: baseVp.height });

          const pageItems = itemsByPage[idx] || [];
          for (const item of pageItems) {
            const rendered = await renderTextAnnotationToPng(item);
            if (!rendered) continue;
            const pngImg = await outDoc.embedPng(rendered.pngBytes);
            outPage.drawImage(pngImg, {
              x: item.x * baseVp.width,
              y: baseVp.height - item.y * baseVp.height - rendered.heightPt,
              width: rendered.widthPt,
              height: rendered.heightPt,
            });
          }
        }

        outBytes = await outDoc.save();
      }

      const blob = new Blob([new Uint8Array(outBytes)], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      setDownloadUrl(url);
      setDownloaded(true);

      const outName = file.name.replace(/\.pdf$/i, '') + '_text.pdf';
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
          ? 'PDF 텍스트 저장 중 오류가 발생했습니다.'
          : 'Error saving PDF with text.'
      );
    } finally {
      setApplying(false);
    }
  };

  const todayStr = new Date().toISOString().slice(0, 10);

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <span className={styles.badgeTitle}>100% Client-Side PDF Text Editor</span>
        <h1 className={styles.title}>{tText.title || 'PDF ✏️ 텍스트 추가 / 작성'}</h1>
        <p className={styles.subtitle}>
          {tText.subtitle ||
            '서버 업로드 없이 100% 브라우저 내부에서 PDF 문서 원하는 위치에 한글·영문 텍스트, 날짜, 체크표시를 자유롭게 입력하고 크기·색상·폰트를 편집합니다.'}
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
            {tText.dropText || '텍스트를 추가할 PDF 파일을 이곳에 드래그하거나 클릭하세요'}
          </div>
          <div className={styles.subText}>
            {tText.subText || '한글·영문 자유 입력 · 크기/색상/폰트 편집 · 양식 작성 및 날짜/체크 삽입 지원'}
          </div>
          <button
            type="button"
            className={styles.selectBtn}
            onClick={(e) => {
              e.stopPropagation();
              fileInputRef.current?.click();
            }}
          >
            {tText.selectBtn || 'PDF 파일 선택'}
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
          {/* Left: Interactive PDF Stage */}
          <div className={styles.card}>
            <div className={styles.fileHeader}>
              <div className={styles.fileInfo}>
                <IoDocumentTextOutline size={22} color="#8ab4f8" />
                <div style={{ minWidth: 0 }}>
                  <div className={styles.fileName}>{file.name}</div>
                  <div className={styles.fileMeta}>
                    {pageCount} {tText.pagesUnit || '페이지'} ·{' '}
                    {(tText.totalItemsLabel || '총 {count}개 텍스트').replace(
                      '{count}',
                      String(totalCount)
                    )}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className={styles.changeFileBtn}
                onClick={() => {
                  setFile(null);
                  setPageCount(0);
                  setItemsByPage({});
                  setDownloadUrl(null);
                  setDownloaded(false);
                }}
              >
                {tText.newFile || '다른 파일 선택'}
              </button>
            </div>

            <div className={styles.previewHeader}>
              <span className={styles.hintText}>
                {selectedId
                  ? tText.editHint || '편집 모드: 드래그 이동 · 더블클릭 수정 · 바깥 클릭 시 고정'
                  : tText.clickHint || '문서 위 원하는 위치를 클릭하면 텍스트가 바로 추가됩니다'}
              </span>

              <div className={styles.previewControls}>
                <div className={styles.zoomControls}>
                  <button
                    type="button"
                    className={styles.zoomBtn}
                    disabled={zoom <= 0.5}
                    onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))}
                    aria-label="Zoom out"
                  >
                    <IoRemoveOutline size={16} />
                  </button>
                  <button
                    type="button"
                    className={styles.zoomValue}
                    onClick={() => setZoom(1.0)}
                    title="100%"
                  >
                    {Math.round(zoom * 100)}%
                  </button>
                  <button
                    type="button"
                    className={styles.zoomBtn}
                    disabled={zoom >= 3.0}
                    onClick={() => setZoom((z) => Math.min(3.0, Math.round((z + 0.25) * 100) / 100))}
                    aria-label="Zoom in"
                  >
                    <IoAddOutline size={16} />
                  </button>
                </div>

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
            </div>

            <div
              className={styles.previewWrapper}
              onClick={(e) => {
                if (e.target === e.currentTarget) {
                  setSelectedId(null);
                  setInlineEditId(null);
                }
              }}
            >
              {loading ? (
                <div className={styles.loadingText} style={{ margin: 'auto' }}>
                  {tText.loading || 'PDF 페이지를 불러오는 중...'}
                </div>
              ) : (
                <>
                  <div
                    className={styles.previewViewport}
                    onClick={(e) => {
                      if (e.target === e.currentTarget) {
                        setSelectedId(null);
                        setInlineEditId(null);
                      }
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
                      onClick={handleStageClick}
                    >
                      <canvas ref={canvasRef} className={styles.pdfCanvas} />

                      <div className={styles.overlayLayer}>
                        {currentItems.map((item) => {
                          const isSelected = selectedId === item.id;
                          const isInline = inlineEditId === item.id;
                          const scaledFontPx = Math.max(8, item.fontSizePt * ptToScreenPx);

                          return (
                            <div
                              key={item.id}
                              className={`${styles.textBox} ${
                                isSelected ? styles.textBoxSelected : ''
                              } ${item.bgWhite ? styles.textBoxBgWhite : ''}`}
                              style={{
                                left: `${item.x * 100}%`,
                                top: `${item.y * 100}%`,
                                fontSize: `${scaledFontPx}px`,
                                color: item.color,
                                fontFamily: getFontFamily(item.fontId),
                                fontWeight: item.bold ? 700 : 400,
                                fontStyle: item.italic ? 'italic' : 'normal',
                              }}
                              onPointerDown={(e) => handleItemPointerDown(item, e)}
                              onClick={(e) => e.stopPropagation()}
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                setSelectedId(item.id);
                                setInlineEditId(item.id);
                              }}
                            >
                              {isSelected && (
                                <button
                                  type="button"
                                  className={styles.deleteBoxBtn}
                                  onClick={(e) => handleDeleteItem(item.id, e)}
                                  onPointerDown={(e) => e.stopPropagation()}
                                  aria-label="Delete text"
                                >
                                  ×
                                </button>
                              )}

                              {isInline ? (
                                <textarea
                                  autoFocus
                                  className={styles.inlineTextarea}
                                  style={{
                                    fontSize: `${scaledFontPx}px`,
                                    color: item.color,
                                    fontFamily: getFontFamily(item.fontId),
                                    fontWeight: item.bold ? 700 : 400,
                                    fontStyle: item.italic ? 'italic' : 'normal',
                                  }}
                                  rows={Math.max(1, item.text.split('\n').length)}
                                  value={item.text}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setDraftText(val);
                                    updateSelected({ text: val });
                                  }}
                                  onBlur={() => setInlineEditId(null)}
                                />
                              ) : (
                                item.text || ' '
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div className={styles.statusPill}>
                    {(tText.pageItemsCount || '현재 페이지 텍스트: {count}개').replace(
                      '{count}',
                      String(currentItems.length)
                    )}{' '}
                    · {Math.round(zoom * 100)}%
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Right: Text Styling & Quick Insert Panel */}
          <div className={styles.card}>
            <div className={styles.panelTitle}>
              <IoTextOutline size={20} color="#8ab4f8" />
              <span>{tText.settingsTitle || '텍스트 입력 및 스타일'}</span>
            </div>

            {/* Quick Insert */}
            <div className={styles.section}>
              <span className={styles.sectionLabel}>{tText.quickLabel || '빠른 삽입'}</span>
              <div className={styles.quickInsertGrid}>
                <button
                  type="button"
                  className={styles.quickBtn}
                  onClick={() => addTextAt(0.15, 0.2)}
                >
                  <IoAddOutline size={15} />
                  <span>{tText.addTextBtn || '텍스트 추가'}</span>
                </button>
                <button
                  type="button"
                  className={styles.quickBtn}
                  onClick={() => addTextAt(0.15, 0.25, todayStr)}
                >
                  <IoCalendarOutline size={15} />
                  <span>{tText.addDateBtn || '오늘 날짜'}</span>
                </button>
                <button
                  type="button"
                  className={styles.quickBtn}
                  onClick={() => addTextAt(0.2, 0.3, '✓')}
                >
                  <IoCheckmarkOutline size={15} />
                  <span>{tText.addCheckBtn || '체크 (✓)'}</span>
                </button>
                <button
                  type="button"
                  className={styles.quickBtn}
                  onClick={() => addTextAt(0.25, 0.3, '○')}
                >
                  <span>○</span>
                  <span>{tText.addCircleBtn || '동그라미 (○)'}</span>
                </button>
              </div>
            </div>

            {/* Text Content */}
            <div className={styles.section}>
              <span className={styles.sectionLabel}>
                {selectedItem
                  ? tText.selectedContentLabel || '선택된 텍스트 내용'
                  : tText.contentLabel || '입력할 텍스트 내용'}
              </span>
              <textarea
                className={styles.textAreaInput}
                value={selectedItem ? selectedItem.text : draftText}
                placeholder={tText.placeholder || '여기에 텍스트를 입력하세요 (Enter로 줄바꿈)'}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraftText(val);
                  if (selectedItem) updateSelected({ text: val });
                }}
              />
            </div>

            {/* Font Family */}
            <div className={styles.section}>
              <span className={styles.sectionLabel}>{tText.fontLabel || '폰트 (글꼴)'}</span>
              <select
                className={styles.fontSelect}
                value={selectedItem ? selectedItem.fontId : fontId}
                onChange={(e) => {
                  const val = e.target.value;
                  setFontId(val);
                  if (selectedItem) updateSelected({ fontId: val });
                }}
              >
                {FONT_OPTIONS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {lang === 'ko' ? f.labelKo : f.labelEn}
                  </option>
                ))}
              </select>
            </div>

            {/* Font Size */}
            <div className={styles.section}>
              <span className={styles.sectionLabel}>{tText.sizeLabel || '글자 크기 (pt)'}</span>
              <div className={styles.sizeRow}>
                <input
                  type="range"
                  min={8}
                  max={72}
                  step={1}
                  value={selectedItem ? selectedItem.fontSizePt : fontSizePt}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setFontSizePt(val);
                    if (selectedItem) updateSelected({ fontSizePt: val });
                  }}
                  className={styles.rangeSlider}
                />
                <input
                  type="number"
                  min={8}
                  max={96}
                  value={selectedItem ? selectedItem.fontSizePt : fontSizePt}
                  onChange={(e) => {
                    const val = clamp(Number(e.target.value) || 12, 8, 96);
                    setFontSizePt(val);
                    if (selectedItem) updateSelected({ fontSizePt: val });
                  }}
                  className={styles.sizeNumInput}
                />
              </div>
            </div>

            {/* Color */}
            <div className={styles.section}>
              <span className={styles.sectionLabel}>{tText.colorLabel || '글자 색상'}</span>
              <div className={styles.colorRow}>
                {COLOR_SWATCHES.map((hex) => {
                  const curColor = selectedItem ? selectedItem.color : color;
                  return (
                    <button
                      key={hex}
                      type="button"
                      className={`${styles.colorSwatch} ${
                        curColor.toLowerCase() === hex ? styles.colorSwatchActive : ''
                      }`}
                      style={{ backgroundColor: hex }}
                      onClick={() => {
                        setColor(hex);
                        if (selectedItem) updateSelected({ color: hex });
                      }}
                      aria-label={`Color ${hex}`}
                    />
                  );
                })}
                <input
                  type="color"
                  className={styles.colorPickerInput}
                  value={selectedItem ? selectedItem.color : color}
                  onChange={(e) => {
                    const val = e.target.value;
                    setColor(val);
                    if (selectedItem) updateSelected({ color: val });
                  }}
                  title={tText.customColor || '직접 색상 선택'}
                />
              </div>
            </div>

            {/* Bold / Italic / Whiteout BG */}
            <div className={styles.section}>
              <span className={styles.sectionLabel}>{tText.styleLabel || '스타일 & 배경'}</span>
              <div className={styles.styleToggleRow}>
                <button
                  type="button"
                  className={`${styles.toggleBtn} ${
                    (selectedItem ? selectedItem.bold : bold) ? styles.toggleBtnActive : ''
                  }`}
                  onClick={() => {
                    const next = !(selectedItem ? selectedItem.bold : bold);
                    setBold(next);
                    if (selectedItem) updateSelected({ bold: next });
                  }}
                >
                  <strong>B</strong> {tText.bold || '굵게'}
                </button>
                <button
                  type="button"
                  className={`${styles.toggleBtn} ${
                    (selectedItem ? selectedItem.italic : italic) ? styles.toggleBtnActive : ''
                  }`}
                  onClick={() => {
                    const next = !(selectedItem ? selectedItem.italic : italic);
                    setItalic(next);
                    if (selectedItem) updateSelected({ italic: next });
                  }}
                >
                  <em>I</em> {tText.italic || '기울임'}
                </button>
                <button
                  type="button"
                  className={`${styles.toggleBtn} ${
                    (selectedItem ? selectedItem.bgWhite : bgWhite) ? styles.toggleBtnActive : ''
                  }`}
                  onClick={() => {
                    const next = !(selectedItem ? selectedItem.bgWhite : bgWhite);
                    setBgWhite(next);
                    if (selectedItem) updateSelected({ bgWhite: next });
                  }}
                >
                  {tText.bgWhite || '흰색 배경'}
                </button>
              </div>
            </div>

            {/* Undo / Clear Page */}
            <div className={styles.section}>
              <div className={styles.actionRow}>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={currentItems.length === 0}
                  onClick={handleUndoPage}
                >
                  <IoArrowUndoOutline size={15} />
                  <span>{tText.undoBtn || '실행 취소'}</span>
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={currentItems.length === 0}
                  onClick={handleClearPage}
                >
                  <IoTrashOutline size={15} />
                  <span>{tText.clearPageBtn || '현재 페이지 비우기'}</span>
                </button>
              </div>
            </div>

            {/* Save Button */}
            <button
              type="button"
              className={styles.primaryBtn}
              disabled={applying || loading || totalCount === 0}
              onClick={handleSavePdf}
            >
              <IoDownloadOutline size={20} />
              <span>
                {applying
                  ? tText.applying || '텍스트 PDF 저장 중...'
                  : tText.applyBtn || '텍스트 적용하고 PDF 다운로드'}
              </span>
            </button>

            {downloaded && downloadUrl && !applying && (
              <div className={styles.successBox}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <IoCheckmarkCircleOutline size={18} />
                  <span>{tText.successText || 'PDF 저장이 완료되었습니다!'}</span>
                </div>
                <a
                  href={downloadUrl}
                  download={file.name.replace(/\.pdf$/i, '') + '_text.pdf'}
                  className={styles.downloadAgainLink}
                >
                  {tText.downloadAgain || '다시 받기'}
                </a>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
