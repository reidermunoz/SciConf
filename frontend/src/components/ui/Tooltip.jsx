export default function Tooltip({
    text,
    position = "bottom",
    align = "center",
    className = "",
    children,
}) {
    if (!text) return children;

    const positionClasses =
        position === "top" ? "bottom-full mb-2" : "top-full mt-2";

    const alignClasses =
        align === "right"
            ? "right-0"
            : align === "left"
            ? "left-0"
            : "left-1/2 -translate-x-1/2";

    const wrapperClasses = className
        ? `group ${className}`
        : "relative inline-flex items-center group";

    return (
        <span className={wrapperClasses}>
            {children}
            <span
                role="tooltip"
                className={`pointer-events-none invisible absolute z-50 px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-medium whitespace-nowrap shadow-lg opacity-0 scale-95 group-hover:visible group-hover:opacity-100 group-hover:scale-100 group-focus-within:visible group-focus-within:opacity-100 group-focus-within:scale-100 transition-all duration-150 ${positionClasses} ${alignClasses}`}
            >
                {text}
            </span>
        </span>
    );
}
