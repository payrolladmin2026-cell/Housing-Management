import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download, Printer, RefreshCw, X } from 'lucide-react';
import { getCategoryColorInfo } from '../lib/qr';
import type { MasterUnit, QRCodeRecord } from '../types/housing';

interface QrPreviewModalProps {
  unit: MasterUnit;
  qr: QRCodeRecord;
  canRegenerate: boolean;
  onRegenerate?: () => Promise<void>;
  onClose: () => void;
}

export function QrPreviewModal({
  unit,
  qr,
  canRegenerate,
  onRegenerate,
  onClose,
}: QrPreviewModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const categoryInfo = getCategoryColorInfo(unit.Kategori_Mess);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(qr.QR_URL, {
      width: 480,
      margin: 2,
      errorCorrectionLevel: 'H',
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [qr.QR_URL]);

  const handleDownload = () => {
    if (!qrDataUrl) return;
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 740;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, 600, 740);
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, 600, 96);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 24px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Management Mess Housing', 300, 44);
    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 14px "Public Sans", sans-serif';
    ctx.fillText(`Akses QR Resmi Unit · Wilayah ${unit.Wilayah}`, 300, 72);

    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, 90, 125, 420, 420);
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 34px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(`Rumah ${unit.Nomor_Rumah}`, 300, 595);

      ctx.fillStyle = '#475569';
      ctx.font = '500 18px "Public Sans", sans-serif';
      ctx.fillText(`${unit.Kategori_Mess} · ${unit.Jumlah_Kamar} Kamar`, 300, 632);

      ctx.fillStyle = '#64748B';
      ctx.font = '400 13px "JetBrains Mono", monospace';
      ctx.fillText(`${qr.QR_ID} · ${unit.Master_Unit_ID}`, 300, 680);

      const link = document.createElement('a');
      link.download = `QR_Management_Mess_Housing_${unit.Wilayah}_${unit.Nomor_Rumah}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    };
    img.src = qrDataUrl;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`QR Code Rumah ${unit.Nomor_Rumah}`}
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Management Mess Housing
            </h3>
            <p className="text-xs text-slate-500">
              QR Resmi Rumah {unit.Nomor_Rumah} · Wilayah {unit.Wilayah}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal QR"
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 text-center">
          <div className="mx-auto mb-4 inline-flex flex-col items-center rounded-xl border border-slate-200 bg-white p-5">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`QR Code Rumah ${unit.Nomor_Rumah}`}
                className="h-56 w-56 object-contain"
              />
            ) : (
              <div className="flex h-56 w-56 items-center justify-center bg-slate-100 text-xs text-slate-500">
                Membuat QR Code...
              </div>
            )}
            <p className="mt-3 text-xl font-bold text-slate-900">
              Rumah {unit.Nomor_Rumah}
            </p>
            <p className={`text-xs font-semibold ${categoryInfo.textClass}`}>
              {unit.Kategori_Mess} · {unit.Jumlah_Kamar} Kamar · Wilayah {unit.Wilayah}
            </p>
            <p className="mt-1 font-mono-tabular text-[11px] text-slate-500">
              {qr.QR_ID}
            </p>
          </div>

          <div className="mb-4 text-xs text-slate-500">
            Status QR: <strong className="text-slate-800">{qr.Status}</strong> · Dibuat{' '}
            {qr.Created_At.slice(0, 10)}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
            >
              <Download className="h-4 w-4" />
              Unduh PNG
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-4 w-4" />
              Cetak
            </button>
          </div>

          {canRegenerate && onRegenerate && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onRegenerate();
                } finally {
                  setBusy(false);
                }
              }}
              className="mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
            >
              <RefreshCw className="h-4 w-4" />
              {busy ? 'Membuat Ulang QR...' : 'Regenerasi QR Baru (Nonaktifkan Lama)'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
