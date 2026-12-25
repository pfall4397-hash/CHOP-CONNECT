import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Package, Play, ShoppingBag, Volume2, VolumeX, X, ZoomIn, ZoomOut } from 'lucide-react';
import { DEFAULT_PRODUCT_PLACEHOLDER, resolveMediaUrl } from '../utils/format';

// Global coordinator ensuring only ONE product video auto-plays at a time
type PauseCallback = () => void;
let activeAutoplayId: string | null = null;
const videoPauseCallbacks = new Map<string, PauseCallback>();

function claimActiveVideo(id: string) {
  if (activeAutoplayId && activeAutoplayId !== id) {
    const prevPause = videoPauseCallbacks.get(activeAutoplayId);
    prevPause?.();
  }
  activeAutoplayId = id;
}

function releaseActiveVideo(id: string) {
  if (activeAutoplayId === id) {
    activeAutoplayId = null;
  }
}

interface ProductMediaCarouselProps {
  title: string;
  mediaType?: 'image' | 'video';
  imageUrl: string;
  imageUrls?: string[];
  videoUrl?: string;
  audioUrl?: string;
  className?: string;
  compact?: boolean;
  priceLabel?: string;
  onBuyNow?: () => void;
  overlayLayout?: boolean;
}

export function ProductMediaCarousel({
  title,
  mediaType = 'image',
  imageUrl,
  imageUrls,
  videoUrl,
  audioUrl,
  className = '',
  compact = false,
  priceLabel,
  onBuyNow,
  overlayLayout = false,
}: ProductMediaCarouselProps) {
  const slides = useMemo(() => {
    const items: { kind: 'video' | 'image'; url: string }[] = [];
    if (mediaType === 'video' && videoUrl) {
      items.push({ kind: 'video', url: resolveMediaUrl(videoUrl, '') });
    }
    const rawImages = imageUrls && imageUrls.length > 0 ? imageUrls : imageUrl ? [imageUrl] : [];
    const seen = new Set<string>();
    for (const raw of rawImages) {
      const url = resolveMediaUrl(raw, '');
      if (url && !seen.has(url)) {
        seen.add(url);
        items.push({ kind: 'image', url });
      }
    }
    if (items.length === 0) {
      items.push({ kind: 'image', url: resolveMediaUrl(imageUrl, DEFAULT_PRODUCT_PLACEHOLDER) });
    }
    return items.slice(0, 4);
  }, [mediaType, videoUrl, imageUrl, imageUrls]);

  const [index, setIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [failedUrls, setFailedUrls] = useState<Set<string>>(() => new Set());
  const [isAutoPlaying, setIsAutoPlaying] = useState(false);
  const isAutoPlayingRef = useRef(false);
  const [isMuted, setIsMuted] = useState(true);
  const [countdownSec, setCountdownSec] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inlineVideoRef = useRef<HTMLVideoElement | null>(null);
  const delayTimerRef = useRef<number | null>(null);
  const countdownIntervalRef = useRef<number | null>(null);
  const instanceId = useId();

  useEffect(() => {
    isAutoPlayingRef.current = isAutoPlaying;
  }, [isAutoPlaying]);

  useEffect(() => {
    if (index >= slides.length) {
      setIndex(0);
    }
  }, [slides.length, index]);

  const current = slides[index] || slides[0];
  const hasMultiple = slides.length > 1;
  const posterUrl = resolveMediaUrl(imageUrl, DEFAULT_PRODUCT_PLACEHOLDER);
  const isCurrentBroken = Boolean(current?.kind === 'image' && failedUrls.has(current.url));

  const stopInlineAutoplay = React.useCallback(() => {
    if (delayTimerRef.current !== null) {
      window.clearTimeout(delayTimerRef.current);
      delayTimerRef.current = null;
    }
    if (countdownIntervalRef.current !== null) {
      window.clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
    setCountdownSec(null);
    isAutoPlayingRef.current = false;
    setIsAutoPlaying(false);
    if (inlineVideoRef.current) {
      inlineVideoRef.current.pause();
    }
    releaseActiveVideo(instanceId);
  }, [instanceId]);

  useEffect(() => {
    videoPauseCallbacks.set(instanceId, stopInlineAutoplay);
    return () => {
      stopInlineAutoplay();
      videoPauseCallbacks.delete(instanceId);
    };
  }, [instanceId, stopInlineAutoplay]);

  // Dedicated playback effect so <video> is mounted and ref is populated before calling play()
  useEffect(() => {
    if (!isAutoPlaying || lightboxOpen || current?.kind !== 'video' || !current.url) {
      return;
    }
    const v = inlineVideoRef.current;
    if (!v) return;
    v.muted = isMuted;
    v.playsInline = true;
    const playPromise = v.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // Fallback: retry muted if browser blocked unmuted autoplay
        if (!v.muted) {
          v.muted = true;
          setIsMuted(true);
          v.play().catch(() => {
            stopInlineAutoplay();
          });
        } else {
          stopInlineAutoplay();
        }
      });
    }
  }, [isAutoPlaying, isMuted, lightboxOpen, current?.kind, current?.url, stopInlineAutoplay]);

  useEffect(() => {
    if (lightboxOpen || current?.kind !== 'video' || !current.url) {
      stopInlineAutoplay();
      return;
    }
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopInlineAutoplay();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const clearCountdown = () => {
      if (delayTimerRef.current !== null) {
        window.clearTimeout(delayTimerRef.current);
        delayTimerRef.current = null;
      }
      if (countdownIntervalRef.current !== null) {
        window.clearInterval(countdownIntervalRef.current);
        countdownIntervalRef.current = null;
      }
      setCountdownSec(null);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        if (entry.isIntersecting && entry.intersectionRatio >= 0.4 && !document.hidden) {
          if (delayTimerRef.current !== null || isAutoPlayingRef.current) return;
          setCountdownSec(5);
          countdownIntervalRef.current = window.setInterval(() => {
            setCountdownSec((prev) => (prev && prev > 1 ? prev - 1 : null));
          }, 1000);
          delayTimerRef.current = window.setTimeout(() => {
            clearCountdown();
            if (document.hidden) return;
            claimActiveVideo(instanceId);
            isAutoPlayingRef.current = true;
            setIsAutoPlaying(true);
          }, 5000);
        } else if (!entry.isIntersecting || entry.intersectionRatio < 0.35) {
          stopInlineAutoplay();
        }
      },
      { threshold: [0, 0.35, 0.4, 0.7] },
    );

    observer.observe(el);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      observer.disconnect();
      clearCountdown();
      stopInlineAutoplay();
    };
  }, [current?.kind, current?.url, lightboxOpen, instanceId, stopInlineAutoplay]);

  useEffect(() => {
    if (!lightboxOpen) {
      setZoomed(false);
      return;
    }
    stopInlineAutoplay();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxOpen(false);
      } else if (e.key === 'ArrowLeft' && slides.length > 1) {
        setZoomed(false);
        setIndex((prev) => (prev - 1 + slides.length) % slides.length);
      } else if (e.key === 'ArrowRight' && slides.length > 1) {
        setZoomed(false);
        setIndex((prev) => (prev + 1) % slides.length);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [lightboxOpen, slides.length, stopInlineAutoplay]);

  const markBroken = (url: string) => {
    setFailedUrls((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  };

  const goPrev = (e: React.MouseEvent) => {
    e.stopPropagation();
    stopInlineAutoplay();
    setZoomed(false);
    setIndex((prev) => (prev - 1 + slides.length) % slides.length);
  };

  const goNext = (e: React.MouseEvent) => {
    e.stopPropagation();
    stopInlineAutoplay();
    setZoomed(false);
    setIndex((prev) => (prev + 1) % slides.length);
  };

  const openLightbox = (e: React.MouseEvent) => {
    e.stopPropagation();
    stopInlineAutoplay();
    setZoomed(false);
    setLightboxOpen(true);
  };

  const toggleInlineVideo = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (isAutoPlayingRef.current) {
      stopInlineAutoplay();
    } else {
      if (delayTimerRef.current !== null) {
        window.clearTimeout(delayTimerRef.current);
        delayTimerRef.current = null;
      }
      if (countdownIntervalRef.current !== null) {
        window.clearInterval(countdownIntervalRef.current);
        countdownIntervalRef.current = null;
      }
      setCountdownSec(null);
      claimActiveVideo(instanceId);
      isAutoPlayingRef.current = true;
      setIsAutoPlaying(true);
    }
  };

  return (
    <>
      <div
        ref={containerRef}
        className={`relative w-full h-full overflow-hidden group select-none ${className}`}
      >
        {current?.kind === 'video' ? (
          overlayLayout ? (
            <div
              onClick={toggleInlineVideo}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  toggleInlineVideo();
                }
              }}
              aria-label={isAutoPlaying ? `Mettre en pause la vidéo ${title}` : `Lire la vidéo ${title}`}
              className="relative w-full h-full bg-black cursor-pointer"
            >
              {isAutoPlaying ? (
                <>
                  <video
                    ref={inlineVideoRef}
                    src={current.url}
                    poster={posterUrl !== DEFAULT_PRODUCT_PLACEHOLDER ? posterUrl : undefined}
                    autoPlay
                    muted={isMuted}
                    loop
                    playsInline
                    disablePictureInPicture
                    controlsList="nofullscreen nodownload"
                    preload="auto"
                    onPlay={() => claimActiveVideo(instanceId)}
                    className="w-full h-full object-cover bg-black"
                  />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const nextMuted = !isMuted;
                      setIsMuted(nextMuted);
                      if (inlineVideoRef.current) {
                        inlineVideoRef.current.muted = nextMuted;
                      }
                    }}
                    aria-label={isMuted ? 'Activer le son' : 'Couper le son'}
                    className="glass-icon-btn-dark absolute top-[66px] right-3 z-20 w-9 h-9"
                  >
                    {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                </>
              ) : (
                <>
                  {imageUrl && posterUrl !== DEFAULT_PRODUCT_PLACEHOLDER && !failedUrls.has(posterUrl) ? (
                    <img
                      src={posterUrl}
                      alt={title}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={() => markBroken(posterUrl)}
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                    />
                  ) : (
                    <video
                      src={current.url}
                      preload="metadata"
                      muted
                      playsInline
                      disablePictureInPicture
                      controlsList="nofullscreen nodownload"
                      className="w-full h-full object-cover bg-black pointer-events-none"
                    />
                  )}
                  <button
                    type="button"
                    onClick={toggleInlineVideo}
                    aria-label={`Lire la vidéo ${title}`}
                    className="glass-icon-btn-dark absolute left-1/2 top-[38%] -translate-x-1/2 -translate-y-1/2 z-20 w-14 h-14 hover:!bg-emerald-500/85"
                  >
                    <Play className="w-6 h-6 fill-current ml-0.5" />
                  </button>
                  {countdownSec !== null && (
                    <span className="absolute top-[66px] right-3 z-20 px-2.5 py-1 rounded-full bg-black/60 text-white text-[10px] font-semibold tabular-nums backdrop-blur-md border border-white/15 pointer-events-none">
                      Lecture dans {countdownSec}s
                    </span>
                  )}
                </>
              )}
            </div>
          ) : (
            <div className="relative w-full h-full bg-black">
              <video
                ref={inlineVideoRef}
                src={current.url}
                poster={posterUrl}
                controls
                disablePictureInPicture
                controlsList="nofullscreen"
                muted={isAutoPlaying ? isMuted : undefined}
                loop={isAutoPlaying}
                playsInline
                preload="metadata"
                onPlay={() => claimActiveVideo(instanceId)}
                className="w-full h-full object-cover bg-black"
              />
              {countdownSec !== null && !isAutoPlaying && (
                <span className="absolute top-2.5 right-2.5 z-10 px-2 py-0.5 rounded-full bg-black/65 text-white text-[10px] font-semibold backdrop-blur-sm pointer-events-none">
                  Lecture dans {countdownSec}s
                </span>
              )}
            </div>
          )
        ) : isCurrentBroken ? (
          <div
            onClick={openLightbox}
            className="w-full h-full bg-gradient-to-br from-slate-100 via-slate-50 to-emerald-50/50 dark:from-slate-900 dark:via-slate-900 dark:to-emerald-950/30 flex flex-col items-center justify-center p-4 text-center gap-2 cursor-pointer"
          >
            <Package className="w-8 h-8 text-slate-400 dark:text-slate-600" />
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 line-clamp-2 max-w-[180px]">
              {title}
            </span>
          </div>
        ) : (
          <img
            src={current?.url || posterUrl}
            alt={`${title} (${index + 1}/${slides.length})`}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => current?.url && markBroken(current.url)}
            onClick={openLightbox}
            title="Cliquer pour voir de près"
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02] cursor-zoom-in"
          />
        )}

        {current?.kind !== 'video' && !isCurrentBroken && (
          <button
            type="button"
            onClick={openLightbox}
            aria-label="Voir de près"
            title="Voir de près"
            className={`glass-icon-btn-dark absolute ${
              overlayLayout
                ? 'top-[66px] left-3 z-20 opacity-0 sm:group-hover:opacity-95 focus-visible:opacity-100'
                : 'top-2.5 left-2.5 z-10 opacity-90 sm:opacity-0 sm:group-hover:opacity-100'
            } transition-opacity w-9 h-9`}
          >
            <ZoomIn className="w-4 h-4" />
          </button>
        )}

        {hasMultiple && (
          <>
            <button
              type="button"
              onClick={goPrev}
              aria-label="Photo précédente"
              className={`glass-icon-btn-dark absolute left-2.5 ${
                overlayLayout ? 'top-[38%] z-20' : 'top-1/2 z-10'
              } -translate-y-1/2 ${
                compact ? 'w-8 h-8' : 'w-9 h-9'
              }`}
            >
              <ChevronLeft className={compact ? 'w-4 h-4' : 'w-5 h-5'} />
            </button>

            <button
              type="button"
              onClick={goNext}
              aria-label="Photo suivante"
              className={`glass-icon-btn-dark absolute right-2.5 ${
                overlayLayout ? 'top-[38%] z-20' : 'top-1/2 z-10'
              } -translate-y-1/2 ${
                compact ? 'w-8 h-8' : 'w-9 h-9'
              }`}
            >
              <ChevronRight className={compact ? 'w-4 h-4' : 'w-5 h-5'} />
            </button>

            {/* Slide counter */}
            <div
              className={`absolute ${
                overlayLayout ? 'top-[66px] right-3 z-20' : 'top-2.5 right-2.5 z-10'
              } px-2 py-0.5 rounded-full bg-black/50 text-white text-[11px] font-mono-num backdrop-blur-sm`}
            >
              {index + 1}/{slides.length}
            </div>

            {current?.kind !== 'video' && (
              <div
                className={`absolute ${
                  overlayLayout ? 'top-[69px] z-20' : 'bottom-2.5 z-10'
                } left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-2 py-1 rounded-full bg-black/40 backdrop-blur-sm`}
              >
                {slides.map((_, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIndex(i);
                    }}
                    aria-label={`Voir média ${i + 1}`}
                    className={`h-1.5 rounded-full transition-all ${
                      i === index ? 'w-4 bg-white' : 'w-1.5 bg-white/55 hover:bg-white/80'
                    }`}
                  />
                ))}
              </div>
            )}
          </>
        )}

        {audioUrl && (
          <div
            onClick={(e) => e.stopPropagation()}
            className={`absolute left-2 right-2 z-20 flex items-center gap-2 rounded-xl bg-black/75 backdrop-blur-sm px-2.5 py-1.5 text-white ${
              overlayLayout
                ? 'top-[104px]'
                : hasMultiple && current?.kind !== 'video'
                  ? 'bottom-9'
                  : 'bottom-2'
            }`}
          >
            <Volume2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <audio
              src={resolveMediaUrl(audioUrl, '')}
              controls
              preload="metadata"
              className="w-full h-7 accent-emerald-500"
            />
          </div>
        )}
      </div>

      {lightboxOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Aperçu de ${title}`}
            onClick={() => setLightboxOpen(false)}
            className="fixed inset-0 z-[100] bg-black/92 backdrop-blur-sm flex flex-col"
          >
            {/* Top Toolbar */}
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3 bg-black/50 border-b border-white/10 text-white shrink-0"
            >
              <div className="min-w-0">
                <p className="text-sm sm:text-base font-semibold truncate">{title}</p>
                <p className="text-xs text-white/70 font-mono-num">
                  {hasMultiple ? `Média ${index + 1} sur ${slides.length}` : 'Aperçu détaillé'}
                  {priceLabel ? ` · ${priceLabel}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {current?.kind !== 'video' && (
                  <button
                    type="button"
                    onClick={() => setZoomed((prev) => !prev)}
                    aria-label={zoomed ? 'Réduire le zoom' : 'Zoomer'}
                    className="glass-icon-btn-dark h-10 px-3.5 text-xs font-semibold gap-1.5"
                  >
                    {zoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
                    <span className="hidden sm:inline">{zoomed ? 'Vue normale' : 'Zoomer'}</span>
                  </button>
                )}
                {onBuyNow && (
                  <button
                    type="button"
                    onClick={() => {
                      setLightboxOpen(false);
                      onBuyNow();
                    }}
                    className="h-10 px-4 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white border border-white/25 text-xs font-bold inline-flex items-center gap-1.5 shadow-md"
                  >
                    <ShoppingBag className="w-4 h-4" />
                    Acheter
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setLightboxOpen(false)}
                  aria-label="Fermer l’aperçu"
                  className="glass-icon-btn-dark h-10 w-10"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Main Close-up Media Stage */}
            <div className="relative flex-1 min-h-0 flex items-center justify-center p-1 sm:p-3 overflow-auto bg-black">
              {current?.kind === 'video' ? (
                <video
                  src={current.url}
                  poster={posterUrl}
                  controls
                  autoPlay
                  playsInline
                  onClick={(e) => e.stopPropagation()}
                  className="w-full h-full max-h-full max-w-full object-contain"
                />
              ) : (
                <img
                  src={isCurrentBroken ? DEFAULT_PRODUCT_PLACEHOLDER : current?.url || posterUrl}
                  alt={title}
                  referrerPolicy="no-referrer"
                  onError={() => current?.url && markBroken(current.url)}
                  onClick={(e) => {
                    e.stopPropagation();
                    setZoomed((prev) => !prev);
                  }}
                  className={`transition-transform duration-300 select-none ${
                    zoomed
                      ? 'max-w-none max-h-none w-[150vw] sm:w-[1300px] object-contain cursor-zoom-out'
                      : 'w-full h-full max-h-full max-w-full object-contain cursor-zoom-in'
                  }`}
                />
              )}

              {hasMultiple && (
                <>
                  <button
                    type="button"
                    onClick={goPrev}
                    aria-label="Photo précédente"
                    className="glass-icon-btn-dark fixed left-3 sm:left-6 top-1/2 -translate-y-1/2 z-20 h-11 w-11"
                  >
                    <ChevronLeft className="w-6 h-6" />
                  </button>
                  <button
                    type="button"
                    onClick={goNext}
                    aria-label="Photo suivante"
                    className="glass-icon-btn-dark fixed right-3 sm:right-6 top-1/2 -translate-y-1/2 z-20 h-11 w-11"
                  >
                    <ChevronRight className="w-6 h-6" />
                  </button>
                </>
              )}
            </div>

            {/* Bottom Thumbnail Strip */}
            {hasMultiple && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="flex items-center justify-center gap-2 px-4 py-3 bg-black/50 border-t border-white/10 overflow-x-auto shrink-0"
              >
                {slides.map((s, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setZoomed(false);
                      setIndex(i);
                    }}
                    className={`w-14 h-14 rounded-lg overflow-hidden border-2 shrink-0 transition-all ${
                      i === index ? 'border-emerald-400 scale-105' : 'border-white/20 opacity-65 hover:opacity-100'
                    }`}
                  >
                    {s.kind === 'video' ? (
                      <div className="w-full h-full bg-slate-800 text-white text-[10px] font-semibold flex items-center justify-center">
                        Vidéo
                      </div>
                    ) : (
                      <img
                        src={failedUrls.has(s.url) ? DEFAULT_PRODUCT_PLACEHOLDER : s.url}
                        alt={`${title} ${i + 1}`}
                        referrerPolicy="no-referrer"
                        onError={() => markBroken(s.url)}
                        className="w-full h-full object-cover"
                      />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
