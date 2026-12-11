import React, { useState, useEffect, useRef } from 'react';
import {
  Play,
  Square,
  RotateCcw,
  Navigation,
  Radio,
  AlertTriangle,
  Flame,
  Gauge,
  Clock,
  Route,
  Trophy
} from 'lucide-react';

// Rumus Haversine menghitung jarak tempuh (km) dari koordinat GPS
const calculateDistanceKm = (lat1, lon1, lat2, lon2) => {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
};

// Konversi derajat kompas ke arah mata angin
const getCompassDirection = (deg) => {
  if (deg === null || isNaN(deg)) return '--';
  const dirs = ['U', 'TL', 'T', 'TG', 'S', 'BD', 'B', 'BL'];
  return dirs[Math.round(deg / 45) % 8];
};

export default function App() {
  const [isTracking, setIsTracking] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);

  const [speedKmh, setSpeedKmh] = useState(0);
  const [maxSpeed, setMaxSpeed] = useState(0);
  const [distanceKm, setDistanceKm] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [accuracy, setAccuracy] = useState(null);
  const [heading, setHeading] = useState(null);
  const [currentTime, setCurrentTime] = useState('');
  const [gpsError, setGpsError] = useState('');

  const watchIdRef = useRef(null);
  const lastPosRef = useRef(null);
  const wakeLockRef = useRef(null);

  // Jam digital real-time di header
  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setCurrentTime(
        now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
      );
    };
    updateClock();
    const clockInterval = setInterval(updateClock, 1000);
    return () => clearInterval(clockInterval);
  }, []);

  // Jaga layar HP tetap menyala (Screen Wake Lock API)
  const requestWakeLock = async () => {
    try {
      if ('wakeLock' in navigator) {
        wakeLockRef.current = await navigator.wakeLock.request('screen');
      }
    } catch {
      // Abaikan jika perangkat membatasi wakeLock
    }
  };

  const releaseWakeLock = () => {
    if (wakeLockRef.current) {
      wakeLockRef.current.release();
      wakeLockRef.current = null;
    }
  };

  // Timer durasi perjalanan
  useEffect(() => {
    let timer;
    if (isTracking || isSimulating) {
      timer = setInterval(() => {
        setElapsedSeconds((prev) => prev + 1);
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [isTracking, isSimulating]);

  // Mode Simulasi Motoran (Gas - Cruising - Rem) buat tes di meja kerja
  useEffect(() => {
    if (!isSimulating) return;
    let tick = 0;
    const simInterval = setInterval(() => {
      tick += 0.12;
      const simulated = Math.max(
        0,
        Math.round(52 + Math.sin(tick) * 42 + (Math.random() * 3 - 1.5))
      );
      setSpeedKmh(simulated);
      setMaxSpeed((prev) => Math.max(prev, simulated));
      setDistanceKm((prev) => prev + (simulated / 3600) * 0.25);
      setAccuracy(6);
      setHeading(Math.round((tick * 25) % 360));
    }, 250);

    return () => clearInterval(simInterval);
  }, [isSimulating]);

  // Mulai Sensor GPS Real-Time
  const startGpsTracking = () => {
    setGpsError('');
    setIsSimulating(false);

    if (!('geolocation' in navigator)) {
      setGpsError('Browser tidak mendukung sensor GPS.');
      return;
    }

    setIsTracking(true);
    requestWakeLock();

    watchIdRef.current = navigator.geolocation.watchPosition(
      (position) => {
        const {
          latitude,
          longitude,
          speed,
          accuracy: acc,
          heading: head,
        } = position.coords;
        const now = position.timestamp;

        setAccuracy(Math.round(acc));
        if (head !== null && !isNaN(head)) {
          setHeading(Math.round(head));
        }

        let currentKmh = 0;

        // Ambil speed langsung dari satelit GPS (m/s -> km/h)
        if (speed !== null && speed >= 0) {
          currentKmh = speed * 3.6;
        } else if (lastPosRef.current) {
          // Cadangan: hitung dari selisih koordinat & waktu
          const dist = calculateDistanceKm(
            lastPosRef.current.lat,
            lastPosRef.current.lon,
            latitude,
            longitude
          );
          const timeHours = (now - lastPosRef.current.time) / 3600000;
          if (timeHours > 0) currentKmh = dist / timeHours;
        }

        // Redam noise GPS saat motor berhenti di lampu merah (< 2 km/h = 0)
        if (currentKmh < 2) currentKmh = 0;

        // Hitung jarak tempuh jika sinyal akurat (< 35m)
        if (lastPosRef.current && acc < 35) {
          const segmentDist = calculateDistanceKm(
            lastPosRef.current.lat,
            lastPosRef.current.lon,
            latitude,
            longitude
          );
          if (segmentDist > 0.002 && segmentDist < 0.15) {
            setDistanceKm((prev) => prev + segmentDist);
          }
        }

        lastPosRef.current = { lat: latitude, lon: longitude, time: now };

        const roundedSpeed = Math.round(currentKmh);
        setSpeedKmh(roundedSpeed);
        setMaxSpeed((prev) => Math.max(prev, roundedSpeed));
      },
      (err) => {
        if (err.code === 1) {
          setGpsError('Izin lokasi ditolak. Aktifkan izin GPS di browser HP kamu.');
        } else if (err.code === 2) {
          setGpsError('Sinyal satelit GPS lemah. Pastikan berada di ruang terbuka.');
        } else {
          setGpsError('Koneksi GPS timeout. Coba tekan Mulai lagi.');
        }
        stopTracking();
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 10000,
      }
    );
  };

  const stopTracking = () => {
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setIsTracking(false);
    setIsSimulating(false);
    setSpeedKmh(0);
    lastPosRef.current = null;
    releaseWakeLock();
  };

  const resetTrip = () => {
    stopTracking();
    setSpeedKmh(0);
    setMaxSpeed(0);
    setDistanceKm(0);
    setElapsedSeconds(0);
    setAccuracy(null);
    setHeading(null);
    setGpsError('');
  };

  const formatDuration = (totalSecs) => {
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const avgSpeed =
    elapsedSeconds > 0 ? Math.round(distanceKm / (elapsedSeconds / 3600)) : 0;

  // Konfigurasi Takometer Segmen (28 Bar ala Motor Sport, skala 0 - 140 km/h)
  const totalBars = 28;
  const maxScale = 140;
  const activeBars = Math.min(
    totalBars,
    Math.round((speedKmh / maxScale) * totalBars)
  );
  const isHighSpeed = speedKmh >= 85;

  return (
    <div className="min-h-screen carbon-bg text-neutral-100 flex flex-col justify-between px-4 py-5 md:py-8">
      {/* HEADER COCKPIT */}
      <header className="max-w-md w-full mx-auto flex items-center justify-between border-b border-neutral-800/90 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#FF5500]/15 border border-[#FF5500]/40 flex items-center justify-center shadow-[0_0_15px_rgba(255,85,0,0.25)]">
            <Gauge className="w-5 h-5 text-[#FF5500]" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="font-bold tracking-wider text-base text-white">
                MOTO<span className="text-[#FF5500]">//</span>HUD
              </span>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#FF5500]/20 text-[#FF5500] border border-[#FF5500]/30">
                SPORT
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-neutral-400 mt-0.5">
              <Radio
                className={`w-3 h-3 ${
                  isTracking
                    ? 'text-emerald-400 animate-pulse'
                    : isSimulating
                    ? 'text-[#FF5500] animate-pulse'
                    : 'text-neutral-600'
                }`}
              />
              <span>
                {isTracking
                  ? `SATELIT LOCK (±${accuracy ?? '-'}m)`
                  : isSimulating
                  ? 'SIMULASI DYNO AKTIF'
                  : 'STANDBY'}
              </span>
            </div>
          </div>
        </div>

        {/* JAM & KOMPAS MINI */}
        <div className="text-right">
          <div className="font-digital text-lg font-bold text-neutral-200 leading-none">
            {currentTime}
          </div>
          <div className="flex items-center justify-end gap-1 text-[11px] text-[#FF5500] font-semibold mt-1">
            <Navigation
              className="w-3 h-3 transition-transform duration-300"
              style={{ transform: `rotate(${heading ?? 0}deg)` }}
            />
            <span>
              {heading !== null ? `${heading}° ${getCompassDirection(heading)}` : 'GPS READY'}
            </span>
          </div>
        </div>
      </header>

      {/* PESAN ERROR GPS */}
      {gpsError && (
        <div className="max-w-md w-full mx-auto mt-3 flex items-center gap-2.5 bg-red-950/60 border border-red-500/50 text-red-200 px-3.5 py-2.5 rounded-xl text-xs">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{gpsError}</span>
        </div>
      )}

      {/* AREA UTAMA: TAKOMETER SEGMEN + ANGKA KECEPATAN RAKSASA */}
      <main className="max-w-md w-full mx-auto my-auto py-4 flex flex-col justify-center">
        {/* REV-BAR TAKOMETER SEGMEN */}
        <div className="bg-neutral-950/90 border border-neutral-800/90 rounded-3xl p-5 shadow-[0_0_40px_rgba(0,0,0,0.9)] relative overflow-hidden">
          {/* Garis Aksen Oranye Atas */}
          <div
            className={`absolute top-0 left-0 right-0 h-1 transition-colors duration-300 ${
              isHighSpeed
                ? 'bg-red-500 shadow-[0_0_20px_#ef4444]'
                : 'bg-[#FF5500] shadow-[0_0_20px_#FF5500]'
            }`}
          />

          {/* Skala Angka Bar */}
          <div className="flex justify-between text-[10px] font-digital text-neutral-500 mb-1.5 px-0.5">
            <span>0</span>
            <span>20</span>
            <span>40</span>
            <span>60</span>
            <span className="text-[#FF5500]">80</span>
            <span className="text-orange-500">100</span>
            <span className="text-red-500">120</span>
            <span className="text-red-500">140</span>
          </div>

          {/* 28 Segmen Bar Dinamis */}
          <div className="grid grid-cols-28 gap-1 h-7 items-end">
            {Array.from({ length: totalBars }).map((_, i) => {
              const isActive = i < activeBars;
              const isRedZone = i >= 20; // > 100 km/h
              const isMidZone = i >= 14 && i < 20; // 70 - 100 km/h

              let activeColor = 'bg-[#FF5500] shadow-[0_0_10px_rgba(255,85,0,0.8)]';
              if (isRedZone) {
                activeColor = 'bg-red-500 shadow-[0_0_12px_rgba(239,68,68,0.9)]';
              } else if (isMidZone) {
                activeColor = 'bg-orange-400 shadow-[0_0_10px_rgba(251,146,60,0.8)]';
              }

              return (
                <div
                  key={i}
                  style={{ height: `${55 + (i / totalBars) * 45}%` }}
                  className={`rounded-xs transition-all duration-150 ${
                    isActive ? activeColor : 'bg-neutral-800/80'
                  }`}
                />
              );
            })}
          </div>

          {/* ANGKA SPEEDOMETER DIGITAL UTAMA */}
          <div className="my-7 flex flex-col items-center justify-center relative">
            <div
              className={`font-digital text-[112px] sm:text-[132px] font-extrabold leading-none tracking-tighter transition-colors duration-200 ${
                isHighSpeed
                  ? 'text-red-500 drop-shadow-[0_0_28px_rgba(239,68,68,0.55)]'
                  : speedKmh > 0
                  ? 'text-white drop-shadow-[0_0_25px_rgba(255,85,0,0.45)]'
                  : 'text-neutral-200'
              }`}
            >
              {speedKmh}
            </div>

            <div className="flex items-center gap-2 mt-2">
              <span className="h-[2px] w-6 bg-[#FF5500]" />
              <span className="text-sm font-bold tracking-[0.3em] text-[#FF5500] uppercase">
                KM / H
              </span>
              <span className="h-[2px] w-6 bg-[#FF5500]" />
            </div>
          </div>

          {/* INFO RATA-RATA KECEPATAN */}
          <div className="flex items-center justify-between pt-3 border-t border-neutral-800/80 text-xs text-neutral-400">
            <span>AVG SPEED</span>
            <span className="font-digital font-bold text-neutral-200">
              {avgSpeed} <span className="text-[#FF5500]">KM/H</span>
            </span>
          </div>
        </div>

        {/* TRIP STRIP: 3 METRIK UTAMA */}
        <div className="grid grid-cols-3 gap-2.5 mt-3">
          {/* TRIP DISTANCE */}
          <div className="bg-neutral-950/90 border border-neutral-800/90 rounded-2xl p-3 flex flex-col justify-between">
            <div className="flex items-center gap-1 text-[10px] font-bold tracking-wider text-neutral-400 uppercase">
              <Route className="w-3.5 h-3.5 text-[#FF5500]" />
              <span>TRIP</span>
            </div>
            <div className="font-digital text-xl font-bold text-white mt-1.5">
              {distanceKm.toFixed(1)}
              <span className="text-[11px] font-normal text-neutral-400 ml-1">km</span>
            </div>
          </div>

          {/* TOP SPEED */}
          <div className="bg-neutral-950/90 border border-neutral-800/90 rounded-2xl p-3 flex flex-col justify-between">
            <div className="flex items-center gap-1 text-[10px] font-bold tracking-wider text-neutral-400 uppercase">
              <Trophy className="w-3.5 h-3.5 text-[#FF5500]" />
              <span>TOP</span>
            </div>
            <div className="font-digital text-xl font-bold text-[#FF5500] mt-1.5">
              {maxSpeed}
              <span className="text-[11px] font-normal text-neutral-400 ml-1">km/h</span>
            </div>
          </div>

          {/* DURATION */}
          <div className="bg-neutral-950/90 border border-neutral-800/90 rounded-2xl p-3 flex flex-col justify-between">
            <div className="flex items-center gap-1 text-[10px] font-bold tracking-wider text-neutral-400 uppercase">
              <Clock className="w-3.5 h-3.5 text-[#FF5500]" />
              <span>TIME</span>
            </div>
            <div className="font-digital text-xl font-bold text-white mt-1.5">
              {formatDuration(elapsedSeconds)}
            </div>
          </div>
        </div>
      </main>

      {/* TOMBOL KONTROL GLOVE-FRIENDLY */}
      <footer className="max-w-md w-full mx-auto space-y-2.5 pt-2">
        <div className="flex gap-2.5">
          {!isTracking ? (
            <button
              onClick={startGpsTracking}
              className="flex-1 py-4 rounded-2xl bg-[#FF5500] hover:bg-[#ff6a1f] active:scale-[0.98] text-black font-extrabold text-base tracking-wider uppercase flex items-center justify-center gap-2 shadow-[0_0_25px_rgba(255,85,0,0.4)] transition"
            >
              <Play className="w-5 h-5 fill-current" />
              <span>START RIDE</span>
            </button>
          ) : (
            <button
              onClick={stopTracking}
              className="flex-1 py-4 rounded-2xl bg-red-600 hover:bg-red-500 active:scale-[0.98] text-white font-extrabold text-base tracking-wider uppercase flex items-center justify-center gap-2 shadow-[0_0_25px_rgba(220,38,38,0.45)] transition"
            >
              <Square className="w-5 h-5 fill-current" />
              <span>STOP</span>
            </button>
          )}

          <button
            onClick={resetTrip}
            className="px-5 py-4 rounded-2xl bg-neutral-900 hover:bg-neutral-800 active:scale-[0.98] border border-neutral-800 text-neutral-300 flex items-center justify-center transition"
            title="Reset Trip"
          >
            <RotateCcw className="w-5 h-5" />
          </button>
        </div>

        {/* TOMBOL SIMULASI DYNO UNTUK TES DI MEJA KERJA */}
        {!isTracking && (
          <button
            onClick={() => {
              if (isSimulating) {
                stopTracking();
              } else {
                setIsSimulating(true);
              }
            }}
            className="w-full py-2.5 rounded-xl bg-neutral-950 hover:bg-neutral-900 border border-neutral-800/90 text-neutral-400 text-xs font-semibold tracking-wide flex items-center justify-center gap-1.5 transition"
          >
            <Flame className="w-3.5 h-3.5 text-[#FF5500]" />
            <span>
              {isSimulating ? 'HENTIKAN SIMULASI' : 'TES SIMULASI GAS (TANPA GPS)'}
            </span>
          </button>
        )}
      </footer>
    </div>
  );
}