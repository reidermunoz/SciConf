import { useState, useEffect } from "react";

const SIZE_CLASSES = {
    xs: "size-5 text-[10px]",
    sm: "size-7 text-xs",
    md: "size-9 text-sm",
    lg: "size-11 text-base",
    xl: "size-16 text-2xl",
};

const VARIANT_CLASSES = {
    brand: "bg-brand-50 font-semibold text-brand-600",
    gradient:
        "bg-gradient-to-br from-blue-600 to-indigo-600 font-semibold text-white shadow-sm",
};

/**
 * Componente reutilizable de avatar de usuario.
 * - Recibe `user` (objeto con `avatar`, `first_name`, `last_name`, `username`, `full_name`)
 *   o bien `src` y `name` directamente.
 * - Si tiene foto de perfil válida, muestra `<img>` con `object-cover object-center`.
 * - Si no tiene foto o si la imagen falla al cargar (`onError`), muestra el círculo/contenedor
 *   de color con la letra inicial del usuario.
 */
export default function UserAvatar({
    user = null,
    src = "",
    name = "",
    size = "md",
    variant = "brand",
    rounded = "rounded-full",
    className = "",
}) {
    const resolvedSrc = src || user?.avatar || "";
    const resolvedName =
        name ||
        user?.full_name ||
        (user?.first_name
            ? `${user.first_name} ${user.last_name || ""}`.trim()
            : "") ||
        user?.username ||
        user?.email ||
        "Usuario";

    const [imgError, setImgError] = useState(false);

    useEffect(() => {
        setImgError(false);
    }, [resolvedSrc]);

    const initialLetter =
        String(resolvedName).trim().charAt(0).toUpperCase() || "U";

    const sizeCls = SIZE_CLASSES[size] || SIZE_CLASSES.md;
    const variantCls = VARIANT_CLASSES[variant] || VARIANT_CLASSES.brand;
    const showImage = Boolean(resolvedSrc) && !imgError;

    return (
        <div
            className={`relative flex shrink-0 items-center justify-center overflow-hidden select-none ${rounded} ${sizeCls} ${variantCls} ${className}`}
        >
            {showImage ? (
                <img
                    src={resolvedSrc}
                    alt={resolvedName}
                    onError={() => setImgError(true)}
                    className={`h-full w-full ${rounded} object-cover object-center`}
                />
            ) : (
                <span>{initialLetter}</span>
            )}
        </div>
    );
}
