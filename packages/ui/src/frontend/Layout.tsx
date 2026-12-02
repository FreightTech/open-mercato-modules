import * as React from 'react'
import { FlashMessages } from '../backend/FlashMessages'

export function FrontendLayout({ header, footer, children }: { header?: React.ReactNode; footer?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="min-h-svh flex flex-col">
      <FlashMessages />
      {header ? <div className="border-b bg-background/60">{header}</div> : null}
      <div className="flex-1 min-h-0">{children}</div>
      {/* `empty:hidden`: the app's footer draws nothing on most pages, and its border alone made the page 1px taller than
          the window. The window got a scrollbar of its own, and every panel that hides it (the bell, version history, a
          full screen) moved the page's width — and every table — by 15px and back (GEPARD-411). */}
      {footer ? <div className="border-t bg-background/60 empty:hidden">{footer}</div> : null}
    </div>
  )
}
