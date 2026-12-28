import { useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileArchive,
  Loader2,
  Smartphone,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { buildAndroidApkKitZip } from '../lib/apkProjectGenerator';

interface AppInstallModalProps {
  open: boolean;
  onClose: () => void;
}

export function AppInstallModal({ open, onClose }: AppInstallModalProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [downloadingKit, setDownloadingKit] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  if (!open) return null;

  async function handlePwaInstall() {
    setFeedback(null);
    const ok = await install();
    if (ok) {
      setFeedback('Aplikasi berhasil dipasang ke layar utama perangkat Anda.');
    }
  }

  async function handleDownloadApkKit() {
    setDownloadingKit(true);
    setFeedback(null);
    try {
      const blob = await buildAndroidApkKitZip();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'am-ke-capcut-android-apk-kit.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1200);
      setFeedback(
        'Paket am-ke-capcut-android-apk-kit.zip (Capacitor + Rikka Shizuku SDK API_V23 + GitHub Actions) berhasil diunduh ke folder Download.'
      );
    } finally {
      setDownloadingKit(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-install-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !downloadingKit) onClose();
      }}
    >
      <div className="w-full sm:max-w-[490px] max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-[#181C2E] border border-[#2A324D] shadow-2xl overflow-hidden animate-sheet-up">
        <div className="sm:hidden flex justify-center pt-3 shrink-0">
          <div className="w-10 h-1 rounded-full bg-slate-600/80" />
        </div>

        <div className="flex items-start justify-between gap-4 px-5 pt-5 pb-3 border-b border-[#232A42] shrink-0">
          <div>
            <h2 id="app-install-title" className="text-lg font-semibold text-white">
              Pasang di HP &amp; Paket APK
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Unduh paket build APK Native Shizuku atau pasang langsung sebagai aplikasi web.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            className="h-9 w-9 rounded-xl text-slate-400 hover:text-white hover:bg-[#232A42] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-4 overflow-y-auto">
          {feedback && (
            <div className="flex items-start gap-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 text-xs text-emerald-200 leading-relaxed">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>{feedback}</span>
            </div>
          )}

          {/* Option 1: Download Capacitor Android APK Kit */}
          <div className="rounded-xl bg-[#111524] border border-[#2A3558] p-4 flex flex-col gap-3">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-teal-500/15 text-teal-300 flex items-center justify-center shrink-0">
                <FileArchive className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-white">
                  1. APK Native + Shizuku (Suntik Langsung ke CapCut)
                </h3>
                <p className="mt-1 text-xs text-slate-400 leading-relaxed">
                  Paket ZIP berisi <strong>Capacitor + Rikka Shizuku SDK (API_V23) + AIDL UserService</strong> dan workflow <strong>GitHub Actions</strong>. Setelah di-build menjadi <span className="font-mono text-slate-200">app-debug.apk</span>, aplikasi ini <strong>muncul di daftar Shizuku</strong> dan langsung menyuntik draft ke CapCut.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleDownloadApkKit}
              disabled={downloadingKit}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#B8C7FF] hover:bg-[#CAD6FF] text-[#0F172A] text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
            >
              {downloadingKit ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              {downloadingKit ? 'Menyiapkan Paket Native...' : 'Unduh Paket APK Native Shizuku (.zip)'}
            </button>
          </div>

          {/* Option 2: Direct PWA Install */}
          <div className="rounded-xl bg-[#111524] border border-[#232A42] p-4 flex flex-col gap-3">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-[#4F7CF7]/15 text-[#93B4FF] flex items-center justify-center shrink-0">
                <Smartphone className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-white">
                  2. Pasang Instan sebagai Aplikasi (PWA)
                </h3>
                <p className="mt-1 text-xs text-slate-400 leading-relaxed">
                  Berjalan layar penuh tanpa bilah browser dan bisa dibuka offline langsung dari layar utama HP atau PC.
                </p>
              </div>
            </div>

            {isInstalled ? (
              <div className="flex items-center gap-2 text-xs text-emerald-300 font-medium pt-1">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                Aplikasi sudah terpasang di perangkat ini.
              </div>
            ) : isInstallable ? (
              <button
                type="button"
                onClick={handlePwaInstall}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#222940] hover:bg-[#2B3350] text-slate-100 text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4 text-[#93B4FF]" />
                Pasang Aplikasi Sekarang
              </button>
            ) : isIOS ? (
              <p className="text-xs text-slate-300 bg-[#191F34] rounded-lg p-3 leading-relaxed">
                Di Safari iPhone/iPad: tekan tombol <strong>Bagikan (Share)</strong> di bilah bawah, lalu pilih <strong>Tambahkan ke Layar Utama</strong>.
              </p>
            ) : (
              <p className="text-xs text-slate-300 bg-[#191F34] rounded-lg p-3 leading-relaxed">
                Buka menu browser (ikon ⋮ di Chrome/Edge) lalu pilih <strong>Pasang aplikasi</strong> atau <strong>Tambahkan ke layar utama</strong>.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
