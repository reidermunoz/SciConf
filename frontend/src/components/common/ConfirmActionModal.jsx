import { useEffect } from 'react';

export default function ConfirmActionModal({
    isOpen,
    onClose,
    onConfirm,
    title = 'Confirmar acción',
    message,
    confirmText = 'Confirmar',
    cancelText = 'Cancelar',
    variant = 'warning', // 'danger' | 'warning' | 'info'
    iconType = 'default', // 'default' | 'logout'
    loading = false,
}) {
    useEffect(() => {
        if (!isOpen) return;
        const handleKeyDown = (e) => {
            if (e.key === 'Escape' && !loading && onClose) {
                onClose();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, loading, onClose]);

    if (!isOpen) return null;

    const stylesByVariant = {
        danger: {
            iconBg: 'bg-rose-100 text-rose-600 ring-4 ring-rose-50',
            confirmBtn: 'bg-rose-600 hover:bg-rose-700 focus:ring-rose-500/30',
        },
        warning: {
            iconBg: 'bg-amber-100 text-amber-700 ring-4 ring-amber-50',
            confirmBtn: 'bg-amber-600 hover:bg-amber-700 focus:ring-amber-500/30',
        },
        info: {
            iconBg: 'bg-blue-100 text-blue-600 ring-4 ring-blue-50',
            confirmBtn: 'bg-blue-600 hover:bg-blue-700 focus:ring-blue-500/30',
        },
    };

    const styles = stylesByVariant[variant] || stylesByVariant.warning;

    const renderIcon = () => {
        if (iconType === 'logout') {
            return (
                <svg
                    className="size-5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                >
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                    <polyline points="16 17 21 12 16 7" />
                    <line x1="21" y1="12" x2="9" y2="12" />
                </svg>
            );
        }
        if (variant === 'info') {
            return (
                <svg
                    className="size-5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                >
                    <circle cx="12" cy="12" r="10" />
                    <path d="M12 16v-4" />
                    <path d="M12 8h.01" />
                </svg>
            );
        }
        return (
            <svg
                className="size-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
            >
                <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                <line x1="12" y1="9" x2="12" y2="13" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
        );
    };

    const handleBackdropClick = () => {
        if (!loading && onClose) {
            onClose();
        }
    };

    return (
        <div
            onClick={handleBackdropClick}
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-modal-title"
            className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs"
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl transition-all"
            >
                <div className="flex items-start gap-4">
                    <div
                        className={`flex size-11 shrink-0 items-center justify-center rounded-full ${styles.iconBg}`}
                    >
                        {renderIcon()}
                    </div>
                    <div className="flex-1">
                        <h3
                            id="confirm-modal-title"
                            className="text-base font-bold text-slate-900"
                        >
                            {title}
                        </h3>
                        <div className="mt-2 text-sm leading-relaxed text-slate-600">
                            {message}
                        </div>
                    </div>
                </div>

                <div className="mt-6 flex justify-end gap-2.5 border-t border-slate-100 pt-4">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={loading}
                        className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                    >
                        {cancelText}
                    </button>
                    <button
                        type="button"
                        onClick={onConfirm}
                        disabled={loading}
                        className={`rounded-lg px-4 py-2 text-sm font-semibold text-white shadow-xs transition focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60 ${styles.confirmBtn}`}
                    >
                        {loading ? 'Procesando...' : confirmText}
                    </button>
                </div>
            </div>
        </div>
    );
}
