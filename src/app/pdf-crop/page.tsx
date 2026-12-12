import type { Metadata } from 'next';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import PdfCropClient from '@/components/PdfCropClient';

export const metadata: Metadata = {
  title: 'PDF ✂️ 여백 자르기 (PDF Crop) | myPDF (mypdf.co.kr)',
  description:
    '서버 업로드 없이 100% 브라우저 내부에서 스캔본·강의자료 PDF의 불필요한 여백을 드래그하거나 자동 감지해 무료로 깔끔하게 잘라냅니다.',
  keywords: [
    'pdf 여백 자르기',
    'pdf 자르기',
    'pdf crop',
    'pdf 여백 제거',
    '무료 pdf 자르기',
    '스캔 pdf 여백 제거',
    'mypdf',
  ],
};

export default function PdfCropPage() {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--md-sys-color-background)]">
      <Navbar />
      <main className="flex-1 pt-[80px]">
        <PdfCropClient />
      </main>
      <Footer />
    </div>
  );
}
