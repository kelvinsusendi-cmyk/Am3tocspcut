import { useRef, useState } from 'react';
import {
  AlertCircle,
  Code2,
  FileCode2,
  Link2,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import type { ProjectSource } from '../types';

type ImportMode = 'menu' | 'xml_file' | 'xml_paste' | 'link_am';

interface ImportModalProps {
  open: boolean;
  onClose: () => void;
  onImportXml: (params: {
    xml: string;
    title: string;
    source: ProjectSource;
    sourceUrl?: string;
  }) => void;
}

export function ImportModal({ open, onClose, onImportXml }: ImportModalProps) {
  const [mode, setMode] = useState<ImportMode>('menu');
  const [pastedXml, setPastedXml] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [amLink, setAmLink] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  function resetAndClose() {
    setMode('menu');
    setError(null);
    setNotice(null);
    setLoading(false);
    setProgress(0);
    onClose();
  }

  function readXmlFile(file: File) {
    setError(null);
    setNotice(null);
    if (!file.name.toLowerCase().endsWith('.xml') && !file.type.includes('xml')) {
      setError('Pilih file preset dengan ekstensi .xml.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setError('Ukuran file XML maksimal 8 MB.');
      return;
    }

    setLoading(true);
    setProgress(35);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        setProgress(85);
        const text = typeof reader.result === 'string' ? reader.result : '';
        const baseTitle = file.name.replace(/\.xml$/i, '').replace(/[_-]+/g, ' ').trim();
        onImportXml({
          xml: text,
          title: baseTitle || 'Preset XML',
          source: 'xml',
        });
        setProgress(100);
        resetAndClose();
      } catch (err) {
        setLoading(false);
        setProgress(0);
        setError(err instanceof Error ? err.message : 'Gagal membaca file XML.');
      }
    };
    reader.onerror = () => {
      setLoading(false);
      setProgress(0);
      setError('Tidak dapat membaca file dari perangkat Anda.');
    };
    reader.readAsText(file);
  }

  function handlePasteSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!pastedXml.trim()) {
      setError('Tempel kode XML terlebih dahulu.');
      return;
    }
    try {
      onImportXml({
        xml: pastedXml.trim(),
        title: customTitle.trim() || 'Preset Tempel XML',
        source: 'xml',
      });
      setPastedXml('');
      setCustomTitle('');
      resetAndClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Format XML tidak valid.');
    }
  }

  async function handleLinkSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const trimmed = amLink.trim();
    if (!trimmed) {
      setError('Tempel link preset Alight Motion terlebih dahulu.');
      return;
    }

    setLoading(true);
    setProgress(22);

    try {
      const progressTimer = window.setInterval(() => {
        setProgress((p) => (p < 78 ? p + 12 : p));
      }, 260);

      const res = await fetch('/api/fetch-am-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });

      window.clearInterval(progressTimer);
      const data = (await res.json()) as {
        ok: boolean;
        hasXml?: boolean;
        xml?: string;
        title?: string | null;
        message?: string;
        error?: string;
        finalUrl?: string;
      };

      if (!res.ok || !data.ok) {
        setLoading(false);
        setProgress(0);
        setError(data.error || 'Gagal memuat link Alight Motion.');
        return;
      }

      if (data.hasXml && data.xml) {
        setProgress(100);
        onImportXml({
          xml: data.xml,
          title: data.title || 'Preset Link AM',
          source: 'link',
          sourceUrl: data.finalUrl || trimmed,
        });
        setAmLink('');
        resetAndClose();
        return;
      }

      // Honest notice when AM share link is encrypted behind app package
      setLoading(false);
      setProgress(100);
      setNotice(
        data.message ||
          'Link ini mengarah ke paket proyek terenkripsi Alight Motion yang tidak menyediakan XML publik. Ekspor sebagai file .xml dari aplikasi Alight Motion, lalu unggah di menu Import File XML.'
      );
    } catch {
      setLoading(false);
      setProgress(0);
      setError('Tidak dapat terhubung ke server untuk memeriksa link.');
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) resetAndClose();
      }}
    >
      <div className="w-full sm:max-w-[460px] rounded-t-3xl sm:rounded-2xl bg-[#181C2E] border border-[#2A324D] shadow-2xl overflow-hidden animate-sheet-up">
        {/* Mobile grab handle */}
        <div className="sm:hidden flex justify-center pt-3">
          <div className="w-10 h-1 rounded-full bg-slate-600/80" />
        </div>

        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-5 pt-5 pb-3">
          <div>
            <h2 id="import-modal-title" className="text-lg font-semibold text-white">
              {mode === 'menu' && 'Proyek Baru'}
              {mode === 'xml_file' && 'Import File XML'}
              {mode === 'xml_paste' && 'Tempel Kode XML'}
              {mode === 'link_am' && 'Import Link AM'}
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              {mode === 'menu' && 'Pilih sumber proyek Alight Motion'}
              {mode === 'xml_file' && 'Unggah file .xml preset dari penyimpanan perangkat'}
              {mode === 'xml_paste' && 'Tempel isi XML langsung untuk dikonversi ke JSON CapCut'}
              {mode === 'link_am' && 'Tempel link proyek Alight Motion'}
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            disabled={loading}
            aria-label="Tutup dialog"
            className="h-9 w-9 rounded-xl text-slate-400 hover:text-white hover:bg-[#232A42] flex items-center justify-center transition-colors shrink-0 cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pb-5">
          {error && (
            <div className="mb-4 flex items-start gap-2.5 rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-xs text-red-200">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="mb-4 flex flex-col gap-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-100 leading-relaxed">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>{notice}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setNotice(null);
                  setMode('xml_file');
                }}
                className="self-start px-3 py-1.5 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 text-amber-100 font-medium transition-colors cursor-pointer"
              >
                Buka Import File XML
              </button>
            </div>
          )}

          {mode === 'menu' && (
            <div className="flex flex-col gap-2.5 mt-1">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode('xml_file');
                }}
                className="w-full min-h-[68px] flex items-center gap-3.5 p-3.5 rounded-2xl bg-[#20263D] hover:bg-[#272E4A] border border-[#2C3554] text-left transition-colors cursor-pointer"
              >
                <div className="h-10 w-10 rounded-xl bg-[#4F7CF7]/15 text-[#93B4FF] flex items-center justify-center shrink-0">
                  <FileCode2 className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white">Import File XML</div>
                  <div className="text-xs text-slate-400 truncate">
                    Pilih file XML proyek dari penyimpanan
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode('link_am');
                }}
                className="w-full min-h-[68px] flex items-center gap-3.5 p-3.5 rounded-2xl bg-[#20263D] hover:bg-[#272E4A] border border-[#2C3554] text-left transition-colors cursor-pointer"
              >
                <div className="h-10 w-10 rounded-xl bg-[#4F7CF7]/15 text-[#93B4FF] flex items-center justify-center shrink-0">
                  <Link2 className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white">Import Link AM</div>
                  <div className="text-xs text-slate-400 truncate">
                    Tempel link proyek Alight Motion
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode('xml_paste');
                }}
                className="w-full min-h-[64px] flex items-center gap-3.5 p-3.5 rounded-2xl bg-[#20263D] hover:bg-[#272E4A] border border-[#2C3554] text-left transition-colors cursor-pointer"
              >
                <div className="h-10 w-10 rounded-xl bg-[#4F7CF7]/15 text-[#93B4FF] flex items-center justify-center shrink-0">
                  <Code2 className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white">Tempel Kode XML</div>
                  <div className="text-xs text-slate-400 truncate">
                    Salin &amp; tempel teks XML langsung ke editor
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={resetAndClose}
                className="mt-2 w-full py-2.5 text-sm font-medium text-slate-300 hover:text-white transition-colors cursor-pointer"
              >
                Tutup
              </button>
            </div>
          )}

          {mode === 'xml_file' && (
            <div className="flex flex-col gap-4 mt-1">
              <input
                ref={fileInputRef}
                type="file"
                accept=".xml,text/xml,application/xml"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) readXmlFile(file);
                  e.target.value = '';
                }}
              />

              <button
                type="button"
                disabled={loading}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) readXmlFile(file);
                }}
                className={`w-full py-10 px-4 rounded-2xl border-2 border-dashed flex flex-col items-center justify-center gap-2.5 transition-colors cursor-pointer ${
                  isDragging
                    ? 'border-[#4F7CF7] bg-[#4F7CF7]/10'
                    : 'border-[#333C5C] bg-[#121625] hover:border-[#4F7CF7]/70'
                }`}
              >
                {loading ? (
                  <Loader2 className="w-7 h-7 text-[#93B4FF] animate-spin" />
                ) : (
                  <Upload className="w-7 h-7 text-[#93B4FF]" />
                )}
                <span className="text-sm font-medium text-white">
                  {loading ? `Membaca file XML... ${progress}%` : 'Pilih atau tarik file .xml ke sini'}
                </span>
                <span className="text-xs text-slate-400">
                  Mendukung XML Alight Motion &amp; XML umum (maks 8 MB)
                </span>
              </button>

              {loading && (
                <div className="h-1.5 w-full rounded-full bg-[#242B44] overflow-hidden">
                  <div
                    className="h-full bg-[#4F7CF7] transition-all duration-200"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              )}

              <div className="flex items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('menu');
                  }}
                  className="px-4 py-2.5 rounded-xl text-sm font-medium text-slate-300 hover:text-white hover:bg-[#232A42] transition-colors cursor-pointer"
                >
                  Kembali
                </button>
                <button
                  type="button"
                  onClick={() => setMode('xml_paste')}
                  className="px-4 py-2.5 rounded-xl text-sm font-medium text-[#93B4FF] hover:bg-[#4F7CF7]/10 transition-colors cursor-pointer"
                >
                  Tempel Teks XML
                </button>
              </div>
            </div>
          )}

          {mode === 'xml_paste' && (
            <form onSubmit={handlePasteSubmit} className="flex flex-col gap-3 mt-1">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="paste-title" className="text-xs font-medium text-slate-300">
                  Nama Proyek (opsional)
                </label>
                <input
                  id="paste-title"
                  type="text"
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="Contoh: Preset Jedag Jedug 9:16"
                  className="w-full rounded-xl bg-[#0E111D] border border-[#2D3552] focus:border-[#4F7CF7] focus:outline-none px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="paste-xml" className="text-xs font-medium text-slate-300">
                  Kode XML
                </label>
                <textarea
                  id="paste-xml"
                  value={pastedXml}
                  onChange={(e) => setPastedXml(e.target.value)}
                  rows={7}
                  placeholder='<scene title="Preset Saya" width="1080" height="1920" fps="30">...'
                  className="w-full rounded-xl bg-[#0E111D] border border-[#2D3552] focus:border-[#4F7CF7] focus:outline-none px-3.5 py-2.5 text-xs font-mono text-slate-100 placeholder:text-slate-500 resize-y"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('menu');
                  }}
                  className="px-4 py-2.5 rounded-xl text-sm font-medium text-slate-300 hover:text-white hover:bg-[#232A42] transition-colors cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl text-sm font-semibold bg-[#4F7CF7] hover:bg-[#3F6BE8] text-white transition-colors cursor-pointer"
                >
                  Import XML
                </button>
              </div>
            </form>
          )}

          {mode === 'link_am' && (
            <form onSubmit={handleLinkSubmit} className="flex flex-col gap-4 mt-1">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="am-link-input" className="text-xs font-medium text-slate-300">
                  URL Alight Motion
                </label>
                <input
                  id="am-link-input"
                  type="url"
                  value={amLink}
                  onChange={(e) => setAmLink(e.target.value)}
                  placeholder="https://alightcreative.com/am/share/..."
                  disabled={loading}
                  className="w-full rounded-xl bg-[#0E111D] border border-[#2D3552] focus:border-[#4F7CF7] focus:outline-none px-3.5 py-3 text-sm text-white placeholder:text-slate-500 disabled:opacity-60"
                />
              </div>

              {loading && (
                <div className="flex flex-col gap-2 rounded-xl bg-[#121625] border border-[#232A42] p-3">
                  <div className="flex items-center gap-2 text-xs text-slate-200">
                    <Loader2 className="w-4 h-4 text-[#93B4FF] animate-spin shrink-0" />
                    <span className="tabular-nums">Mengunduh paket... {progress}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#242B44] overflow-hidden">
                    <div
                      className="h-full bg-[#4F7CF7] transition-all duration-200"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setError(null);
                    setNotice(null);
                    setMode('menu');
                  }}
                  className="px-4 py-2.5 rounded-xl text-sm font-medium text-slate-300 hover:text-white hover:bg-[#232A42] transition-colors cursor-pointer disabled:opacity-40"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="px-5 py-2.5 rounded-xl text-sm font-semibold bg-[#B8C7FF] hover:bg-[#CAD6FF] text-[#0F172A] transition-colors cursor-pointer disabled:opacity-60"
                >
                  {loading ? 'Memproses...' : 'Import'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
