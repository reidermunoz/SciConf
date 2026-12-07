import { isValidElement } from 'react';
import { Loader2 } from 'lucide-react';

const VARIANT_CLASSES = {
    primary:
        'border-transparent bg-brand-500 text-white shadow-xs hover:bg-brand-600 focus:ring-brand-500/30',
    secondary:
        'border-gray-300 bg-white text-gray-700 shadow-xs hover:bg-gray-50 focus:ring-gray-300/40',
    danger:
        'border-transparent bg-rose-600 text-white shadow-xs hover:bg-rose-700 focus:ring-rose-500/30',
    warning:
        'border-transparent bg-amber-600 text-white shadow-xs hover:bg-amber-700 focus:ring-amber-500/30',
    success:
        'border-transparent bg-emerald-600 text-white shadow-xs hover:bg-emerald-700 focus:ring-emerald-500/30',
    info:
        'border-transparent bg-blue-600 text-white shadow-xs hover:bg-blue-700 focus:ring-blue-500/30',
    purple:
        'border-transparent bg-purple-600 text-white shadow-xs hover:bg-purple-700 focus:ring-purple-500/30',
    'indigo-soft':
        'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 focus:ring-indigo-500/20',
    'brand-soft':
        'border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100 focus:ring-brand-500/20',
    'rose-soft':
        'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100 focus:ring-rose-500/20',
};

const SIZE_CLASSES = {
    header: 'h-9 px-3.5 rounded-xl text-xs font-medium leading-none',
    sm: 'h-9 px-3.5 rounded-lg text-xs font-semibold',
    md: 'h-10 px-4 rounded-lg text-sm font-medium',
    lg: 'h-11 px-4 rounded-lg text-sm font-medium',
};

export default function LoadingButton({
    type = 'button',
    loading = false,
    loadingText = 'Procesando...',
    disabled = false,
    icon = null,
    variant = 'primary',
    size = 'md',
    className = '',
    children,
    ...buttonProps
}) {
    const isDisabled = loading || disabled;
    const variantCls = VARIANT_CLASSES[variant] || VARIANT_CLASSES.primary;
    const sizeCls = SIZE_CLASSES[size] || SIZE_CLASSES.md;
    const stateCls = loading
        ? 'opacity-75 cursor-not-allowed pointer-events-none'
        : 'cursor-pointer disabled:cursor-not-allowed disabled:opacity-50';

    const renderIcon = () => {
        if (loading) {
            return <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />;
        }
        if (!icon) return null;
        if (isValidElement(icon)) return icon;
        const IconComponent = icon;
        return <IconComponent className="w-4 h-4 shrink-0" aria-hidden="true" />;
    };

    return (
        <button
            type={type}
            disabled={isDisabled}
            aria-busy={loading}
            className={`inline-flex items-center justify-center gap-2 border whitespace-nowrap transition-colors focus:outline-none focus:ring-2 ${sizeCls} ${variantCls} ${stateCls} ${className}`.trim()}
            {...buttonProps}
        >
            {renderIcon()}
            <span>{loading ? loadingText || children : children}</span>
        </button>
    );
}
