import type { Metadata } from 'next';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import PdfNupClient from '@/components/PdfNupClient';

export const metadata: Metadata = {
  title: 'PDF 📑 2in1 / 4in1 모아찍기 (N-up) | myPDF (mypdf.co.kr)',
  description:
    '서버 업로드 없이 100% 브라우저 내부에서 PDF 여러 페이지를 A4 한 장에 2면·4면·6면·9면으로 화질 저하 없이 무료로 모아 배치합니다.',
  keywords: [
    'pdf 모아찍기',
    'pdf 2in1',
    'pdf 4in1',
    'pdf n-up',
    'pdf 한장에 여러페이지',
    '강의자료 모아찍기',
    'mypdf',
  ],
};

export default function PdfNupPage() {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--md-sys-color-background)]">
      <Navbar />
      <main className="flex-1 pt-[80px]">
        <PdfNupClient />
      </main>
      <Footer />
    </div>
  );
}
