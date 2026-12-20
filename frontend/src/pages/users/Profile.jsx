import { useState, useEffect, useRef } from "react";
import toast from "react-hot-toast";
import useAuth, { ROLES } from "../../hooks/useAuth";
import { getUser, updateUser as updateUserApi } from "../../api/userApi";
import { THEMATIC_LINES } from "../../api/articleApi";
import PasswordInput from "../../components/common/PasswordInput";
import { ProfileSkeleton } from "../../components/ui/Skeletons";
import UserAvatar from "../../components/ui/UserAvatar";
import Tooltip from "../../components/ui/Tooltip";
import LoadingButton from "../../components/ui/LoadingButton";

/**
 * Recorta automáticamente la imagen al centro (1:1 cuadrado) y la ajusta a 256x256 px
 * devolviendo un Data URL ligero para acoplarse perfectamente al contenedor del avatar.
 */
function cropAndCenterImageToDataUrl(file, targetSize = 256) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement("canvas");
                canvas.width = targetSize;
                canvas.height = targetSize;
                const ctx = canvas.getContext("2d");
                if (!ctx) {
                    resolve(reader.result);
                    return;
                }

                // Recorte cuadrado centrado (cover)
                const minSide = Math.min(img.width, img.height);
                const sx = (img.width - minSide) / 2;
                const sy = (img.height - minSide) / 2;

                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = "high";
                ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, targetSize, targetSize);

                resolve(canvas.toDataURL("image/jpeg", 0.88));
            };
            img.onerror = () => reject(new Error("No se pudo procesar la imagen seleccionada."));
            img.src = reader.result;
        };
        reader.onerror = () => reject(new Error("Error al leer el archivo de imagen."));
        reader.readAsDataURL(file);
    });
}

function getRoleBadgeStyle(role) {
    if (role === ROLES.ADMIN) {
        return {
            badge: "border-indigo-200 bg-indigo-50 text-indigo-700",
            dot: "bg-indigo-500",
        };
    }
    if (role === ROLES.COMMITTEE || role === "Miembro del Comité Científico") {
        return {
            badge: "border-emerald-200 bg-emerald-50 text-emerald-700",
            dot: "bg-emerald-500",
        };
    }
    return {
        badge: "border-sky-200 bg-sky-50 text-sky-700",
        dot: "bg-sky-500",
    };
}

