import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  children: React.ReactNode;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = 'max-w-2xl',
  children,
}: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#072415]/60 backdrop-blur-sm p-4 no-print eco-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${maxWidthClass} max-h-[90vh] flex flex-col rounded-[14px] bg-white/95 backdrop-blur-xl border border-[#4CAF1F]/30 shadow-[0_24px_56px_-16px_rgba(7,36,21,0.45),0_0_24px_-6px_rgba(82,229,38,0.22)] overflow-hidden eco-modal-panel`}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-[#E2E8DF]/90 bg-gradient-to-r from-white via-white to-[#E8F5E0]/40">
          <div>
            <h2 id="modal-title" className="text-lg font-bold text-[#14281D]">
              {title}
            </h2>
            {subtitle && <p className="text-sm text-[#5F7367] mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-[10px] text-[#5F7367] hover:bg-[#E8F5E0] hover:text-[#0E5A33] transition-all duration-150 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </div>
  );
}
