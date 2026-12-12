"use client";

import { useState, useRef, useEffect, useCallback } from 'react';
import styles from './PdfGrayscaleClient.module.css';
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
  IoContrastOutline,
} from 'react-icons/io5';

type GrayscaleMode = 'standard' | 'tonerSaver' | 'pureBW';
type QualityScale = 1.5 | 2.0 | 2.5;

const formatBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const clampByte = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

/**
 * Applies grayscale / toner-saver / pure B&W pixel filter in-place on ImageData.
 */
function applyGrayscaleFilter(
  imageData: ImageData,
  mode: GrayscaleMode,
  contrast: number,   // -50..100
  brightness: number, // -50..80
  threshold: number   // 80..230 (used in pureBW)
) {
  const data = imageData.data;
  const contrastFactor = (259 * (contrast + 255)) / (255 * (259 - contrast));

  for (let i = 0; i < data.length; i += 4) {
    // ITU-R BT.709 luminance
    let gray = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];

    if (mode === 'tonerSaver') {
      // Lift light gray backgrounds to pure white & sharpen dark text
      gray = gray + brightness + 18;
      gray = contrastFactor * (gray - 128) + 128;
      if (gray > 215) gray = 255;
      else if (gray < 45) gray = Math.max(0, gray * 0.7);
    } else if (mode === 'pureBW') {
      gray = gray + brightness;
      gray = gray >= threshold ? 255 : 0;
    } else {
      // Standard grayscale with optional fine-tuning
      gray = contrastFactor * (gray + brightness - 128) + 128;
    }

    const out = clampByte(Math.round(gray));
    data[i] = out;
    data[i + 1] = out;
    data[i + 2] = out;
  }
}

