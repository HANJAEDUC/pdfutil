import type { Metadata } from 'next';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import PdfRedactClient from '@/components/PdfRedactClient';

export const metadata: Metadata = {
  title: 'PDF 🛡️ 민감정보 가리기 / 마스킹 (PDF Redact) | myPDF (mypdf.co.kr)',
  description:
    '서버 업로드 없이 100% 브라우저 내부에서 주민번호·계좌번호·주소·금액을 검은 박스나 모자이크로 가리고 텍스트 복사도 불가능하게 영구 삭제 저장합니다.',
  keywords: [
    'pdf 민감정보 가리기',
    'pdf 마스킹',
    'pdf redact',
    'pdf 개인정보 가리기',
    'pdf 주민번호 가리기',
    'pdf 모자이크',
    'mypdf',
  ],
};

export default function PdfRedactPage() {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--md-sys-color-background)]">
      <Navbar />
      <main className="flex-1 pt-[80px]">
        <PdfRedactClient />
      </main>
      <Footer />
    </div>
  );
}
