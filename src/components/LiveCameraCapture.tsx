import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Check, RefreshCw, ShieldAlert, VideoOff } from 'lucide-react';
import { fetchServerTime } from '../lib/api';
import { formatTimeMarkLines } from '../lib/reports';

interface LiveCameraCaptureProps {
  mode: 'selfie' | 'documentation';
  label: string;
  enableTimeMark?: boolean;
  nomorRumah?: string;
  namaBarang?: string;
  jenisDokumentasi?: string;
  onCaptureConfirmed: (result: {
    dataUrl: string;
    clientCaptureTime: string;
    serverTimeIso?: string;
  }) => void;
  capturedDataUrl?: string;
}

export function LiveCameraCapture({
  mode,
  label,
  enableTimeMark = false,
  nomorRumah = '',
  namaBarang = '',
  jenisDokumentasi = 'Dokumentasi',
  onCaptureConfirmed,
  capturedDataUrl,
}: LiveCameraCaptureProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [cameraState, setCameraState] = useState<
    'idle' | 'starting' | 'live' | 'preview' | 'confirmed' | 'error'
  >(capturedDataUrl ? 'confirmed' : 'idle');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [draftPhoto, setDraftPhoto] = useState<string>(capturedDataUrl || '');
  const [draftClientTime, setDraftClientTime] = useState<string>('');
  const [draftServerTime, setDraftServerTime] = useState<string>('');
  const [isCapturing, setIsCapturing] = useState(false);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    return () => stopStream();
  }, [stopStream]);

  const startCamera = useCallback(
    async (explicitDeviceId?: string) => {
      setErrorMessage('');
      if (!window.isSecureContext && window.location.hostname !== 'localhost') {
        setCameraState('error');
        setErrorMessage(
          'Kamera wajib dijalankan melalui koneksi HTTPS yang aman.',
        );
        return;
      }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraState('error');
        setErrorMessage(
          'Perangkat atau browser ini tidak mendukung akses kamera langsung.',
        );
        return;
      }

      stopStream();
      setCameraState('starting');

      try {
        const videoConstraint: MediaTrackConstraints = explicitDeviceId
          ? { deviceId: { exact: explicitDeviceId }, width: { ideal: 1280 }, height: { ideal: 960 } }
          : {
              facingMode: mode === 'selfie' ? 'user' : { ideal: 'environment' },
              width: { ideal: 1280 },
              height: { ideal: 960 },
            };

        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraint,
          audio: false,
        });

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }

        const allDevices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
        const videoDevices = allDevices.filter((d) => d.kind === 'videoinput');
        const activeTrackLabel = stream.getVideoTracks()[0]?.label || '';
        if (!explicitDeviceId && videoDevices.length > 1 && /\b(ir|infrared|depth|virtual|obs)\b/i.test(activeTrackLabel)) {
          const rgbCam = videoDevices.find((d) => d.label && !/\b(ir|infrared|depth|virtual|obs)\b/i.test(d.label));
          if (rgbCam?.deviceId) {
            stream.getTracks().forEach((t) => t.stop());
            const rgbStream = await navigator.mediaDevices.getUserMedia({
              video: { deviceId: { exact: rgbCam.deviceId }, width: { ideal: 1280 }, height: { ideal: 960 } },
              audio: false,
            });
            streamRef.current = rgbStream;
            if (videoRef.current) {
              videoRef.current.srcObject = rgbStream;
              await videoRef.current.play().catch(() => undefined);
            }
          }
        }
        setDevices(videoDevices);

        setCameraState('live');
      } catch (err: unknown) {
        stopStream();
        setCameraState('error');
        const msg =
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'Izin kamera ditolak. Anda wajib mengizinkan akses kamera langsung untuk melanjutkan.'
            : 'Kamera tidak tersedia atau sedang digunakan aplikasi lain. Pengambilan foto wajib menggunakan kamera langsung.';
        setErrorMessage(msg);
      }
    },
    [mode, stopStream],
  );

  const handleTakePhoto = async () => {
    if (!videoRef.current) return;
    setIsCapturing(true);
    try {
      const video = videoRef.current;
      const vw = video.videoWidth || 960;
      const vh = video.videoHeight || 720;
      const maxWidth = 1080;
      const scale = vw > maxWidth ? maxWidth / vw : 1;
      const cw = Math.round(vw * scale);
      const ch = Math.round(vh * scale);

      const canvas = document.createElement('canvas');
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Gagal membuat canvas kamera.');

      if (mode === 'selfie') {
        ctx.save();
        ctx.translate(cw, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(video, 0, 0, cw, ch);
        ctx.restore();
      } else {
        ctx.drawImage(video, 0, 0, cw, ch);
      }

      const clientCaptureTime = new Date().toISOString();
      let serverTimeIso = clientCaptureTime;
      if (enableTimeMark) {
        try {
          const srv = await fetchServerTime();
          serverTimeIso = srv.iso;
        } catch {
          serverTimeIso = clientCaptureTime;
        }

        const lines = formatTimeMarkLines({
          nomorRumah: nomorRumah || '-',
          namaBarang,
          jenisDokumentasi,
          serverTimeIso,
        });

        const bannerHeight = 88;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
        ctx.fillRect(0, ch - bannerHeight, cw, bannerHeight);
        ctx.fillStyle = '#38BDF8';
        ctx.fillRect(0, ch - bannerHeight, cw, 3);

        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 16px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(lines[0], 16, ch - bannerHeight + 24);

        ctx.fillStyle = '#E2E8F0';
        ctx.font = '500 13px "JetBrains Mono", monospace';
        ctx.fillText(lines[1], 16, ch - bannerHeight + 44);
        ctx.fillText(lines[2], 16, ch - bannerHeight + 62);
        ctx.fillStyle = '#93C5FD';
        ctx.fillText(lines[3], 16, ch - bannerHeight + 79);
      }

      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      setDraftPhoto(dataUrl);
      setDraftClientTime(clientCaptureTime);
      setDraftServerTime(serverTimeIso);
      stopStream();
      setCameraState('preview');
    } finally {
      setIsCapturing(false);
    }
  };

  const handleConfirm = () => {
    if (!draftPhoto) return;
    setCameraState('confirmed');
    onCaptureConfirmed({
      dataUrl: draftPhoto,
      clientCaptureTime: draftClientTime || new Date().toISOString(),
      serverTimeIso: draftServerTime,
    });
  };

  const handleRetake = () => {
    setDraftPhoto('');
    void startCamera(selectedDeviceId || undefined);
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
  }, [cameraState]);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-slate-900">{label}</p>
          <p className="text-xs text-slate-500">
            {mode === 'selfie'
              ? 'Kamera depan langsung · Tanpa unggah galeri'
              : 'Kamera belakang langsung · Dilengkapi Time Mark server'}
          </p>
        </div>
        {cameraState === 'confirmed' && (
          <span className="text-xs font-medium text-emerald-700">Foto Terkonfirmasi</span>
        )}
      </div>

      {cameraState === 'idle' && (
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center">
          <Camera className="mb-2 h-8 w-8 text-slate-500" />
          <p className="mb-4 max-w-xs text-xs text-slate-600">
            {mode === 'selfie'
              ? 'Ambil foto selfie langsung menggunakan kamera depan untuk verifikasi akses rumah.'
              : 'Ambil foto kondisi barang secara langsung menggunakan kamera perangkat.'}
          </p>
          <button
            type="button"
            onClick={() => void startCamera()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
          >
            <Camera className="h-4 w-4" />
            Buka Kamera
          </button>
        </div>
      )}

      {cameraState === 'starting' && (
        <div className="flex h-56 items-center justify-center rounded-lg bg-slate-900 text-sm text-slate-200">
          Menghubungkan ke kamera perangkat...
        </div>
      )}

      {cameraState === 'error' && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <div className="mb-2 flex items-center gap-2 font-semibold">
            <VideoOff className="h-4 w-4 shrink-0" />
            <span>Akses Kamera Diperlukan</span>
          </div>
          <p className="mb-3 text-xs leading-relaxed">{errorMessage}</p>
          <div className="flex items-center gap-2 text-xs text-red-700">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>Unggah file dari galeri dinonaktifkan demi keamanan dokumentasi.</span>
          </div>
          <button
            type="button"
            onClick={() => void startCamera()}
            className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800"
          >
            <RefreshCw className="h-4 w-4" />
            Coba Akses Kamera Lagi
          </button>
        </div>
      )}

      {cameraState === 'live' && (
        <div className="space-y-3">
          {mode === 'documentation' && devices.length > 1 && (
            <div className="flex items-center gap-2">
              <label htmlFor="camera-device-select" className="text-xs font-medium text-slate-600">
                Pilih Kamera:
              </label>
              <select
                id="camera-device-select"
                value={selectedDeviceId}
                onChange={(e) => {
                  setSelectedDeviceId(e.target.value);
                  void startCamera(e.target.value);
                }}
                className="min-h-[40px] flex-1 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800"
              >
                <option value="">Kamera Belakang (Otomatis)</option>
                {devices.map((d, idx) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || `Kamera ${idx + 1}`}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="relative overflow-hidden rounded-lg bg-slate-950">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`h-64 w-full object-cover sm:h-72 ${mode === 'selfie' ? '-scale-x-100' : ''}`}
             onLoadedMetadata={(e) => { e.currentTarget.play().catch(() => undefined); }} />
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={isCapturing}
              onClick={() => void handleTakePhoto()}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              <Camera className="h-4 w-4" />
              {isCapturing ? 'Memproses...' : 'Ambil Foto'}
            </button>
          </div>
        </div>
      )}

      {(cameraState === 'preview' || cameraState === 'confirmed') && draftPhoto && (
        <div className="space-y-3">
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-950">
            <img
              src={draftPhoto}
              alt={label}
              referrerPolicy="no-referrer"
              className="max-h-72 w-full object-contain"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleRetake}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-4 w-4" />
              Ulangi
            </button>
            {cameraState === 'preview' && (
              <button
                type="button"
                onClick={handleConfirm}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                <Check className="h-4 w-4" />
                Gunakan Foto
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
