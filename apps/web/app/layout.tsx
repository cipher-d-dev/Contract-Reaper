import type { ReactNode } from 'react';

export const metadata = {
  title: 'ContractReaper',
  description: 'Find the business-rule failures your happy-path tests missed.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
