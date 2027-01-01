import React, { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../../contexts/AppContext';

interface Props {
  visible: boolean;
  images: string[];
  initialIndex?: number;
  onClose: () => void;
}

/** Photos over the whole window: click to zoom, arrows to move, Escape to close. */
export default function ImageViewer({ visible, images, initialIndex = 0, onClose }: Props) {
  const isRTL = useApp().language === 'ar';
  const [index, setIndex] = useState(initialIndex);
  const [isZoomed, setIsZoomed] = useState(false);
  const count = images.length;

  useEffect(() => {
    if (visible) setIndex(initialIndex);
    setIsZoomed(false);
  }, [visible, initialIndex]);

  const move = useCallback(
    (step: number) => {
      setIsZoomed(false);
      setIndex((i) => (i + step + count) % count);
    },
    [count],
  );

  useEffect(() => {
    if (!visible || !count) return;
    const onKey = (e: KeyboardEvent) => {
      const forward = isRTL ? 'ArrowLeft' : 'ArrowRight';
      const back = isRTL ? 'ArrowRight' : 'ArrowLeft';
      if (e.key === 'Escape') onClose();
      else if (e.key === forward) move(1);
      else if (e.key === back) move(-1);
      else return;
      // A pop-up underneath listens for Escape too; close only the photo.
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [visible, count, isRTL, move, onClose]);

  if (!visible || !count) return null;

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={isRTL ? 'صورة' : 'Photo'} style={backdrop} onClick={onClose}>
      <img
        src={images[Math.min(index, count - 1)]}
        alt=""
        onClick={(e) => { e.stopPropagation(); setIsZoomed((z) => !z); }}
        style={isZoomed ? { ...photo, ...zoomed } : photo}
      />
      <button type="button" autoFocus aria-label={isRTL ? 'إغلاق' : 'Close'} onClick={onClose} style={{ ...button, top: 20, right: 20 }}>
        ✕
      </button>
      {count > 1 && (
        <>
          <button
            type="button"
            aria-label={isRTL ? 'التالية' : 'Previous'}
            onClick={(e) => { e.stopPropagation(); move(isRTL ? 1 : -1); }}
            style={{ ...button, left: 20, top: 'calc(50% - 22px)' }}
          >
            ‹
          </button>
          <button
            type="button"
            aria-label={isRTL ? 'السابقة' : 'Next'}
            onClick={(e) => { e.stopPropagation(); move(isRTL ? -1 : 1); }}
            style={{ ...button, right: 20, top: 'calc(50% - 22px)' }}
          >
            ›
          </button>
          <div style={counter}>{`${index + 1} / ${count}`}</div>
        </>
      )}
    </div>,
    document.body,
  );
}

const backdrop: CSSProperties = {
  position: 'fixed', inset: 0, zIndex: 100000, background: 'rgba(0,0,0,0.92)', overflow: 'auto',
  display: 'grid', placeItems: 'center',
};
const photo: CSSProperties = { maxWidth: '92vw', maxHeight: '92vh', objectFit: 'contain', cursor: 'zoom-in' };
const zoomed: CSSProperties = { maxWidth: 'none', maxHeight: 'none', width: '180vw', cursor: 'zoom-out' };
const button: CSSProperties = {
  position: 'fixed', width: 44, height: 44, borderRadius: 22, border: 0, cursor: 'pointer',
  background: 'rgba(255,255,255,0.16)', color: '#fff', fontSize: 20,
};
const counter: CSSProperties = {
  position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', color: '#fff',
  background: 'rgba(0,0,0,0.6)', padding: '6px 14px', borderRadius: 999, fontSize: 14,
};
