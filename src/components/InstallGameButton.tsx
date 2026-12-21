import { useState } from 'react';
import { Check, Copy, Download, MonitorSmartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface InstallGameButtonProps {
  variant?: 'title' | 'pause';
}

export function InstallGameButton({ variant = 'title' }: InstallGameButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) return;
      return;
    }
    setShowGuide(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard blocked in sandboxed iframe
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className={
          variant === 'pause'
            ? 'w-full min-h-[44px] flex items-center justify-center gap-2 py-2.5 rounded-lg bg-[#141822] hover:bg-[#1c2130] border border-white/12 text-stone-100 font-medium text-sm transition-colors cursor-pointer'
            : 'min-h-[44px] flex items-center gap-2 px-4 py-3 rounded-lg bg-[#10131a] hover:bg-[#171b26] border border-white/12 text-stone-200 font-medium text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0'
        }
      >
        <Download className="w-4 h-4 text-emerald-400" />
        <span>Download Game</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4 pointer-events-auto overflow-y-auto touch-pan-y overscroll-contain">
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto touch-pan-y overscroll-contain [-webkit-overflow-scrolling:touch] my-auto bg-[#0c0e14] border border-white/12 rounded-xl p-5 sm:p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <MonitorSmartphone className="w-5 h-5 text-emerald-400 shrink-0" />
                <h3 className="font-display text-2xl font-semibold text-stone-100">
                  Install Blackwood Asylum
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close Install Guide"
                className="p-1.5 rounded-lg text-stone-400 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-stone-400 leading-relaxed">
              Install the game to your device for fullscreen play and offline solo access.
            </p>

            <div className="space-y-3 text-xs text-stone-300">
              {isIOS ? (
                <div className="p-3.5 rounded-lg bg-[#11141c] border border-white/10 space-y-1.5">
                  <div className="font-semibold text-stone-100">iPhone &amp; iPad (Safari)</div>
                  <p className="text-stone-400 leading-relaxed">
                    Tap the <strong className="text-stone-200">Share</strong> button in Safari&apos;s toolbar, scroll down, and tap{' '}
                    <strong className="text-stone-200">Add to Home Screen</strong>.
                  </p>
                </div>
              ) : (
                <>
                  <div className="p-3.5 rounded-lg bg-[#11141c] border border-white/10 space-y-1.5">
                    <div className="font-semibold text-stone-100">Desktop (Chrome / Edge)</div>
                    <p className="text-stone-400 leading-relaxed">
                      Open this game in its own browser tab and click the{' '}
                      <strong className="text-stone-200">Install</strong> icon in the address bar (or menu &rarr; Save and share &rarr; Install page as app).
                    </p>
                  </div>
                  <div className="p-3.5 rounded-lg bg-[#11141c] border border-white/10 space-y-1.5">
                    <div className="font-semibold text-stone-100">Android (Chrome)</div>
                    <p className="text-stone-400 leading-relaxed">
                      Tap the browser menu (<strong className="text-stone-200">&#8942;</strong>) and choose{' '}
                      <strong className="text-stone-200">Install app</strong> or{' '}
                      <strong className="text-stone-200">Add to Home screen</strong>.
                    </p>
                  </div>
                </>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleCopyUrl()}
                className="flex-1 min-h-[44px] flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#141822] hover:bg-[#1c2130] border border-white/12 text-stone-100 text-xs font-medium cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Link Copied' : 'Copy Game Link'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="min-h-[44px] px-5 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineNotice() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-950/95 border border-amber-400/40 px-3 py-2 text-xs font-medium text-amber-100 pointer-events-none">
      <WifiOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />
      <span>Offline mode · Solo survival available</span>
    </div>
  );
}
