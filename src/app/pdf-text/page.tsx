import type { Metadata } from 'next';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import PdfTextClient from '@/components/PdfTextClient';

export const metadata: Metadata = {
  title: 'PDF ✏️ 텍스트 추가 / 작성 (PDF Text Editor) | myPDF (mypdf.co.kr)',
  description:
    '서버 업로드 없이 100% 브라우저 내부에서 PDF 문서 원하는 위치에 한글·영문 텍스트, 날짜, 체크표시를 자유롭게 입력하고 크기·색상·폰트를 편집합니다.',
  keywords: [
    'pdf 텍스트 추가',
    'pdf 글자 입력',
    'pdf 작성',
    'pdf 편집',
    'pdf text editor',
    'pdf 양식 작성',
    'mypdf',
  ],
};

export default function PdfTextPage() {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--md-sys-color-background)]">
      <Navbar />
      <main className="flex-1 pt-[80px]">
        <PdfTextClient />
      </main>
      <Footer />
    </div>
  );
}
