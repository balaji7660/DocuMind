'use client';

import { Loader2 } from 'lucide-react';
import { Suspense } from 'react';
import { ChatWorkspace } from '@/components/chat/ChatWorkspace';
import { AppShell } from '@/components/layout/AppShell';

export default function ChatPage() {
  return (
    <AppShell fullBleed>
      <Suspense
        fallback={
          <div className="flex h-full items-center justify-center text-sm text-slate-500">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-blue-600" />
            Loading chat workspace...
          </div>
        }
      >
        <ChatWorkspace />
      </Suspense>
    </AppShell>
  );
}
