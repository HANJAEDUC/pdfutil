"use client";

import { useRef, useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLanguage } from '@/lib/LanguageContext';
import { Language } from '@/lib/translations';
import styles from './Navbar.module.css';
import {
  IoChevronBack,
  IoChevronForward,
  IoMailOutline,
  IoGridOutline,
  IoChevronDown,
  IoSearchOutline,
} from 'react-icons/io5';

interface ToolItem {
  key: string;
  name: string;
  href: string;
  categoryKey: 'catPrimary' | 'catOrganize' | 'catSecurity';
}

const PRIMARY_LINKS = [
  { key: 'pdf2jpg', href: '/pdf-to-jpg', label: 'pdf2jpg' },
  { key: 'pdfmerge', href: '/pdf-merge', label: 'pdfmerge' },
  { key: 'pdfextract', href: '/pdf-extract', label: 'pdfextract' },
  { key: 'pdfpasswd', href: '/pdf-passwd', label: 'pdfpasswd' },
  { key: 'pdfcompress', href: '/pdf-compress', label: 'pdfcompress' },
  { key: 'pdf2word', href: '/pdf-to-word', label: 'pdf2word' },
  { key: 'pdfpng', href: '/pdf-to-png', label: 'pdf2png' },
  { key: 'pdflogo', href: '/pdf-logo', label: 'pdflogo' },
  { key: 'pdfrotate', href: '/pdf-rotate', label: 'pdfrotate' },
  { key: 'pdfpages', href: '/pdf-pages', label: 'pdfpages' },
  { key: 'pdfcrop', href: '/pdf-crop', label: 'pdfcrop' },
  { key: 'pdfgrayscale', href: '/pdf-grayscale', label: 'pdfgrayscale' },
  { key: 'pdfnup', href: '/pdf-nup', label: 'pdfnup' },
  { key: 'pdfunlock', href: '/pdf-unlock', label: 'pdfunlock' },
  { key: 'pdfwatermark', href: '/pdf-watermark', label: 'pdfwatermark' },
  { key: 'pdfredact', href: '/pdf-redact', label: 'pdfredact' },
  { key: 'pdftext', href: '/pdf-text', label: 'pdftext' },
  { key: 'pdfsign', href: '/pdf-sign', label: 'pdfsign' },
  { key: 'img2pdf', href: '/image-to-pdf', label: 'img2pdf' },
];

