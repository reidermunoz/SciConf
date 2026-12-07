import { useState, useRef, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";

export default function Tooltip({
    text,
    position = "bottom",
    align = "center",
    className = "",
    tooltipClassName = "",
    children,
}) {
    const [open, setOpen] = useState(false);
    const [coords, setCoords] = useState(null);
    const triggerRef = useRef(null);

    const updatePosition = useCallback(() => {
        const el = triggerRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const top = position === "top" ? rect.top - 8 : rect.bottom + 8;
        const left =
            align === "right"
                ? rect.right
                : align === "left"
                ? rect.left
                : rect.left + rect.width / 2;
        setCoords({ top, left });
    }, [position, align]);

    const handleShow = () => {
        updatePosition();
        setOpen(true);
    };

    const handleHide = () => {
        setOpen(false);
    };

    useEffect(() => {
        if (!open) return;
        const handleScrollOrResize = () => setOpen(false);
        window.addEventListener("scroll", handleScrollOrResize, true);
        window.addEventListener("resize", handleScrollOrResize);
        return () => {
            window.removeEventListener("scroll", handleScrollOrResize, true);
            window.removeEventListener("resize", handleScrollOrResize);
        };
    }, [open]);

    if (!text) return children;

    const translateX =
        align === "right" ? "-100%" : align === "left" ? "0%" : "-50%";
    const translateY = position === "top" ? "-100%" : "0%";

    const wrapperClasses = className
        ? `group ${className}`
        : "relative inline-flex items-center group";

    const textWrapClasses = tooltipClassName.includes("whitespace-")
        ? tooltipClassName
        : `whitespace-nowrap ${tooltipClassName}`.trim();

    return (
        <span
            ref={triggerRef}
            onMouseEnter={handleShow}
            onMouseLeave={handleHide}
            onFocus={handleShow}
            onBlur={handleHide}
            className={wrapperClasses}
        >
            {children}
            {open &&
                coords &&
                typeof document !== "undefined" &&
                createPortal(
                    <span
                        role="tooltip"
                        style={{
                            position: "fixed",
                            top: `${coords.top}px`,
                            left: `${coords.left}px`,
                            transform: `translate(${translateX}, ${translateY})`,
                        }}
                        className={`pointer-events-none z-[9999] px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-medium shadow-lg ${textWrapClasses}`}
                    >
                        {text}
                    </span>,
                    document.body
                )}
        </span>
    );
}
