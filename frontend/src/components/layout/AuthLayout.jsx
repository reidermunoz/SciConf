import SciConfBrand from "./SciConfBrand";

const FEATURES = [
    {
        title: "Postulación y control de versiones",
        description: "Envío de propuestas en PDF, gestión de coautores y seguimiento de versiones corregidas y finales.",
        icon: (
            <svg className="size-5 text-blue-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="16" y1="13" x2="8" y2="13" />
                <line x1="16" y1="17" x2="8" y2="17" />
            </svg>
        ),
    },
    {
        title: "Evaluación por comité científico",
        description: "Revisión por pares con rúbrica estandarizada, asignación por afinidad temática y emisión de avales.",
        icon: (
            <svg className="size-5 text-blue-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 11l3 3L22 4" />
                <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
            </svg>
        ),
    },
    {
        title: "Programación oficial de ponencias",
        description: "Organización de sesiones, validación de cesión de copyright y agenda académica del evento.",
        icon: (
            <svg className="size-5 text-blue-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                <line x1="16" y1="2" x2="16" y2="6" />
                <line x1="8" y1="2" x2="8" y2="6" />
                <line x1="3" y1="10" x2="21" y2="10" />
            </svg>
        ),
    },
];

export default function AuthLayout({ children, maxWidth = "max-w-md" }) {
    return (
        <div className="min-h-screen bg-[#f8fafc] lg:grid lg:grid-cols-12">
            {/* Columna Izquierda: Panel de Marca (~45% en desktop, compacto en móvil) */}
            <aside className="relative overflow-hidden bg-gradient-to-br from-[#0f172a] via-[#172554] to-[#1e3a8a] px-6 py-8 text-white sm:px-10 lg:col-span-5 lg:flex lg:min-h-screen lg:flex-col lg:justify-between lg:px-12 lg:py-12">
                {/* Patrón SVG geométrico de nodos científicos de baja opacidad */}
                <svg
                    className="pointer-events-none absolute inset-0 h-full w-full opacity-15"
                    xmlns="http://www.w3.org/2000/svg"
                    aria-hidden="true"
                >
                    <defs>
                        <pattern id="sciconf-nodes" width="56" height="56" patternUnits="userSpaceOnUse">
                            <circle cx="8" cy="8" r="1.5" fill="#93c5fd" />
                            <circle cx="48" cy="28" r="1.2" fill="#60a5fa" />
                            <circle cx="24" cy="48" r="1.5" fill="#93c5fd" />
                            <path d="M8 8 L48 28 L24 48 Z" fill="none" stroke="#60a5fa" strokeWidth="0.6" strokeOpacity="0.45" />
                        </pattern>
                    </defs>
                    <rect width="100%" height="100%" fill="url(#sciconf-nodes)" />
                </svg>

                {/* Halo decorativo sutil */}
                <div className="pointer-events-none absolute -top-24 -left-24 size-72 rounded-full bg-blue-500/20 blur-3xl" />
                <div className="pointer-events-none absolute -bottom-24 -right-24 size-80 rounded-full bg-indigo-500/20 blur-3xl" />

                {/* Contenido superior: Logo y subtítulo */}
                <div className="relative z-10">
                    <div className="inline-flex items-center justify-center gap-1 rounded-xl border border-white/10 bg-slate-900/60 px-4 py-2.5 backdrop-blur-sm">
                        <SciConfBrand iconSize="h-11 w-11" textSize="text-2xl" />
                    </div>

                    <h1 className="mt-6 text-2xl font-bold leading-snug tracking-tight text-white sm:text-3xl lg:mt-10">
                        Plataforma de Gestión de Conferencias Científicas
                    </h1>
                    <p className="mt-2.5 max-w-md text-sm leading-relaxed text-blue-100/80">
                        Un entorno unificado para autores, miembros del comité científico y organizadores académicos.
                    </p>
                </div>

                {/* Puntos clave del sistema (ocultos en pantallas muy pequeñas para priorizar el formulario) */}
                <div className="relative z-10 mt-8 hidden space-y-5 sm:block lg:mt-10">
                    {FEATURES.map((item) => (
                        <div key={item.title} className="flex items-start gap-3.5">
                            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/10 backdrop-blur-xs">
                                {item.icon}
                            </div>
                            <div>
                                <h3 className="text-sm font-semibold text-white">{item.title}</h3>
                                <p className="mt-0.5 text-xs leading-relaxed text-blue-100/75">
                                    {item.description}
                                </p>
                            </div>
                        </div>
                    ))}
                </div>

                {/* Pie discreto del panel de marca */}
                <div className="relative z-10 mt-8 hidden border-t border-white/10 pt-4 text-xs text-blue-200/60 lg:block">
                    © {new Date().getFullYear()} SciConf · Gestión Editorial y Científica
                </div>
            </aside>

            {/* Columna Derecha: Panel de Formulario (~55% en desktop) */}
            <main className="flex items-center justify-center px-4 py-10 sm:px-6 lg:col-span-7 lg:px-12 lg:py-12">
                <div className={`w-full ${maxWidth}`}>
                    {children}
                </div>
            </main>
        </div>
    );
}
