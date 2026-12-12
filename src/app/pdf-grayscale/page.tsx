import type { Metadata } from 'next';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import PdfGrayscaleClient from '@/components/PdfGrayscaleClient';

export const metadata: Metadata = {
  title: 'PDF 🖨️ 흑백 변환 (인쇄·잉크 절약용 Grayscale) | myPDF (mypdf.co.kr)',
  description:
    '서버 업로드 없이 100% 브라우저 내부에서 컬러 PDF를 인쇄·잉크 절약용 흑백 및 고대비 문서로 무료 변환합니다.',
  keywords: [
    'pdf 흑백 변환',
    'pdf 흑백',
    'pdf grayscale',
    'pdf 인쇄 절약',
    '컬러 pdf 흑백으로',
    'pdf 토너 절약',
    'mypdf',
  ],
};

export default function PdfGrayscalePage() {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--md-sys-color-background)]">
      <Navbar />
      <main className="flex-1 pt-[80px]">
        <PdfGrayscaleClient />
      </main>
      <Footer />
    </div>
  );
}