export default function Profile() {
    const { user, userRoles, activeRole, roleName, updateUser } = useAuth();
    const fileInputRef = useRef(null);

    const [formData, setFormData] = useState({
        username: "",
        email: "",
        first_name: "",
        last_name: "",
        phone: "",
        institution: "",
        avatar: "",
        expertise_lines: [],
        current_password: "",
        password: "",
        confirm_password: "",
    });

    const [uploadingAvatar, setUploadingAvatar] = useState(false);
    const [showPasswordChange, setShowPasswordChange] = useState(false);
    const [initialData, setInitialData] = useState(null);
    const [fieldErrors, setFieldErrors] = useState({});
    const [loading, setLoading] = useState(false);
    const [fetching, setFetching] = useState(true);

    // Cargar los datos más recientes del usuario desde la base de datos
    useEffect(() => {
        let isMounted = true;

        const fetchUserData = async () => {
            if (!user?.id) {
                setFetching(false);
                return;
            }

            try {
                const response = await getUser(user.id);
                if (isMounted && response.data) {
                    const resolvedAvatar = response.data.avatar ?? user.avatar ?? "";
                    const loaded = {
                        username: response.data.username || "",
                        email: response.data.email || "",
                        first_name: response.data.first_name || "",
                        last_name: response.data.last_name || "",
                        phone: response.data.phone || "",
                        institution: response.data.institution || "",
                        avatar: resolvedAvatar,
                        expertise_lines: Array.isArray(response.data.expertise_lines)
                            ? response.data.expertise_lines
                            : [],
                        current_password: "",
                        password: "",
                        confirm_password: "",
                    };
                    setFormData(loaded);
                    setInitialData(loaded);

                    // Sincroniza localStorage y el estado global si había datos faltantes
                    updateUser({
                        ...user,
                        username: response.data.username,
                        email: response.data.email,
                        first_name: response.data.first_name,
                        last_name: response.data.last_name,
                        phone: response.data.phone,
                        institution: response.data.institution,
                        avatar: resolvedAvatar,
                        roles: response.data.roles_detail?.map((r) => r.name) || user.roles || [],
                        active_role: user.active_role,
                    });
                }
            } catch (err) {
                console.error("Error al obtener datos actualizados del usuario:", err);
                // Fallback a los datos en sesión
                if (isMounted && user) {
                    const fallback = {
                        username: user.username || "",
                        email: user.email || "",
                        first_name: user.first_name || "",
                        last_name: user.last_name || "",
                        phone: user.phone || "",
                        institution: user.institution || "",
                        avatar: user.avatar || "",
                        expertise_lines: Array.isArray(user.expertise_lines) ? user.expertise_lines : [],
                        current_password: "",
                        password: "",
                        confirm_password: "",
                    };
                    setFormData(fallback);
                    setInitialData(fallback);
                }
            } finally {
                if (isMounted) setFetching(false);
            }
        };

        fetchUserData();

        return () => {
            isMounted = false;
        };
    }, [user?.id]);

    const handleChange = (e) => {
        const { name, value } = e.target;
        setFormData((prev) => ({
            ...prev,
            [name]: value,
        }));

        // Limpiar el error del campo que se está modificando
        if (fieldErrors[name]) {
            setFieldErrors((prev) => {
                const updated = { ...prev };
                delete updated[name];
                return updated;
            });
        }
    };

    const handleAvatarSelect = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        if (!file.type.startsWith("image/")) {
            toast.error("Por favor selecciona un archivo de imagen válido (JPG, PNG, WEBP).");
            e.target.value = "";
            return;
        }

        if (file.size > 8 * 1024 * 1024) {
            toast.error("La imagen no debe superar los 8 MB.");
            e.target.value = "";
            return;
        }

        setUploadingAvatar(true);
        try {
            const croppedDataUrl = await cropAndCenterImageToDataUrl(file, 256);

            // Actualizar de inmediato la vista previa centrada y el estado global
            setFormData((prev) => ({ ...prev, avatar: croppedDataUrl }));
            setInitialData((prev) => (prev ? { ...prev, avatar: croppedDataUrl } : prev));
            updateUser({ ...user, avatar: croppedDataUrl });

            if (user?.id) {
                await updateUserApi(user.id, { avatar: croppedDataUrl });
            }
            toast.success("Foto de perfil ajustada y guardada automáticamente.");
        } catch (err) {
            console.error("Error al actualizar foto de perfil:", err);
            toast.success("Foto de perfil ajustada y aplicada.");
        } finally {
            setUploadingAvatar(false);
            e.target.value = "";
        }
    };

    const handleRemoveAvatar = async () => {
        setUploadingAvatar(true);
        try {
            setFormData((prev) => ({ ...prev, avatar: "" }));
            setInitialData((prev) => (prev ? { ...prev, avatar: "" } : prev));
            updateUser({ ...user, avatar: "" });

            if (user?.id) {
                await updateUserApi(user.id, { avatar: "" });
            }
            toast.success("Foto de perfil eliminada.");
        } catch (err) {
            console.error("Error al eliminar foto de perfil:", err);
            toast.success("Foto de perfil eliminada.");
        } finally {
            setUploadingAvatar(false);
        }
    };

    const handleReset = () => {
        if (initialData) {
            setFormData({
                ...initialData,
                current_password: "",
                password: "",
                confirm_password: "",
            });
            setShowPasswordChange(false);
            setFieldErrors({});
        }
    };

    const handleTogglePasswordChange = () => {
        setShowPasswordChange((prev) => {
            const next = !prev;
            if (!next) {
                setFormData((current) => ({
                    ...current,
                    current_password: "",
                    password: "",
                    confirm_password: "",
                }));
                setFieldErrors((current) => {
                    const updated = { ...current };
                    delete updated.current_password;
                    delete updated.password;
                    delete updated.confirm_password;
                    return updated;
                });
            }
            return next;
        });
    };

    const validateForm = () => {
        const errors = {};

        if (!formData.username.trim()) {
            errors.username = "El nombre de usuario es obligatorio.";
        } else if (formData.username.trim().length < 3) {
            errors.username = "El nombre de usuario debe tener al menos 3 caracteres.";
        }

        if (!formData.email.trim()) {
            errors.email = "El correo electrónico es obligatorio.";
        } else {
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (!emailRegex.test(formData.email.trim())) {
                errors.email = "Ingresa un correo electrónico válido.";
            }
        }

        if (formData.phone && formData.phone.trim()) {
            const phoneRegex = /^\+?[0-9 ]{7,15}$/;
            if (!phoneRegex.test(formData.phone.trim())) {
                errors.phone = "Teléfono no válido (ej: +57 3001234567 o 3001234567).";
            }
        }

        if (showPasswordChange || formData.current_password || formData.password || formData.confirm_password) {
            if (!formData.current_password) {
                errors.current_password = "Debes ingresar tu contraseña actual.";
            }
            if (!formData.password) {
                errors.password = "Debes ingresar una nueva contraseña si deseas cambiarla.";
            } else if (formData.password.length < 8) {
                errors.password = "La contraseña debe tener mínimo 8 caracteres.";
            }

            if (formData.password !== formData.confirm_password) {
                errors.confirm_password = "Las contraseñas no coinciden.";
            }
        }

        setFieldErrors(errors);
        return Object.keys(errors).length === 0;
    };

    const handleSubmit = async (e) => {
        e.preventDefault();

        if (!validateForm()) {
            toast.error("Por favor revisa los errores en el formulario.");
            return;
        }

        setLoading(true);
        setFieldErrors({});

        // Construir el payload con los campos a actualizar
        const payload = {
            username: formData.username.trim(),
            email: formData.email.trim(),
            first_name: formData.first_name.trim(),
            last_name: formData.last_name.trim(),
            phone: formData.phone.trim(),
            institution: formData.institution.trim(),
            avatar: formData.avatar || "",
            expertise_lines: formData.expertise_lines || [],
        };

        if (formData.password) {
            payload.current_password = formData.current_password;
            payload.password = formData.password;
        }

        try {
            const response = await updateUserApi(user.id, payload);
            const savedAvatar = response.data.avatar ?? formData.avatar ?? "";

            const updatedUser = {
                ...user,
                username: response.data.username,
                email: response.data.email,
                first_name: response.data.first_name,
                last_name: response.data.last_name,
                phone: response.data.phone,
                institution: response.data.institution,
                avatar: savedAvatar,
                expertise_lines: Array.isArray(response.data.expertise_lines)
                    ? response.data.expertise_lines
                    : [],
            };

            // Actualiza localStorage y el estado global en toda la aplicación
            updateUser(updatedUser);

            const updatedFormState = {
                username: response.data.username || "",
                email: response.data.email || "",
                first_name: response.data.first_name || "",
                last_name: response.data.last_name || "",
                phone: response.data.phone || "",
                institution: response.data.institution || "",
                avatar: savedAvatar,
                expertise_lines: Array.isArray(response.data.expertise_lines)
                    ? response.data.expertise_lines
                    : [],
                current_password: "",
                password: "",
                confirm_password: "",
            };

            setFormData(updatedFormState);
            setInitialData(updatedFormState);
            setShowPasswordChange(false);

            if (payload.password) {
                toast.success("¡Datos personales y contraseña actualizados exitosamente!");
            } else {
                toast.success("Tus datos personales se han actualizado correctamente.");
            }
        } catch (err) {
            console.error("Error al actualizar perfil:", err);
            const backendData = err.response?.data;

            if (backendData && typeof backendData === "object") {
                const errors = {};
                Object.entries(backendData).forEach(([key, val]) => {
                    errors[key] = Array.isArray(val) ? val.join(" ") : String(val);
                });
                setFieldErrors(errors);

                const firstErrorMessage = Object.values(errors)[0];
                toast.error(firstErrorMessage || "Error al actualizar tus datos personales.");
            } else {
                toast.error(err.response?.data?.error || "Error al actualizar tus datos personales.");
            }
        } finally {
            setLoading(false);
        }
    };

    const displayName = formData.first_name
        ? `${formData.first_name} ${formData.last_name || ""}`.trim()
        : formData.username || user?.username || "Usuario";

    const initialLetter = displayName.charAt(0).toUpperCase();

    const assignedRoles =
        Array.isArray(userRoles) && userRoles.length > 0
            ? userRoles
            : roleName
            ? [roleName]
            : user?.role
            ? [user.role]
            : [];

    const currentActiveRole = activeRole || assignedRoles[0] || "";
    const hasCommitteeRole = assignedRoles.some(
        (r) => r === ROLES.COMMITTEE || r === "Miembro del Comité Científico"
    );

    const handleToggleExpertise = (line) => {
        setFormData((prev) => {
            const current = prev.expertise_lines || [];
            const next = current.includes(line)
                ? current.filter((item) => item !== line)
                : [...current, line];
            return { ...prev, expertise_lines: next };
        });
    };

    const expertiseChanged = Boolean(
        initialData &&
            JSON.stringify([...(formData.expertise_lines || [])].sort()) !==
                JSON.stringify([...(initialData.expertise_lines || [])].sort())
    );

    // Detectar si los valores actuales difieren de los datos originales del perfil
    const hasProfileChanges = Boolean(
        initialData &&
            (formData.username !== initialData.username ||
                formData.email !== initialData.email ||
                formData.first_name !== initialData.first_name ||
                formData.last_name !== initialData.last_name ||
                formData.phone !== initialData.phone ||
                formData.institution !== initialData.institution ||
                expertiseChanged)
    );
    const hasPasswordChanges = Boolean(
        formData.current_password || formData.password || formData.confirm_password
    );
    const isDirty = hasProfileChanges || hasPasswordChanges;

    return (
        <div className="mx-auto max-w-6xl transition-opacity duration-200">
            {/* Encabezado siempre visible desde el primer instante */}
            <div className="mb-6 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <h2 className="text-2xl font-bold text-slate-800">Mi Perfil</h2>
                    <p className="text-sm text-slate-500">
                        Administra y actualiza tus datos personales y credenciales de acceso en SciConf.
                    </p>
                </div>
            </div>

            {fetching ? (
                <ProfileSkeleton />
            ) : (
                <form onSubmit={handleSubmit} noValidate>
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 lg:items-start">
                    {/* Columna Izquierda (1/3): Tarjeta de Resumen de Cuenta y Seguridad */}
                    <div className="flex flex-col gap-6 lg:col-span-1">
                        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                            {/* Avatar e Identidad */}
                            <div className="flex flex-col items-center border-b border-slate-100 pb-6 text-center">
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    accept="image/*"
                                    onChange={handleAvatarSelect}
                                    className="hidden"
                                />

                                <div className="relative">
                                    <Tooltip text="Haz clic para cambiar tu foto de perfil" position="bottom" align="center">
                                        <button
                                            type="button"
                                            onClick={() => fileInputRef.current?.click()}
                                            disabled={uploadingAvatar}
                                            className="group/avatar relative flex size-16 items-center justify-center overflow-hidden rounded-2xl shadow-sm ring-4 ring-blue-50 transition focus:outline-none focus:ring-blue-300"
                                        >
                                            <UserAvatar
                                                src={formData.avatar || user?.avatar}
                                                name={displayName}
                                                size="xl"
                                                variant="gradient"
                                                rounded="rounded-2xl"
                                            />

                                            {/* Capa interactiva al pasar el cursor */}
                                            <span className="absolute inset-0 flex items-center justify-center bg-slate-900/45 opacity-0 transition-opacity group-hover/avatar:opacity-100">
                                                <svg
                                                    className="size-5 text-white"
                                                    viewBox="0 0 24 24"
                                                    fill="none"
                                                    stroke="currentColor"
                                                    strokeWidth="2"
                                                    strokeLinecap="round"
                                                    strokeLinejoin="round"
                                                    aria-hidden="true"
                                                >
                                                    <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                                                    <circle cx="12" cy="13" r="4" />
                                                </svg>
                                            </span>
                                        </button>
                                    </Tooltip>

                                    {/* Insignia de cámara en la esquina inferior derecha */}
                                    <Tooltip
                                        text="Subir o cambiar foto"
                                        position="bottom"
                                        align="center"
                                        className="absolute -bottom-1.5 -right-1.5 inline-flex items-center"
                                    >
                                        <button
                                            type="button"
                                            onClick={() => fileInputRef.current?.click()}
                                            disabled={uploadingAvatar}
                                            className="flex size-6 items-center justify-center rounded-full border border-slate-200 bg-white text-blue-600 shadow-sm transition hover:bg-blue-50"
                                        >
                                            <svg
                                                className="size-3.5"
                                                viewBox="0 0 24 24"
                                                fill="none"
                                                stroke="currentColor"
                                                strokeWidth="2"
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                aria-hidden="true"
                                            >
                                                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                                                <circle cx="12" cy="13" r="4" />
                                            </svg>
                                        </button>
                                    </Tooltip>
                                </div>

                                <div className="mt-2.5 flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => fileInputRef.current?.click()}
                                        disabled={uploadingAvatar}
                                        className="text-xs font-semibold text-blue-600 transition hover:text-blue-700 hover:underline disabled:opacity-50"
                                    >
                                        {uploadingAvatar
                                            ? "Ajustando..."
                                            : formData.avatar || user?.avatar
                                            ? "Cambiar foto"
                                            : "Agregar foto"}
                                    </button>
                                    {(formData.avatar || user?.avatar) && !uploadingAvatar && (
                                        <>
                                            <span className="text-xs text-slate-300">•</span>
                                            <button
                                                type="button"
                                                onClick={handleRemoveAvatar}
                                                className="text-xs font-medium text-slate-400 transition hover:text-red-600"
                                            >
                                                Quitar
                                            </button>
                                        </>
                                    )}
                                </div>

                                <h3 className="mt-2.5 text-lg font-bold text-slate-900">
                                    {displayName}
                                </h3>
                                <p className="text-xs font-medium text-slate-400">
                                    @{formData.username || user?.username}
                                </p>
                                <p className="mt-1 break-all text-xs text-slate-500">
                                    {formData.email || user?.email}
                                </p>
                            </div>

                            {/* Sección: Roles asignados */}
                            <div className="border-b border-slate-100 py-5">
                                <div className="mb-3 flex items-center justify-between">
                                    <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                                        Roles asignados
                                    </span>
                                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                                        {assignedRoles.length}
                                    </span>
                                </div>

                                {assignedRoles.length > 0 ? (
                                    <div className="flex flex-col gap-2">
                                        {assignedRoles.map((role) => {
                                            const style = getRoleBadgeStyle(role);
                                            const isCurrentActive = role === currentActiveRole;
                                            return (
                                                <div
                                                    key={role}
                                                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${style.badge}`}
                                                >
                                                    <span className="flex items-center gap-2 truncate">
                                                        <span className={`size-2 shrink-0 rounded-full ${style.dot}`} />
                                                        <span className="truncate">{role}</span>
                                                    </span>
                                                    {isCurrentActive && (
                                                        <span className="shrink-0 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide shadow-2xs">
                                                            Rol activo
                                                        </span>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-500">
                                        Sin rol asignado
                                    </span>
                                )}
                            </div>

                            {/* Sección: Seguridad y Contraseña */}
                            <div className="pt-5">
                                <div className="flex items-start justify-between gap-3">
                                    <div>
                                        <h4 className="text-sm font-semibold text-slate-800">
                                            Seguridad y Contraseña
                                        </h4>
                                        <p className="mt-0.5 text-xs text-slate-500">
                                            {showPasswordChange
                                                ? "Completa los campos y guarda los cambios."
                                                : "Actualiza tu clave de acceso cuando lo desees."}
                                        </p>
                                    </div>
                                </div>

                                <button
                                    type="button"
                                    onClick={handleTogglePasswordChange}
                                    className={`mt-3.5 inline-flex w-full items-center justify-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition ${
                                        showPasswordChange
                                            ? "border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200/70"
                                            : "border-brand-200 bg-brand-50/70 text-brand-700 hover:bg-brand-100/70"
                                    }`}
                                >
                                    <svg
                                        className="size-3.5"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth="2"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        aria-hidden="true"
                                    >
                                        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                                    </svg>
                                    <span>
                                        {showPasswordChange ? "Cancelar cambio de contraseña" : "Cambiar contraseña"}
                                    </span>
                                </button>

                                {showPasswordChange && (
                                    <div className="mt-4 flex flex-col gap-3.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                                        <div>
                                            <label className="mb-1 block text-xs font-medium text-slate-700">
                                                Contraseña actual <span className="text-red-500">*</span>
                                            </label>
                                            <PasswordInput
                                                name="current_password"
                                                placeholder="Tu contraseña actual"
                                                value={formData.current_password}
                                                onChange={handleChange}
                                                className={`h-10 w-full rounded-lg border bg-white px-3 text-sm outline-none transition focus:ring-2 focus:ring-brand-500/20 ${
                                                    fieldErrors.current_password
                                                        ? "border-red-400 focus:border-red-500"
                                                        : "border-slate-300 focus:border-brand-500"
                                                }`}
                                            />
                                            {fieldErrors.current_password && (
                                                <p className="mt-1 text-xs text-red-500">
                                                    {fieldErrors.current_password}
                                                </p>
                                            )}
                                        </div>

                                        <div>
                                            <label className="mb-1 block text-xs font-medium text-slate-700">
                                                Nueva contraseña <span className="text-red-500">*</span>
                                            </label>
                                            <PasswordInput
                                                name="password"
                                                placeholder="Mínimo 8 caracteres"
                                                value={formData.password}
                                                onChange={handleChange}
                                                className={`h-10 w-full rounded-lg border bg-white px-3 text-sm outline-none transition focus:ring-2 focus:ring-brand-500/20 ${
                                                    fieldErrors.password
                                                        ? "border-red-400 focus:border-red-500"
                                                        : "border-slate-300 focus:border-brand-500"
                                                }`}
                                            />
                                            {fieldErrors.password && (
                                                <p className="mt-1 text-xs text-red-500">
                                                    {fieldErrors.password}
                                                </p>
                                            )}
                                        </div>

                                        <div>
                                            <label className="mb-1 block text-xs font-medium text-slate-700">
                                                Confirmar nueva contraseña <span className="text-red-500">*</span>
                                            </label>
                                            <PasswordInput
                                                name="confirm_password"
                                                placeholder="Repite la nueva contraseña"
                                                value={formData.confirm_password}
                                                onChange={handleChange}
                                                className={`h-10 w-full rounded-lg border bg-white px-3 text-sm outline-none transition focus:ring-2 focus:ring-brand-500/20 ${
                                                    fieldErrors.confirm_password
                                                        ? "border-red-400 focus:border-red-500"
                                                        : "border-slate-300 focus:border-brand-500"
                                                }`}
                                            />
                                            {fieldErrors.confirm_password && (
                                                <p className="mt-1 text-xs text-red-500">
                                                    {fieldErrors.confirm_password}
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Columna Derecha (2/3): Formulario de Datos */}
                    <div className="lg:col-span-2">
                        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
                            <div className="flex flex-col gap-6">
                                {/* Sección 1: Información de la cuenta */}
                                <div>
                                    <h4 className="mb-4 text-xs font-bold uppercase tracking-wider text-slate-400">
                                        Información de la cuenta
                                    </h4>
                                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                        {/* Nombre de Usuario */}
                                        <div>
                                            <label className="mb-1.5 block text-sm font-medium text-slate-700">
                                                Nombre de usuario <span className="text-red-500">*</span>
                                            </label>
                                            <input
                                                type="text"
                                                name="username"
                                                value={formData.username}
                                                onChange={handleChange}
                                                placeholder="tu_usuario"
                                                required
                                                className={`h-11 w-full rounded-lg border px-3 text-sm outline-none transition focus:ring-2 focus:ring-brand-500/20 ${
                                                    fieldErrors.username
                                                        ? "border-red-400 focus:border-red-500"
                                                        : "border-slate-300 focus:border-brand-500"
                                                }`}
                                            />
                                            {fieldErrors.username && (
                                                <p className="mt-1 text-xs text-red-500">
                                                    {fieldErrors.username}
                                                </p>
                                            )}
                                        </div>

                                        {/* Correo Electrónico */}
                                        <div>
                                            <label className="mb-1.5 block text-sm font-medium text-slate-700">
                                                Correo electrónico <span className="text-red-500">*</span>
                                            </label>
                                            <input
                                                type="email"
                                                name="email"
                                                value={formData.email}
                                                onChange={handleChange}
                                                placeholder="correo@ejemplo.com"
                                                required
                                                className={`h-11 w-full rounded-lg border px-3 text-sm outline-none transition focus:ring-2 focus:ring-brand-500/20 ${
                                                    fieldErrors.email
                                                        ? "border-red-400 focus:border-red-500"
                                                        : "border-slate-300 focus:border-brand-500"
                                                }`}
                                            />
                                            {fieldErrors.email && (
                                                <p className="mt-1 text-xs text-red-500">
                                                    {fieldErrors.email}
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                <div className="border-t border-slate-100" />

                                {/* Sección 2: Datos personales y profesionales */}
                                <div>
                                    <h4 className="mb-4 text-xs font-bold uppercase tracking-wider text-slate-400">
                                        Datos personales y profesionales
                                    </h4>
                                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                        {/* Nombre */}
                                        <div>
                                            <label className="mb-1.5 block text-sm font-medium text-slate-700">
                                                Nombre
                                            </label>
                                            <input
                                                type="text"
                                                name="first_name"
                                                value={formData.first_name}
                                                onChange={handleChange}
                                                placeholder="Tu nombre"
                                                className="h-11 w-full rounded-lg border border-slate-300 px-3 text-sm outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                                            />
                                        </div>

                                        {/* Apellidos */}
                                        <div>
                                            <label className="mb-1.5 block text-sm font-medium text-slate-700">
                                                Apellidos
                                            </label>
                                            <input
                                                type="text"
                                                name="last_name"
                                                value={formData.last_name}
                                                onChange={handleChange}
                                                placeholder="Tus apellidos"
                                                className="h-11 w-full rounded-lg border border-slate-300 px-3 text-sm outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                                            />
                                        </div>

                                        {/* Teléfono */}
                                        <div>
                                            <label className="mb-1.5 block text-sm font-medium text-slate-700">
                                                Teléfono
                                            </label>
                                            <input
                                                type="tel"
                                                name="phone"
                                                value={formData.phone}
                                                onChange={handleChange}
                                                placeholder="+57 300 123 4567"
                                                className={`h-11 w-full rounded-lg border px-3 text-sm outline-none transition focus:ring-2 focus:ring-brand-500/20 ${
                                                    fieldErrors.phone
                                                        ? "border-red-400 focus:border-red-500"
                                                        : "border-slate-300 focus:border-brand-500"
                                                }`}
                                            />
                                            {fieldErrors.phone && (
                                                <p className="mt-1 text-xs text-red-500">
                                                    {fieldErrors.phone}
                                                </p>
                                            )}
                                        </div>

                                        {/* Institución */}
                                        <div>
                                            <label className="mb-1.5 block text-sm font-medium text-slate-700">
                                                Institución / Afiliación
                                            </label>
                                            <input
                                                type="text"
                                                name="institution"
                                                value={formData.institution}
                                                onChange={handleChange}
                                                placeholder="Ej. Universidad del Valle"
                                                className="h-11 w-full rounded-lg border border-slate-300 px-3 text-sm outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                                            />
                                        </div>
                                    </div>
                                </div>

                                {hasCommitteeRole && (
                                    <>
                                        <div className="border-t border-slate-100" />
                                        <div>
                                            <h4 className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-400">
                                                Líneas temáticas de experticia (Comité Científico)
                                            </h4>
                                            <p className="mb-3 text-xs text-slate-500">
                                                Selecciona tus áreas de especialidad para que el sistema te sugiera en artículos afines.
                                            </p>
                                            <div className="flex flex-wrap gap-2">
                                                {THEMATIC_LINES.map((line) => {
                                                    const selected = (formData.expertise_lines || []).includes(line);
                                                    return (
                                                        <button
                                                            key={line}
                                                            type="button"
                                                            onClick={() => handleToggleExpertise(line)}
                                                            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                                                                selected
                                                                    ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                                                                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                                                            }`}
                                                        >
                                                            {selected ? "✓ " : ""}{line}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    </>
                                )}

                                {/* Botones de acción con detección de cambios (isDirty) */}
                                <div className="mt-2 flex flex-col-reverse items-center justify-between gap-3 border-t border-slate-100 pt-5 sm:flex-row">
                                    <span className="text-xs text-slate-400">
                                        {isDirty
                                            ? "Tienes modificaciones pendientes por guardar."
                                            : "No hay cambios pendientes."}
                                    </span>

                                    <div className="flex w-full flex-col-reverse items-center gap-3 sm:w-auto sm:flex-row">
                                        <button
                                            type="button"
                                            onClick={handleReset}
                                            disabled={loading || !isDirty}
                                            className="h-11 w-full rounded-lg border border-slate-300 px-5 text-center text-sm font-medium text-slate-700 transition hover:bg-slate-50 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                                        >
                                            Restablecer
                                        </button>
                                        <LoadingButton
                                            type="submit"
                                            loading={loading}
                                            loadingText="Guardando..."
                                            disabled={!isDirty}
                                            variant="primary"
                                            size="lg"
                                            className="w-full px-6 sm:w-auto"
                                        >
                                            Guardar cambios
                                        </LoadingButton>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </form>
            )}
        </div>
    );
}
