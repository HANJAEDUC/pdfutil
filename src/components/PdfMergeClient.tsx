"use client";

import { useState, useRef, ChangeEvent, DragEvent } from 'react';
import styles from './PdfMergeClient.module.css';
import { useLanguage } from '@/lib/LanguageContext';
import {
  IoCloudUploadOutline,
  IoDownloadOutline,
  IoShieldCheckmarkOutline,
  IoDocumentTextOutline,
  IoRefreshOutline,
  IoArrowUpOutline,
  IoArrowDownOutline,
  IoTrashOutline,
  IoAddOutline,
  IoEyeOutline,
  IoSearchOutline,
  IoCloseOutline,
  IoCheckmarkDoneOutline,
} from 'react-icons/io5';
import { PDFDocument } from 'pdf-lib';

interface FileItem {
  id: string;
  file: File;
  pageCount?: number;
}

interface MergedPagePreview {
  id: string;
  sourcePageIndex: number; // 0-indexed page in mergedBaseBytesRef
  dataUrl: string;
}

export default function PdfMergeClient() {
  const { lang, t } = useLanguage();
  const [files, setFiles] = useState<FileItem[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isMerging, setIsMerging] = useState(false);
  const [isRenderingPreviews, setIsRenderingPreviews] = useState(false);
  const [previewProgress, setPreviewProgress] = useState({ current: 0, total: 0 });
  const [isRebuilding, setIsRebuilding] = useState(false);
  const [mergedPdfUrl, setMergedPdfUrl] = useState<string | null>(null);
  const [mergedFileName, setMergedFileName] = useState<string>('merged_document.pdf');
  const [mergedPreviews, setMergedPreviews] = useState<MergedPagePreview[]>([]);
  const [initialPreviews, setInitialPreviews] = useState<MergedPagePreview[]>([]);
  const [selectedPageIds, setSelectedPageIds] = useState<Set<string>>(new Set());
  const [draggedPageId, setDraggedPageId] = useState<string | null>(null);
  const [dragOverPageId, setDragOverPageId] = useState<string | null>(null);
  const [hasPageEdits, setHasPageEdits] = useState(false);
  const [previewModalPage, setPreviewModalPage] = useState<{
    displayIndex: number;
    dataUrl: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const addFileInputRef = useRef<HTMLInputElement>(null);
  const mergedBaseBytesRef = useRef<Uint8Array | null>(null);
  const mergedUrlRef = useRef<string | null>(null);
  const previewAbortRef = useRef<boolean>(false);

  const updateMergedUrl = (url: string | null) => {
    if (mergedUrlRef.current) {
      URL.revokeObjectURL(mergedUrlRef.current);
    }
    mergedUrlRef.current = url;
    setMergedPdfUrl(url);
  };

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
          reject(new Error('PDF.js library failed to initialize'));
        }
      };
      script.onerror = () => reject(new Error('Failed to load PDF.js script from CDN'));
      document.head.appendChild(script);
    });
  };

  const getPdfPageCount = async (file: File): Promise<number | undefined> => {
    try {
      const arrayBuffer = await file.arrayBuffer();
      const pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
      return pdfDoc.getPageCount();
    } catch {
      return undefined;
    }
  };

  const clearMergedState = () => {
    previewAbortRef.current = true;
    updateMergedUrl(null);
    setMergedPreviews([]);
    setInitialPreviews([]);
    setIsRenderingPreviews(false);
    setPreviewProgress({ current: 0, total: 0 });
    setSelectedPageIds(new Set());
    setHasPageEdits(false);
    setPreviewModalPage(null);
    mergedBaseBytesRef.current = null;
  };

  const handleFilesAdded = async (newFiles: FileList | File[]) => {
    const pdfFiles = Array.from(newFiles).filter(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
    );

    if (pdfFiles.length === 0) {
      alert(lang === 'ko' ? 'PDF 파일만 업로드할 수 있습니다.' : 'Please upload PDF files only.');
      return;
    }

    const items: FileItem[] = [];
    for (const file of pdfFiles) {
      const pageCount = await getPdfPageCount(file);
      items.push({
        id: Math.random().toString(36).substring(2, 9),
        file,
        pageCount,
      });
    }

    setFiles((prev) => [...prev, ...items]);
    clearMergedState();
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      handleFilesAdded(e.target.files);
      e.target.value = '';
    }
  };

  const isExternalFileDrag = (e: DragEvent<HTMLDivElement>) => {
    if (draggedPageId) return false;
    return Array.from(e.dataTransfer.types || []).includes('Files');
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!isExternalFileDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!isExternalFileDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!isExternalFileDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFilesAdded(e.dataTransfer.files);
    }
  };

  const moveUp = (index: number) => {
    if (index === 0) return;
    setFiles((prev) => {
      const next = [...prev];
      const temp = next[index];
      next[index] = next[index - 1];
      next[index - 1] = temp;
      return next;
    });
    clearMergedState();
  };

  const moveDown = (index: number) => {
    if (index === files.length - 1) return;
    setFiles((prev) => {
      const next = [...prev];
      const temp = next[index];
      next[index] = next[index + 1];
      next[index + 1] = temp;
      return next;
    });
    clearMergedState();
  };

  const removeFile = (id: string) => {
    setFiles((prev) => prev.filter((item) => item.id !== id));
    clearMergedState();
  };

  const handleReset = () => {
    setFiles([]);
    clearMergedState();
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (addFileInputRef.current) addFileInputRef.current.value = '';
  };

  // Rebuild downloadable PDF from base merged bytes using the current page order
  const rebuildMergedPdfFromOrder = async (orderedPages: MergedPagePreview[]) => {
    const baseBytes = mergedBaseBytesRef.current;
    if (!baseBytes || orderedPages.length === 0) return;

    setIsRebuilding(true);
    try {
      const srcDoc = await PDFDocument.load(baseBytes, { ignoreEncryption: true });
      const newDoc = await PDFDocument.create();
      const indices = orderedPages.map((p) => p.sourcePageIndex);
      const copiedPages = await newDoc.copyPages(srcDoc, indices);
      copiedPages.forEach((p) => newDoc.addPage(p));

      const outBytes = await newDoc.save();
      const blob = new Blob([new Uint8Array(outBytes)], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      updateMergedUrl(url);
    } catch (err) {
      console.error('Failed to rebuild reordered PDF:', err);
    } finally {
      setIsRebuilding(false);
    }
  };

  const renderPreviewsForMergedPdf = async (pdfBytes: Uint8Array) => {
    previewAbortRef.current = false;
    setIsRenderingPreviews(true);
    setPreviewProgress({ current: 0, total: 0 });
    try {
      const pdfjsLib = await getPdfJsLib();
      if (previewAbortRef.current) return;

      // Pass a copy so pdf.js worker transfer doesn't detach mergedBaseBytesRef
      const loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice() });
      const pdfDoc = await loadingTask.promise;
      if (previewAbortRef.current) return;

      const numPages = pdfDoc.numPages;
      setPreviewProgress({ current: 0, total: numPages });

      const previews: MergedPagePreview[] = [];
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');

      for (let i = 1; i <= numPages; i++) {
        if (previewAbortRef.current) break;

        const page = await pdfDoc.getPage(i);
        // Fast crisp thumbnail scale (0.55 is ~30% faster than 0.65 and sharp at 170px)
        const viewport = page.getViewport({ scale: 0.55 });

        canvas.height = Math.floor(viewport.height);
        canvas.width = Math.floor(viewport.width);

        if (context) {
          context.fillStyle = '#ffffff';
          context.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: context, viewport }).promise;
          previews.push({
            id: `page-${i}-${Math.random().toString(36).slice(2, 7)}`,
            sourcePageIndex: i - 1,
            dataUrl: canvas.toDataURL('image/jpeg', 0.8),
          });
        }

        setPreviewProgress({ current: i, total: numPages });
        // Stream thumbnails progressively so user sees pages appear immediately
        if (i <= 4 || i % 3 === 0 || i === numPages) {
          setMergedPreviews([...previews]);
        }
      }

      canvas.width = 0;
      canvas.height = 0;
      if (!previewAbortRef.current) {
        setMergedPreviews(previews);
        setInitialPreviews(previews);
      }
    } catch (err) {
      console.error('Failed to render previews for merged PDF:', err);
    } finally {
      setIsRenderingPreviews(false);
    }
  };

  const mergePdfs = async () => {
    if (files.length < 2) {
      alert(
        lang === 'ko'
          ? '병합하려면 최소 2개 이상의 PDF 파일을 추가해 주세요.'
          : 'Please add at least 2 PDF files to merge.'
      );
      return;
    }

    setIsMerging(true);
    clearMergedState();
    try {
      const mergedPdf = await PDFDocument.create();

      for (const item of files) {
        const arrayBuffer = await item.file.arrayBuffer();
        const pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
        const copiedPages = await mergedPdf.copyPages(pdfDoc, pdfDoc.getPageIndices());
        copiedPages.forEach((page) => mergedPdf.addPage(page));
      }

      const mergedPdfBytes = await mergedPdf.save();
      mergedBaseBytesRef.current = mergedPdfBytes;

      const blob = new Blob([new Uint8Array(mergedPdfBytes)], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);

      const firstBase = files[0].file.name.replace(/\.pdf$/i, '');
      setMergedFileName(`${firstBase}_merged.pdf`);
      // Set rendering state in the exact same batch so the progress message appears with zero delay
      setIsRenderingPreviews(true);
      setPreviewProgress({ current: 0, total: mergedPdf.getPageCount() });
      updateMergedUrl(url);
      setIsMerging(false);

      // Start progressive preview rendering immediately without blocking UI
      void renderPreviewsForMergedPdf(mergedPdfBytes);
    } catch (err: any) {
      console.error('Failed to merge PDFs:', err);
      alert(`Error merging PDFs: ${err?.message || 'Please check your files.'}`);
      setIsMerging(false);
    }
  };

  // Drag & Drop reordering for merged page thumbnails
  const handlePageDragStart = (e: DragEvent<HTMLDivElement>, id: string) => {
    e.stopPropagation();
    setDraggedPageId(id);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', id);
  };

  const handlePageDragOver = (e: DragEvent<HTMLDivElement>, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (draggedPageId && draggedPageId !== id) {
      setDragOverPageId(id);
    }
  };

  const handlePageDrop = (e: DragEvent<HTMLDivElement>, targetId: string) => {
    e.preventDefault();
    e.stopPropagation();
    const sourceId = draggedPageId;
    setDraggedPageId(null);
    setDragOverPageId(null);

    if (!sourceId || sourceId === targetId) return;

    const fromIdx = mergedPreviews.findIndex((p) => p.id === sourceId);
    const toIdx = mergedPreviews.findIndex((p) => p.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;

    const next = [...mergedPreviews];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);

    setMergedPreviews(next);
    setHasPageEdits(true);
    rebuildMergedPdfFromOrder(next);
  };

  const handlePageDragEnd = () => {
    setDraggedPageId(null);
    setDragOverPageId(null);
  };

  // Page selection & deletion
  const togglePageSelection = (id: string) => {
    setSelectedPageIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleSelectAll = () => {
    if (selectedPageIds.size === mergedPreviews.length) {
      setSelectedPageIds(new Set());
    } else {
      setSelectedPageIds(new Set(mergedPreviews.map((p) => p.id)));
    }
  };

  const handleDeleteSinglePage = (id: string) => {
    if (mergedPreviews.length <= 1) {
      alert(
        lang === 'ko'
          ? '최소 1개 이상의 페이지는 남아 있어야 합니다.'
          : 'At least 1 page must remain in the PDF.'
      );
      return;
    }

    const next = mergedPreviews.filter((p) => p.id !== id);
    setMergedPreviews(next);
    setSelectedPageIds((prev) => {
      const copy = new Set(prev);
      copy.delete(id);
      return copy;
    });
    setHasPageEdits(true);
    rebuildMergedPdfFromOrder(next);
  };

  const handleDeleteSelectedPages = () => {
    if (selectedPageIds.size === 0) return;
    const remaining = mergedPreviews.filter((p) => !selectedPageIds.has(p.id));
    if (remaining.length === 0) {
      alert(
        lang === 'ko'
          ? '모든 페이지를 삭제할 수 없습니다. 최소 1개 페이지를 남겨주세요.'
          : 'Cannot delete all pages. Please keep at least 1 page.'
      );
      return;
    }

    setMergedPreviews(remaining);
    setSelectedPageIds(new Set());
    setHasPageEdits(true);
    rebuildMergedPdfFromOrder(remaining);
  };

  const handleRestoreInitialPages = () => {
    if (initialPreviews.length === 0) return;
    setMergedPreviews(initialPreviews);
    setSelectedPageIds(new Set());
    setHasPageEdits(false);
    rebuildMergedPdfFromOrder(initialPreviews);
  };

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <span className={styles.badgeTitle}>{t.badge}</span>
        <h1 className={styles.title}>{t.pdfmerge.title}</h1>
        <p className={styles.subtitle}>{t.pdfmerge.subtitle}</p>
      </header>

      {/* Privacy Banner */}
      <div className={styles.privacyBanner}>
        <IoShieldCheckmarkOutline size={20} />
        <span>{t.privacy.banner}</span>
      </div>

      {/* Empty Dropzone */}
      {files.length === 0 && (
        <div
          className={`${styles.dropzone} ${isDragOver ? styles.dropzoneActive : ''}`}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
        >
          <IoCloudUploadOutline size={54} className={styles.uploadIcon} />
          <div className={styles.dropText}>{t.pdfmerge.dropText}</div>
          <div className={styles.subText}>{t.pdfmerge.subText}</div>
          <button className={styles.selectBtn}>{t.pdfmerge.selectBtn}</button>
          <input
            type="file"
            accept=".pdf,application/pdf"
            multiple
            ref={fileInputRef}
            onChange={handleFileChange}
            className={styles.hiddenInput}
          />
        </div>
      )}

      {/* File List & Controls with Drag & Drop Overlay Support */}
      {files.length > 0 && (
        <div
          className={styles.listContainer}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          {isDragOver && (
            <div className={styles.dragOverlay}>
              <IoCloudUploadOutline size={48} />
              <span>{t.pdfmerge.dragOverlayText}</span>
            </div>
          )}

          <div className={styles.optionsBar}>
            <div className={styles.fileSummary}>
              <IoDocumentTextOutline size={22} color="#4285f4" />
              <span>{t.pdfmerge.summary.replace('{count}', String(files.length))}</span>
              <span className={styles.dragTip}>{t.pdfmerge.dragTip}</span>
            </div>
            <div className={styles.actionsRight}>
              <button
                onClick={() => addFileInputRef.current?.click()}
                className={styles.addBtn}
              >
                <IoAddOutline size={18} />
                {t.pdfmerge.addFiles}
              </button>
              <input
                type="file"
                accept=".pdf,application/pdf"
                multiple
                ref={addFileInputRef}
                onChange={handleFileChange}
                className={styles.hiddenInput}
              />
              <button onClick={handleReset} className={styles.resetBtn}>
                <IoRefreshOutline size={16} />
                {t.pdfmerge.reset}
              </button>
            </div>
          </div>

          {/* Files List */}
          <div className={styles.fileList}>
            {files.map((item, index) => (
              <div key={item.id} className={styles.fileItem}>
                <div className={styles.itemLeft}>
                  <span className={styles.badgeIndex}>{index + 1}</span>
                  <div className={styles.itemDetails}>
                    <div className={styles.fileName}>{item.file.name}</div>
                    <div className={styles.fileSubText}>
                      {formatSize(item.file.size)}
                      {item.pageCount !== undefined && ` • ${item.pageCount} ${t.pdf2jpg.pageLabel}`}
                    </div>
                  </div>
                </div>

                <div className={styles.itemControls}>
                  <button
                    onClick={() => moveUp(index)}
                    disabled={index === 0}
                    className={styles.ctrlBtn}
                    title={t.pdfmerge.moveUp}
                  >
                    <IoArrowUpOutline size={18} />
                  </button>
                  <button
                    onClick={() => moveDown(index)}
                    disabled={index === files.length - 1}
                    className={styles.ctrlBtn}
                    title={t.pdfmerge.moveDown}
                  >
                    <IoArrowDownOutline size={18} />
                  </button>
                  <button
                    onClick={() => removeFile(item.id)}
                    className={`${styles.ctrlBtn} ${styles.deleteBtn}`}
                    title={t.pdfmerge.delete}
                  >
                    <IoTrashOutline size={18} />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Mini Drag & Drop Add Target */}
          <div
            className={styles.miniDropzone}
            onClick={() => addFileInputRef.current?.click()}
          >
            <IoAddOutline size={20} />
            <span>{t.pdfmerge.miniDrop}</span>
          </div>

          {/* Merge Action Area */}
          {!mergedPdfUrl ? (
            <button
              onClick={mergePdfs}
              disabled={isMerging || files.length < 2}
              className={styles.mergeMainBtn}
            >
              {isMerging ? (
                <span>{t.pdfmerge.merging}</span>
              ) : (
                <>
                  <IoDocumentTextOutline size={20} />
                  <span>{t.pdfmerge.mergeBtn.replace('{count}', String(files.length))}</span>
                </>
              )}
            </button>
          ) : (
            <>
              <div className={styles.successBox}>
                <div className={styles.successText}>{t.pdfmerge.successText}</div>
                {isRenderingPreviews && (
                  <div className={styles.successPreviewNotice}>
                    <span className={styles.miniSpinner} />
                    <span>
                      {lang === 'ko'
                        ? `아래에서 병합 결과 미리보기 생성 중... (${previewProgress.current} / ${previewProgress.total} 페이지) · 순서 변경 및 삭제 가능`
                        : `Generating page previews below... (${previewProgress.current} / ${previewProgress.total})`}
                    </span>
                  </div>
                )}
                {hasPageEdits && (
                  <span className={styles.editedBadge}>
                    {isRebuilding
                      ? lang === 'ko'
                        ? '변경된 페이지 반영 중...'
                        : 'Updating PDF...'
                      : lang === 'ko'
                      ? `편집 반영 완료 (총 ${mergedPreviews.length}페이지)`
                      : `Edits applied (${mergedPreviews.length} pages)`}
                  </span>
                )}
                <a
                  href={mergedPdfUrl}
                  download={mergedFileName}
                  className={styles.downloadBtn}
                  style={{
                    pointerEvents: isRebuilding ? 'none' : 'auto',
                    opacity: isRebuilding ? 0.6 : 1,
                  }}
                >
                  <IoDownloadOutline size={22} />
                  {t.pdfmerge.downloadBtn}
                </a>
              </div>

              {/* Merged PDF Page Previews with Progress, Drag Reorder & Multi-Select Delete */}
              {(isRenderingPreviews || mergedPreviews.length > 0) && (
                <div className={styles.previewSection}>
                  <div className={styles.previewHeader}>
                    <div className={styles.previewTitle}>
                      <IoEyeOutline size={22} color="#36b27e" />
                      <span>
                        {t.pdfmerge.previewTitle.replace(
                          '{count}',
                          String(
                            isRenderingPreviews && previewProgress.total > 0
                              ? previewProgress.total
                              : mergedPreviews.length
                          )
                        )}
                      </span>
                    </div>
                    <span className={styles.previewSub}>{t.pdfmerge.previewSub}</span>
                  </div>

                  {isRenderingPreviews && (
                    <div className={styles.previewProgressBox}>
                      <div className={styles.previewProgressTop}>
                        <div className={styles.previewProgressLeft}>
                          <span className={styles.miniSpinner} />
                          <span>
                            {lang === 'ko'
                              ? '병합 결과 미리보기 생성 중...'
                              : lang === 'de'
                              ? 'Seitenvorschau wird erstellt...'
                              : 'Generating merged page previews...'}
                          </span>
                        </div>
                        <div className={styles.previewProgressRight}>
                          <span>
                            {previewProgress.total > 0
                              ? `${previewProgress.current} / ${previewProgress.total}`
                              : '...'}
                          </span>
                          <button
                            type="button"
                            className={styles.skipPreviewBtn}
                            onClick={() => {
                              previewAbortRef.current = true;
                              setIsRenderingPreviews(false);
                            }}
                          >
                            {lang === 'ko' ? '중단' : 'Stop'}
                          </button>
                        </div>
                      </div>
                      <div className={styles.previewProgressTrack}>
                        <div
                          className={styles.previewProgressFill}
                          style={{
                            width:
                              previewProgress.total > 0
                                ? `${Math.round(
                                    (previewProgress.current / previewProgress.total) * 100
                                  )}%`
                                : '15%',
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Organizer Toolbar */}
                  <div className={styles.previewToolbar}>
                    <span className={styles.toolbarHint}>
                      {lang === 'ko'
                        ? '💡 페이지를 드래그해 순서를 바꾸고, 체크박스로 선택하거나 🗑️ 버튼으로 삭제하세요.'
                        : lang === 'de'
                        ? '💡 Seiten per Drag & Drop neu ordnen oder auswählen und löschen.'
                        : '💡 Drag pages to reorder, or select pages with checkboxes to delete.'}
                    </span>

                    <div className={styles.toolbarActions}>
                      <button
                        type="button"
                        className={styles.toolbarBtn}
                        onClick={handleToggleSelectAll}
                      >
                        <IoCheckmarkDoneOutline size={15} />
                        {selectedPageIds.size === mergedPreviews.length
                          ? lang === 'ko'
                            ? '선택 해제'
                            : 'Deselect All'
                          : lang === 'ko'
                          ? '전체 선택'
                          : 'Select All'}
                      </button>

                      <button
                        type="button"
                        className={`${styles.toolbarBtn} ${styles.toolbarDeleteBtn}`}
                        disabled={selectedPageIds.size === 0}
                        onClick={handleDeleteSelectedPages}
                      >
                        <IoTrashOutline size={15} />
                        {lang === 'ko'
                          ? `선택 삭제 (${selectedPageIds.size})`
                          : `Delete Selected (${selectedPageIds.size})`}
                      </button>

                      {hasPageEdits && (
                        <button
                          type="button"
                          className={styles.toolbarBtn}
                          onClick={handleRestoreInitialPages}
                        >
                          <IoRefreshOutline size={15} />
                          {lang === 'ko' ? '원래대로' : 'Restore'}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className={styles.previewGrid}>
                    {mergedPreviews.map((p, idx) => {
                      const isSelected = selectedPageIds.has(p.id);
                      const isDragging = draggedPageId === p.id;
                      const isDragOverCard = dragOverPageId === p.id;

                      return (
                        <div
                          key={p.id}
                          draggable
                          onDragStart={(e) => handlePageDragStart(e, p.id)}
                          onDragOver={(e) => handlePageDragOver(e, p.id)}
                          onDrop={(e) => handlePageDrop(e, p.id)}
                          onDragEnd={handlePageDragEnd}
                          className={`${styles.previewCard} ${
                            isSelected ? styles.previewCardSelected : ''
                          } ${isDragging ? styles.previewCardDragging : ''} ${
                            isDragOverCard ? styles.previewCardDragOver : ''
                          }`}
                        >
                          <div className={styles.previewCardHeader}>
                            <label
                              className={styles.cardHeaderLeft}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <input
                                type="checkbox"
                                className={styles.pageCheckbox}
                                checked={isSelected}
                                onChange={() => togglePageSelection(p.id)}
                              />
                              <span>
                                {idx + 1} {t.pdf2jpg.pageLabel}
                              </span>
                            </label>
                            <button
                              type="button"
                              className={styles.cardDeleteBtn}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteSinglePage(p.id);
                              }}
                              title={t.pdfmerge.delete}
                              aria-label="Delete page"
                            >
                              <IoTrashOutline size={15} />
                            </button>
                          </div>

                          <div
                            className={styles.previewImgWrapper}
                            onClick={() =>
                              setPreviewModalPage({ displayIndex: idx + 1, dataUrl: p.dataUrl })
                            }
                            title={t.pdf2jpg.zoomIn}
                          >
                            <img
                              src={p.dataUrl}
                              alt={`Page ${idx + 1}`}
                              className={styles.previewImg}
                              draggable={false}
                            />
                            <div className={styles.zoomOverlay}>
                              <IoSearchOutline size={24} />
                              <span>{t.pdf2jpg.zoomIn}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Lightbox Preview Modal for Merged PDF Pages */}
      {previewModalPage && (
        <div className={styles.modalOverlay} onClick={() => setPreviewModalPage(null)}>
          <div className={styles.modalContent} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <div className={styles.modalTitle}>
                {t.pdfmerge.modalTitle.replace('{page}', String(previewModalPage.displayIndex))}
              </div>
              <div className={styles.modalActions}>
                {mergedPdfUrl && (
                  <a
                    href={mergedPdfUrl}
                    download={mergedFileName}
                    className={styles.modalDlBtn}
                  >
                    <IoDownloadOutline size={18} />
                    {t.pdf2jpg.modalDownload}
                  </a>
                )}
                <button
                  className={styles.modalCloseBtn}
                  onClick={() => setPreviewModalPage(null)}
                  aria-label={t.pdf2jpg.close}
                >
                  <IoCloseOutline size={24} />
                </button>
              </div>
            </div>
            <div className={styles.modalBody}>
              <img
                src={previewModalPage.dataUrl}
                alt={`Merged Page ${previewModalPage.displayIndex}`}
                className={styles.modalImg}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