export default function PdfGrayscaleClient() {
  const { lang, t } = useLanguage();
  const tGray = (t as any).pdfgrayscale || {};

  const [file, setFile] = useState<File | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(0);

  // Filter settings
  const [mode, setMode] = useState<GrayscaleMode>('tonerSaver');
  const [contrast, setContrast] = useState<number>(20);
  const [brightness, setBrightness] = useState<number>(8);
  const [threshold, setThreshold] = useState<number>(175);
  const [qualityScale, setQualityScale] = useState<QualityScale>(2.0);
  const [showOriginal, setShowOriginal] = useState(false);

  // Conversion state
  const [converting, setConverting] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [resultSize, setResultSize] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pdfDocProxyRef = useRef<any>(null);
  const originalCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);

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

  const paintPreview = useCallback(() => {
    const src = originalCanvasRef.current;
    const dst = previewCanvasRef.current;
    if (!src || !dst) return;

    dst.width = src.width;
    dst.height = src.height;
    const ctx = dst.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    ctx.drawImage(src, 0, 0);

    if (!showOriginal) {
      const imgData = ctx.getImageData(0, 0, dst.width, dst.height);
      applyGrayscaleFilter(imgData, mode, contrast, brightness, threshold);
      ctx.putImageData(imgData, 0, 0);
    }
  }, [mode, contrast, brightness, threshold, showOriginal]);

  const renderPageToSource = useCallback(
    async (pageIndex: number) => {
      const pdf = pdfDocProxyRef.current;
      if (!pdf) return;

      const page = await pdf.getPage(pageIndex + 1);
      const baseViewport = page.getViewport({ scale: 1 });
      const maxDim = Math.max(baseViewport.width, baseViewport.height);
      const scale = Math.max(1.0, Math.min(1.8, 1000 / maxDim));
      const viewport = page.getViewport({ scale });

      const offscreen = document.createElement('canvas');
      offscreen.width = Math.floor(viewport.width);
      offscreen.height = Math.floor(viewport.height);
      const ctx = offscreen.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, offscreen.width, offscreen.height);

      await page.render({ canvasContext: ctx, viewport }).promise;
      originalCanvasRef.current = offscreen;
      paintPreview();
    },
    [paintPreview]
  );

  useEffect(() => {
    if (file && pageCount > 0) {
      renderPageToSource(currentPage);
    }
  }, [file, pageCount, currentPage, renderPageToSource]);

  useEffect(() => {
    if (originalCanvasRef.current) {
      paintPreview();
    }
  }, [paintPreview]);

  const handleModeChange = (nextMode: GrayscaleMode) => {
    setMode(nextMode);
    if (nextMode === 'standard') {
      setContrast(0);
      setBrightness(0);
    } else if (nextMode === 'tonerSaver') {
      setContrast(20);
      setBrightness(8);
    } else {
      setBrightness(0);
      setThreshold(175);
    }
  };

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
    setCurrentPage(0);
    setDownloadUrl(null);
    setResultSize(null);
    setShowOriginal(false);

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

  const handleConvertPdf = async () => {
    const pdfProxy = pdfDocProxyRef.current;
    if (!file || !pdfProxy) return;

    setConverting(true);
    setProgress({ current: 0, total: pageCount });
    setDownloadUrl(null);
    setResultSize(null);

    try {
      const outPdf = await PDFDocument.create();
      const jpegQuality = mode === 'pureBW' ? 0.72 : qualityScale === 1.5 ? 0.76 : 0.84;

      for (let i = 1; i <= pageCount; i++) {
        const page = await pdfProxy.getPage(i);
        const baseViewport = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: qualityScale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });

        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          await page.render({ canvasContext: ctx, viewport }).promise;

          const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          applyGrayscaleFilter(imgData, mode, contrast, brightness, threshold);
          ctx.putImageData(imgData, 0, 0);

          const blob: Blob | null = await new Promise((res) =>
            canvas.toBlob((b) => res(b), 'image/jpeg', jpegQuality)
          );

          if (blob) {
            const imgBytes = await blob.arrayBuffer();
            const embeddedImg = await outPdf.embedJpg(imgBytes);
            const newPage = outPdf.addPage([baseViewport.width, baseViewport.height]);
            newPage.drawImage(embeddedImg, {
              x: 0,
              y: 0,
              width: baseViewport.width,
              height: baseViewport.height,
            });
          }
        }

        // Release canvas memory promptly on large PDFs
        canvas.width = 0;
        canvas.height = 0;

        setProgress({ current: i, total: pageCount });
      }

      const pdfBytes = await outPdf.save();
      const outBlob = new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
      const url = URL.createObjectURL(outBlob);
      setDownloadUrl(url);
      setResultSize(outBlob.size);

      const outName = file.name.replace(/\.pdf$/i, '') + '_grayscale.pdf';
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
          ? 'PDF 흑백 변환 중 오류가 발생했습니다.'
          : 'Error converting PDF to grayscale.'
      );
    } finally {
      setConverting(false);
    }
  };

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <span className={styles.badgeTitle}>100% Client-Side Grayscale PDF</span>
        <h1 className={styles.title}>{tGray.title || 'PDF 🖨️ 흑백 변환'}</h1>
        <p className={styles.subtitle}>
          {tGray.subtitle ||
            '서버 업로드 없이 100% 브라우저 내부에서 컬러 PDF를 인쇄·잉크 절약용 흑백 및 고대비 문서로 깔끔하게 변환합니다.'}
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
            {tGray.dropText || '흑백으로 변환할 PDF 파일을 이곳에 드래그하거나 클릭하세요'}
          </div>
          <div className={styles.subText}>
            {tGray.subText || '표준 흑백, 잉크 절약 고대비, 순수 흑백(이진화) 모드를 실시간 미리보기로 지원합니다.'}
          </div>
          <button
            type="button"
            className={styles.selectBtn}
            onClick={(e) => {
              e.stopPropagation();
              fileInputRef.current?.click();
            }}
          >
            {tGray.selectBtn || 'PDF 파일 선택'}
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
          {/* Left: Live Before/After Preview */}
          <div className={styles.card}>
            <div className={styles.fileHeader}>
              <div className={styles.fileInfo}>
                <IoDocumentTextOutline size={22} color="#8ab4f8" />
                <div style={{ minWidth: 0 }}>
                  <div className={styles.fileName}>{file.name}</div>
                  <div className={styles.fileMeta}>
                    {pageCount} {tGray.pagesUnit || '페이지'} · {formatBytes(file.size)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className={styles.changeFileBtn}
                disabled={converting}
                onClick={() => {
                  setFile(null);
                  setPageCount(0);
                  setDownloadUrl(null);
                  setResultSize(null);
                }}
              >
                {tGray.newFile || '다른 파일 선택'}
              </button>
            </div>

            <div className={styles.previewHeader}>
              <div className={styles.compareToggle}>
                <button
                  type="button"
                  className={`${styles.compareBtn} ${!showOriginal ? styles.compareBtnActive : ''}`}
                  onClick={() => setShowOriginal(false)}
                >
                  {tGray.previewResult || '흑백 결과'}
                </button>
                <button
                  type="button"
                  className={`${styles.compareBtn} ${showOriginal ? styles.compareBtnActive : ''}`}
                  onClick={() => setShowOriginal(true)}
                >
                  {tGray.previewOriginal || '원본 비교'}
                </button>
              </div>

              {pageCount > 1 && (
                <div className={styles.pageNav}>
                  <button
                    type="button"
                    className={styles.pageNavBtn}
                    disabled={currentPage === 0 || converting}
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
                    disabled={currentPage >= pageCount - 1 || converting}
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
                  {tGray.loading || 'PDF 페이지를 불러오는 중...'}
                </div>
              ) : (
                <>
                  <canvas ref={previewCanvasRef} className={styles.pdfCanvas} />
                  <div className={styles.previewCaption}>
                    {showOriginal
                      ? tGray.captionOriginal || '원본 컬러 페이지'
                      : tGray.captionFiltered || '실시간 흑백 변환 미리보기'}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Right: Settings Panel */}
          <div className={styles.card}>
            <div className={styles.panelTitle}>
              <IoContrastOutline size={20} color="#8ab4f8" />
              <span>{tGray.settingsTitle || '흑백 변환 옵션'}</span>
            </div>

            {/* Mode selection */}
            <div className={styles.section}>
              <span className={styles.sectionLabel}>{tGray.modeLabel || '변환 모드'}</span>
              <div className={styles.modeList}>
                <button
                  type="button"
                  className={`${styles.modeCard} ${
                    mode === 'tonerSaver' ? styles.modeCardActive : ''
                  }`}
                  onClick={() => handleModeChange('tonerSaver')}
                >
                  <div className={styles.modeTitle}>
                    {tGray.modeTonerTitle || '🖨️ 고대비 인쇄 / 잉크 절약 (추천)'}
                  </div>
                  <div className={styles.modeDesc}>
                    {tGray.modeTonerDesc ||
                      '흐린 배경과 음영을 깨끗하게 지우고 글자를 또렷하게 만들어 토너·잉크를 절약합니다.'}
                  </div>
                </button>

                <button
                  type="button"
                  className={`${styles.modeCard} ${
                    mode === 'standard' ? styles.modeCardActive : ''
                  }`}
                  onClick={() => handleModeChange('standard')}
                >
                  <div className={styles.modeTitle}>
                    {tGray.modeStandardTitle || '🎞️ 표준 흑백 (자연스러운 명암)'}
                  </div>
                  <div className={styles.modeDesc}>
                    {tGray.modeStandardDesc ||
                      '사진, 그래프, 표의 회색 톤을 자연스럽게 유지하면서 흑백으로 변환합니다.'}
                  </div>
                </button>

                <button
                  type="button"
                  className={`${styles.modeCard} ${
                    mode === 'pureBW' ? styles.modeCardActive : ''
                  }`}
                  onClick={() => handleModeChange('pureBW')}
                >
                  <div className={styles.modeTitle}>
                    {tGray.modePureTitle || '📄 순수 흑백 문서 (초선명 이진화)'}
                  </div>
                  <div className={styles.modeDesc}>
                    {tGray.modePureDesc ||
                      '글자와 선만 순수 검정으로 남기고 배경을 완전 흰색으로 정리합니다.'}
                  </div>
                </button>
              </div>
            </div>

            {/* Fine-tuning sliders */}
            <div className={styles.section}>
              <span className={styles.sectionLabel}>{tGray.tuneLabel || '세부 보정'}</span>
              <div className={styles.sliderBox}>
                {mode !== 'pureBW' ? (
                  <>
                    <div className={styles.sliderRow}>
                      <div className={styles.sliderHeader}>
                        <span>{tGray.contrastLabel || '대비 (Contrast)'}</span>
                        <span className={styles.sliderValue}>{contrast > 0 ? `+${contrast}` : contrast}</span>
                      </div>
                      <input
                        type="range"
                        min={-40}
                        max={90}
                        step={2}
                        value={contrast}
                        onChange={(e) => setContrast(Number(e.target.value))}
                        className={styles.rangeSlider}
                      />
                    </div>
                    <div className={styles.sliderRow}>
                      <div className={styles.sliderHeader}>
                        <span>{tGray.brightnessLabel || '밝기 (Brightness)'}</span>
                        <span className={styles.sliderValue}>{brightness > 0 ? `+${brightness}` : brightness}</span>
                      </div>
                      <input
                        type="range"
                        min={-40}
                        max={60}
                        step={2}
                        value={brightness}
                        onChange={(e) => setBrightness(Number(e.target.value))}
                        className={styles.rangeSlider}
                      />
                    </div>
                  </>
                ) : (
                  <div className={styles.sliderRow}>
                    <div className={styles.sliderHeader}>
                      <span>{tGray.thresholdLabel || '흑백 기준값 (Threshold)'}</span>
                      <span className={styles.sliderValue}>{threshold}</span>
                    </div>
                    <input
                      type="range"
                      min={90}
                      max={230}
                      step={5}
                      value={threshold}
                      onChange={(e) => setThreshold(Number(e.target.value))}
                      className={styles.rangeSlider}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Resolution Quality */}
            <div className={styles.section}>
              <span className={styles.sectionLabel}>{tGray.qualityLabel || '출력 해상도'}</span>
              <div className={styles.qualityGrid}>
                <button
                  type="button"
                  className={`${styles.qualityBtn} ${
                    qualityScale === 1.5 ? styles.qualityBtnActive : ''
                  }`}
                  onClick={() => setQualityScale(1.5)}
                >
                  {tGray.qualityNormal || '보통 (가벼움)'}
                </button>
                <button
                  type="button"
                  className={`${styles.qualityBtn} ${
                    qualityScale === 2.0 ? styles.qualityBtnActive : ''
                  }`}
                  onClick={() => setQualityScale(2.0)}
                >
                  {tGray.qualityHigh || '고화질 (권장)'}
                </button>
                <button
                  type="button"
                  className={`${styles.qualityBtn} ${
                    qualityScale === 2.5 ? styles.qualityBtnActive : ''
                  }`}
                  onClick={() => setQualityScale(2.5)}
                >
                  {tGray.qualityUltra || '초고화질'}
                </button>
              </div>
            </div>

            {/* Convert button */}
            <button
              type="button"
              className={styles.primaryBtn}
              disabled={converting || loading}
              onClick={handleConvertPdf}
            >
              <IoDownloadOutline size={20} />
              <span>
                {converting
                  ? (tGray.convertingBtn || '흑백 변환 중... ({current}/{total})')
                      .replace('{current}', String(progress.current))
                      .replace('{total}', String(progress.total))
                  : tGray.convertBtn || '흑백 PDF로 변환 및 다운로드'}
              </span>
            </button>

            {converting && progress.total > 0 && (
              <div className={styles.progressWrap}>
                <div className={styles.progressTrack}>
                  <div
                    className={styles.progressBar}
                    style={{ width: `${Math.round((progress.current / progress.total) * 100)}%` }}
                  />
                </div>
                <div className={styles.progressLabel}>
                  {progress.current} / {progress.total} {tGray.pagesUnit || '페이지'}
                </div>
              </div>
            )}

            {downloadUrl && resultSize !== null && !converting && (
              <div className={styles.successBox}>
                <div className={styles.successTop}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <IoCheckmarkCircleOutline size={18} />
                    <span>{tGray.successText || '흑백 PDF 변환 완료!'}</span>
                  </div>
                  <a
                    href={downloadUrl}
                    download={file.name.replace(/\.pdf$/i, '') + '_grayscale.pdf'}
                    className={styles.downloadAgainLink}
                  >
                    {tGray.downloadAgain || '다시 받기'}
                  </a>
                </div>
                <div className={styles.sizeCompare}>
                  {formatBytes(file.size)} ➔ {formatBytes(resultSize)}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
