import type { Metadata } from 'next';
import './globals.css';
import { MobileDesktopGate } from '@/components/shared/mobile-desktop-gate';
import { Providers } from '@/components/shared/providers';

export const metadata: Metadata = {
  title: 'FlowForge Workflow Automation Platform',
  description: 'Multi-tenant workflow engine with visual builder, RLS isolation, and AI assistant',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>
          <MobileDesktopGate>{children}</MobileDesktopGate>
        </Providers>
      </body>
    </html>
  );
}
