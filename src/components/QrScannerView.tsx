import { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { ArrowLeft, Camera, QrCode, VideoOff } from 'lucide-react';
import { parseQrUrlParams } from '../lib/qr';

interface QrScannerViewProps {
  onQrDetected: (qrId: string, token: string) => void;
  onBack: () => void;
}

export function QrScannerView({ onQrDetected, onBack }: QrScannerViewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number>(0);
  const detectedRef = useRef<boolean>(false);

  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string>('');
  const [manualInput, setManualInput] = useState('');

  const stopScanner = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    if (streamRef.current) {
      for (const t of streamRef.current.getTracks()) t.stop();
      streamRef.current = null;
    }
    setScanning(false);
  }, []);

  useEffect(() => {
    return () => stopScanner();
  }, [stopScanner]);

  const handleDetectedPayload = useCallback(
    (rawText: string): boolean => {
      if (detectedRef.current) return true;
      const parsed = parseQrUrlParams(rawText);
      if (!parsed) return false;
      detectedRef.current = true;
      stopScanner();
      const nextUrl = `/?qr=${encodeURIComponent(parsed.qrId)}&t=${encodeURIComponent(parsed.token)}`;
      window.history.replaceState({}, '', nextUrl);
      onQrDetected(parsed.qrId, parsed.token);
      return true;
    },
    [onQrDetected, stopScanner],
  );

  const startScanner = async () => {
    setError('');
    detectedRef.current = false;
    if (!window.isSecureContext && window.location.hostname !== 'localhost') {
      setError('Pemindaian kamera wajib menggunakan koneksi HTTPS.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Kamera tidak tersedia pada browser ini.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setScanning(true);

      const BarcodeDetectorCtor = (window as unknown as {
        BarcodeDetector?: new (opts?: { formats?: string[] }) => {
          detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
        };
      }).BarcodeDetector;
      const detector = BarcodeDetectorCtor
        ? new BarcodeDetectorCtor({ formats: ['qr_code'] })
        : null;

      const scanFrame = async () => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!video || !canvas || !streamRef.current || detectedRef.current) return;

        if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
          if (detector) {
            try {
              const barcodes = await detector.detect(video);
              for (const b of barcodes) {
                if (b.rawValue && handleDetectedPayload(b.rawValue)) {
                  return;
                }
              }
            } catch {
              // Lanjut ke fallback jsQR
            }
          }

          const targetW = Math.min(640, video.videoWidth);
          const scale = targetW / video.videoWidth;
          const targetH = Math.round(video.videoHeight * scale);
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(video, 0, 0, targetW, targetH);
            const imgData = ctx.getImageData(0, 0, targetW, targetH);
            const code = jsQR(imgData.data, imgData.width, imgData.height, {
              inversionAttempts: 'attemptBoth',
            });
            if (code?.data && handleDetectedPayload(code.data)) {
              return;
            }
          }
        }
        rafRef.current = requestAnimationFrame(() => {
          void scanFrame();
        });
      };

      rafRef.current = requestAnimationFrame(() => {
        void scanFrame();
      });
    } catch {
      stopScanner();
      setError(
        'Izin kamera ditolak atau kamera belakang tidak ditemukan. Izinkan akses kamera untuk memindai QR rumah.',
      );
    }
  };

  const handleManualUrlSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!handleDetectedPayload(manualInput)) {
      setError('Tautan QR tidak valid. Pastikan berisi parameter QR resmi rumah.');
    }
  };

  useEffect(() => {
    const videoEl = videoRef.current;
    const activeStream = streamRef.current;
    if (videoEl && activeStream) {
      if (videoEl.srcObject !== activeStream) {
        videoEl.srcObject = activeStream;
      }
      videoEl.muted = true;
      videoEl.playsInline = true;
      videoEl.play().catch(() => undefined);
    }
  }, [scanning]);

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-6">
      <div className="mx-auto max-w-lg">
        <div className="mb-5 flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              stopScanner();
              onBack();
            }}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            <ArrowLeft className="h-4 w-4" />
            Kembali
          </button>
          <span className="text-sm font-bold text-slate-900">
            Management Mess Housing
          </span>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
              <QrCode className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">
                Scan QR Rumah Mess
              </h1>
              <p className="text-xs text-slate-500">
                Arahkan kamera belakang ke QR Code yang tertempel pada pintu unit rumah.
              </p>
            </div>
          </div>

          {error && (
            <div className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <VideoOff className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {!scanning ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center">
              <Camera className="mx-auto mb-3 h-9 w-9 text-slate-500" />
              <p className="mb-4 text-xs text-slate-600">
                Tekan tombol di bawah untuk memindai QR Code pintu rumah dan langsung masuk ke halaman pengajuan.
              </p>
              <button
                type="button"
                onClick={() => void startScanner()}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-800"
              >
                <Camera className="h-4 w-4" />
                Aktifkan Kamera Scanner
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="relative overflow-hidden rounded-xl bg-slate-950">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  onLoadedMetadata={(e) => {
                    e.currentTarget.play().catch(() => undefined);
                  }}
                  className="h-72 w-full object-cover"
                />
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="h-48 w-48 rounded-2xl border-2 border-blue-400" />
                </div>
              </div>
              <canvas ref={canvasRef} className="hidden" />
              <button
                type="button"
                onClick={stopScanner}
                className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
              >
                Hentikan Kamera
              </button>
            </div>
          )}

          <form onSubmit={handleManualUrlSubmit} className="mt-5 border-t border-slate-200 pt-4">
            <label
              htmlFor="qr-url-input"
              className="mb-1.5 block text-xs font-semibold text-slate-700"
            >
              Atau tempel tautan hasil pindai kamera bawaan:
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="qr-url-input"
                type="text"
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder="https://.../?qr=QR-K10-D1...&t=..."
                className="min-h-[44px] flex-1 rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
              />
              <button
                type="submit"
                className="min-h-[44px] rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
              >
                Buka Unit
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
