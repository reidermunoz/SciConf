import { useRef } from 'react';
import { Calendar, Clock } from 'lucide-react';
import Tooltip from './Tooltip';

const PICKER_CONFIG = {
    date: {
        Icon: Calendar,
        defaultTooltip: 'Seleccionar fecha',
    },
    time: {
        Icon: Clock,
        defaultTooltip: 'Seleccionar hora',
    },
    'datetime-local': {
        Icon: Calendar,
        defaultTooltip: 'Seleccionar fecha y hora',
    },
};

export default function PickerInput({
    type = 'date',
    className = '',
    disabled = false,
    onClick,
    ariaLabel,
    tooltipText,
    tooltipPosition = 'top',
    tooltipAlign = 'right',
    ...inputProps
}) {
    const inputRef = useRef(null);
    const { Icon, defaultTooltip } = PICKER_CONFIG[type] || PICKER_CONFIG.date;
    const resolvedTooltip = tooltipText || defaultTooltip;

    const handleOpenPicker = (focusFirst = false) => {
        if (disabled || !inputRef.current) return;
        try {
            if (focusFirst) {
                inputRef.current.focus();
            }
            inputRef.current.showPicker?.();
        } catch {
            // Navegadores sin soporte de showPicker() o fuera de gesto soportado
        }
    };

    const borderClass = className.includes('border-') ? '' : 'border-gray-300';

    return (
        <div className="relative">
            <input
                ref={inputRef}
                type={type}
                disabled={disabled}
                onClick={(e) => {
                    onClick?.(e);
                    handleOpenPicker(false);
                }}
                className={`h-10 w-full cursor-pointer rounded-lg border bg-white pl-3 pr-11 text-xs outline-none transition focus:border-brand-500 disabled:cursor-not-allowed disabled:bg-gray-50 [&::-webkit-calendar-picker-indicator]:opacity-0 [&::-webkit-calendar-picker-indicator]:pointer-events-none ${borderClass} ${className}`.trim()}
                {...inputProps}
            />
            <Tooltip
                text={resolvedTooltip}
                position={tooltipPosition}
                align={tooltipAlign}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex items-center"
            >
                <button
                    type="button"
                    disabled={disabled}
                    onClick={() => handleOpenPicker(true)}
                    aria-label={ariaLabel || resolvedTooltip}
                    className="p-1.5 rounded-lg bg-slate-100 text-slate-600 border border-slate-200/80 hover:bg-blue-50 hover:text-blue-600 hover:border-blue-200 active:scale-95 transition-all duration-150 cursor-pointer disabled:pointer-events-none disabled:opacity-50"
                >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>
            </Tooltip>
        </div>
    );
}