export default function Navbar() {
  const pathname = usePathname();
  const { lang, setLang, t } = useLanguage();
  const scrollRef = useRef<HTMLDivElement>(null);
  const navContainerRef = useRef<HTMLDivElement>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const checkScroll = () => {
    if (scrollRef.current) {
      const { scrollLeft, scrollWidth, clientWidth } = scrollRef.current;
      setCanScrollLeft(scrollLeft > 0);
      setCanScrollRight(scrollLeft < scrollWidth - clientWidth - 2);
    }
  };

  useEffect(() => {
    checkScroll();
    window.addEventListener('resize', checkScroll);
    return () => window.removeEventListener('resize', checkScroll);
  }, []);

  // Auto-scroll active link into view when route changes
  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>(`.${styles.activeLink}`);
    if (activeEl) {
      activeEl.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
    checkScroll();
  }, [pathname]);

  // Convert vertical mouse wheel to horizontal scroll on the menu strip
  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    const handleWheel = (e: WheelEvent) => {
      if (container.scrollWidth <= container.clientWidth) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        container.scrollLeft += e.deltaY;
        checkScroll();
      }
    };
    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleWheel);
  }, []);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (navContainerRef.current && !navContainerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const scroll = (direction: 'left' | 'right') => {
    if (scrollRef.current) {
      const scrollAmount = 300;
      scrollRef.current.scrollBy({
        left: direction === 'left' ? -scrollAmount : scrollAmount,
        behavior: 'smooth'
      });
    }
  };

  const getToolDisplayName = (key: string, defaultName: string) => {
    return (t as any).toolNames?.[key] || defaultName;
  };

  const allToolsList: ToolItem[] = [
    // Column 1: Primary
    { key: 'pdfcompress', name: getToolDisplayName('pdfcompress', 'PDF 🗜️ 용량 압축'), href: '/pdf-compress', categoryKey: 'catPrimary' },
    { key: 'pdf2jpg', name: getToolDisplayName('pdf2jpg', 'pdf2jpg'), href: '/pdf-to-jpg', categoryKey: 'catPrimary' },
    { key: 'pdf2word', name: getToolDisplayName('pdf2word', 'pdf2word'), href: '/pdf-to-word', categoryKey: 'catPrimary' },
    { key: 'pdfmerge', name: getToolDisplayName('pdfmerge', 'pdfmerge'), href: '/pdf-merge', categoryKey: 'catPrimary' },
    { key: 'pdfextract', name: getToolDisplayName('pdfextract', 'pdfextract'), href: '/pdf-extract', categoryKey: 'catPrimary' },
    { key: 'pdfpasswd', name: getToolDisplayName('pdfpasswd', 'pdfpasswd'), href: '/pdf-passwd', categoryKey: 'catPrimary' },

    // Column 2: Organize
    { key: 'pdflogo', name: getToolDisplayName('pdflogo', getToolDisplayName('pdfxxx', 'pdflogo (PDF 🏷️ LOGO)')), href: '/pdf-logo', categoryKey: 'catOrganize' },
    { key: 'pdfpng', name: getToolDisplayName('pdfpng', getToolDisplayName('pdfxxxx', 'PDF ➡️ PNG')), href: '/pdf-to-png', categoryKey: 'catPrimary' },
    { key: 'pdfrotate', name: getToolDisplayName('pdfrotate', 'pdfrotate'), href: '/pdf-rotate', categoryKey: 'catOrganize' },
    { key: 'pdfpages', name: getToolDisplayName('pdfpages', 'pdfpages (PDF 🔢 페이지 번호)'), href: '/pdf-pages', categoryKey: 'catOrganize' },
    { key: 'pdfcrop', name: getToolDisplayName('pdfcrop', 'pdfcrop (PDF ✂️ 여백 자르기)'), href: '/pdf-crop', categoryKey: 'catOrganize' },
    { key: 'pdfgrayscale', name: getToolDisplayName('pdfgrayscale', 'pdfgrayscale (PDF 🖨️ 흑백 변환)'), href: '/pdf-grayscale', categoryKey: 'catOrganize' },
    { key: 'pdfnup', name: getToolDisplayName('pdfnup', 'pdfnup (PDF 📑 2in1/4in1 모아찍기)'), href: '/pdf-nup', categoryKey: 'catOrganize' },
    { key: 'pdftext', name: getToolDisplayName('pdftext', 'pdftext (PDF ✏️ 텍스트 추가)'), href: '/pdf-text', categoryKey: 'catOrganize' },

    // Column 3: Security & Utils
    { key: 'pdfunlock', name: getToolDisplayName('pdfunlock', 'pdfunlock'), href: '/pdf-unlock', categoryKey: 'catSecurity' },
    { key: 'pdfwatermark', name: getToolDisplayName('pdfwatermark', 'pdfwatermark'), href: '/pdf-watermark', categoryKey: 'catSecurity' },
    { key: 'pdfredact', name: getToolDisplayName('pdfredact', 'pdfredact (PDF 🛡️ 민감정보 가리기)'), href: '/pdf-redact', categoryKey: 'catSecurity' },
    { key: 'pdfsign', name: getToolDisplayName('pdfsign', getToolDisplayName('pdfxxxxxxxx', 'PDF ✍️ 서명 추가')), href: '/pdf-sign', categoryKey: 'catSecurity' },
    { key: 'img2pdf', name: getToolDisplayName('img2pdf', getToolDisplayName('pdfxxxxxxxxx', 'JPG/PNG ➡️ PDF')), href: '/image-to-pdf', categoryKey: 'catSecurity' },
  ];

  const filteredTools = allToolsList.filter((item) =>
    item.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <nav className={styles.navbar} ref={navContainerRef}>
      <div className={styles.inner}>
        {/* Left: Logo + All PDF Tools Dropdown */}
        <div className={styles.leftGroup}>
          <Link href="/" className={styles.logo} onClick={() => setIsOpen(false)}>
            <span style={{ color: '#e3e3e3', fontWeight: 600, letterSpacing: '-0.5px', marginRight: '1px' }}>my</span>
            <div style={{ display: 'flex', alignItems: 'center', letterSpacing: '-0.5px' }}>
              <span style={{ color: '#4285F4' }}>P</span>
              <span style={{ color: '#EA4335' }}>D</span>
              <span style={{ color: '#FBBC04' }}>F</span>
            </div>
          </Link>

          {/* 1. Dropdown Menu (Dynamic Multi-language Label) */}
          <div className={styles.dropdownContainer}>
            <button
              className={`${styles.megaBtn} ${isOpen ? styles.megaBtnActive : ''}`}
              onClick={() => setIsOpen(!isOpen)}
            >
              <IoGridOutline size={18} />
              <span>{(t.nav as any).allToolsBtn || 'All PDF Tools ▾'}</span>
              <IoChevronDown
                size={14}
                style={{
                  transform: isOpen ? 'rotate(180deg)' : 'none',
                  transition: 'transform 0.2s',
                }}
              />
            </button>

            {isOpen && (
              <div className={styles.megaMenuWrapper}>
                <div className={styles.searchHeader}>
                  <IoSearchOutline size={20} color="#8ab4f8" />
                  <input
                    type="text"
                    className={styles.searchInput}
                    placeholder={(t.nav as any).searchPlaceholder || 'Search PDF tools...'}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    autoFocus
                  />
                </div>

                <div className={styles.megaMenu}>
                  {/* Column 1: Primary Tools */}
                  <div className={styles.menuColumn}>
                    <div className={styles.columnTitle}>{(t.nav as any).catPrimary || 'Primary Tools'}</div>
                    {filteredTools.filter((t) => t.categoryKey === 'catPrimary').map((t) => (
                      <Link
                        key={t.href}
                        href={t.href}
                        className={`${styles.menuItem} ${pathname === t.href ? styles.menuItemActive : ''}`}
                        onClick={() => setIsOpen(false)}
                      >
                        <span>{t.name}</span>
                      </Link>
                    ))}
                  </div>

                  {/* Column 2: Edit & Organize */}
                  <div className={styles.menuColumn}>
                    <div className={styles.columnTitle}>{(t.nav as any).catOrganize || 'PDF Organize'}</div>
                    {filteredTools.filter((t) => t.categoryKey === 'catOrganize').map((t) => (
                      <Link
                        key={t.href}
                        href={t.href}
                        className={`${styles.menuItem} ${pathname === t.href ? styles.menuItemActive : ''}`}
                        onClick={() => setIsOpen(false)}
                      >
                        <span>{t.name}</span>
                      </Link>
                    ))}
                  </div>

                  {/* Column 3: Security & Utils */}
                  <div className={styles.menuColumn}>
                    <div className={styles.columnTitle}>{(t.nav as any).catSecurity || 'Security & Utils'}</div>
                    {filteredTools.filter((t) => t.categoryKey === 'catSecurity').map((t) => (
                      <Link
                        key={t.href}
                        href={t.href}
                        className={`${styles.menuItem} ${pathname === t.href ? styles.menuItemActive : ''}`}
                        onClick={() => setIsOpen(false)}
                      >
                        <span>{t.name}</span>
                      </Link>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Center: Horizontally Scrollable Tool Links */}
        <div className={styles.linksScrollWrapper}>
          {canScrollLeft && (
            <button
              className={`${styles.navArrow} ${styles.leftArrow}`}
              onClick={() => scroll('left')}
              aria-label="Scroll left"
            >
              <IoChevronBack size={18} />
            </button>
          )}

          <div
            className={`${styles.linksScrollTrack} ${canScrollLeft ? styles.fadeLeft : ''} ${canScrollRight ? styles.fadeRight : ''}`}
            ref={scrollRef}
            onScroll={checkScroll}
          >
            {PRIMARY_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                title={getToolDisplayName(item.key, item.label)}
                className={`${styles.link} ${pathname === item.href ? styles.activeLink : ''}`}
                onClick={() => setIsOpen(false)}
              >
                {item.label}
              </Link>
            ))}
          </div>

          {canScrollRight && (
            <button
              className={`${styles.navArrow} ${styles.rightArrow}`}
              onClick={() => scroll('right')}
              aria-label="Scroll right"
            >
              <IoChevronForward size={18} />
            </button>
          )}
        </div>

        {/* Right: Feedback + Language */}
        <div className={styles.rightGroup}>
          <div className={`${styles.feedbackWrapper} ${styles.desktopOnly}`}>
            <a
              href="mailto:hanjaeduc@gmail.com?subject=Suggestions for Improvement"
              className={styles.feedbackPill}
              aria-label="Send Feedback"
            >
              <IoMailOutline size={20} />
              <span className={styles.feedbackEmailText}>
                ✉️ {t.nav.feedback} (hanjaeduc@gmail.com)
              </span>
            </a>
          </div>

          <select
            className={styles.langSelect}
            value={lang}
            onChange={(e) => setLang(e.target.value as Language)}
            aria-label="Select Language"
          >
            <option value="ko">🇰🇷 한국어</option>
            <option value="en">🇺🇸 English</option>
            <option value="de">🇩🇪 Deutsch</option>
          </select>
        </div>
      </div>

      <button
        className={`${styles.iconLink} ${styles.mobileFixedMail}`}
        aria-label="Send Feedback"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          window.location.href = "mailto:hanjaeduc@gmail.com?subject=Suggestions for Improvement";
        }}
      >
        <IoMailOutline size={24} />
      </button>
    </nav>
  );
}
