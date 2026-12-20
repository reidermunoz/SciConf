import { useState, useEffect, useCallback, useRef } from 'react';
import toast from 'react-hot-toast';
import { Eye, Users, Pencil, Ban, Upload, FilePenLine, RefreshCw, FilePlus2 } from 'lucide-react';
import { getArticles, getDeadlines, THEMATIC_LINES } from '../../api/articleApi';
import useAuth from '../../hooks/useAuth';
import ArticleModal from '../../components/articles/ArticleModal';
import ArticleDetailModal from '../../components/articles/ArticleDetailModal';
import DisableArticleModal from '../../components/articles/DisableArticleModal';
import AssignEvaluatorsModal from '../../components/articles/AssignEvaluatorsModal';
import ReviewModal from '../../components/articles/ReviewModal';
import UploadVersionModal from '../../components/articles/UploadVersionModal';
import Tooltip from '../../components/ui/Tooltip';
import { TableSkeleton } from '../../components/ui/Skeletons';
import UserAvatar from '../../components/ui/UserAvatar';
import Pagination from '../../components/ui/Pagination';

const ARTICLES_PAGE_SIZE = 10;

const ARTICLE_STATUS_OPTIONS = [
    { value: 'POSTULADO', label: 'POSTULADO', cls: 'bg-gray-100 text-gray-700 border-gray-200' },
    { value: 'EN_REVISION', label: 'EN REVISIÓN', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
    { value: 'ACEPTADO', label: 'ACEPTADO', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    { value: 'RECHAZADO', label: 'RECHAZADO', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
    { value: 'CORRECCION_ENTREGADA', label: 'CORRECCIÓN ENTREGADA', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
    { value: 'CON_AVAL_PRESENTACION', label: 'CON AVAL PARA PRESENTACIÓN', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
    { value: 'FINAL_ENTREGADO', label: 'VERSIÓN FINAL ENTREGADA', cls: 'bg-purple-50 text-purple-700 border-purple-200' },
    { value: 'CON_AVAL_PUBLICACION', label: 'CON AVAL PARA PUBLICACIÓN', cls: 'bg-teal-50 text-teal-700 border-teal-200' },
];

const getStatusBadge = (status) => {
    const found = ARTICLE_STATUS_OPTIONS.find((opt) => opt.value === status);
    return found || { label: status || 'POSTULADO', cls: 'bg-gray-100 text-gray-700 border-gray-200' };
};

export default function Articles() {

    const { user: currentUser, activeRole, isAdmin, isCommittee, isAuthor, canCreateArticle } = useAuth();

    // Estados de datos
    const [articles, setArticles] = useState([]);
    const [deadlines, setDeadlines] = useState(null);
    const [loading, setLoading] = useState(true);
    const [loadedRole, setLoadedRole] = useState(null);
    const requestIdRef = useRef(0);

    // Estados de filtros (al menos 2 filtros: línea temática y estado de habilitación + búsqueda)
    const [search, setSearch] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const [thematicFilter, setThematicFilter] = useState('');
    const [statusFilter, setStatusFilter] = useState('');
    const [currentPage, setCurrentPage] = useState(1);

    // Estados para controlar los modales
    const [isCreateOrEditOpen, setIsCreateOrEditOpen] = useState(false);
    const [selectedArticleToEdit, setSelectedArticleToEdit] = useState(null);
    const [isDetailOpen, setIsDetailOpen] = useState(false);
    const [selectedArticleDetail, setSelectedArticleDetail] = useState(null);
    const [isDisableOpen, setIsDisableOpen] = useState(false);
    const [selectedArticleToDisable, setSelectedArticleToDisable] = useState(null);
    const [isAssignOpen, setIsAssignOpen] = useState(false);
    const [selectedArticleToAssign, setSelectedArticleToAssign] = useState(null);
    const [isReviewOpen, setIsReviewOpen] = useState(false);
    const [selectedReview, setSelectedReview] = useState(null);
    const [isUploadOpen, setIsUploadOpen] = useState(false);
    const [selectedArticleForUpload, setSelectedArticleForUpload] = useState(null);
    const [uploadFixedType, setUploadFixedType] = useState('CORREGIDA');
    
    // Debounce solo al escribir en búsqueda; la carga inicial y los selectores son inmediatos
    useEffect(() => {
        if (!search) {
            setDebouncedSearch('');
            return;
        }
        const timer = setTimeout(() => {
            setDebouncedSearch(search);
        }, 250);
        return () => clearTimeout(timer);
    }, [search]);

    // Cargar artículos aplicando filtros en backend según el rol activo
    const fetchArticles = useCallback(async (isManual = false) => {
        const requestId = ++requestIdRef.current;
        setLoading(true);
        setArticles([]);
        try {
            const params = { active_role: activeRole };
            if (thematicFilter) params.thematic_line = thematicFilter;
            if (statusFilter !== '') params.status = statusFilter;
            if (debouncedSearch.trim()) params.search = debouncedSearch.trim();
            const res = await getArticles(params);
            if (requestIdRef.current !== requestId) return;
            const activeArticles = res.data.filter((a) => a.is_active !== false);
            setArticles(activeArticles);
            setLoadedRole(activeRole);
            if (isManual) {
                toast.success('Lista de artículos actualizada');
            }
        } catch {
            if (requestIdRef.current === requestId) {
                setLoadedRole(activeRole);
                toast.error('Error al cargar la lista de artículos.');
            }
        } finally {
            if (requestIdRef.current === requestId) {
                setLoading(false);
            }
        }
    }, [thematicFilter, statusFilter, debouncedSearch, activeRole]);

    useEffect(() => {
        setLoading(true);
        setArticles([]);
        fetchArticles();
        getDeadlines()
            .then((res) => setDeadlines(res.data))
            .catch(() => {});
    }, [activeRole, fetchArticles]);

    // Limpiar todos los filtros
    const handleResetFilters = () => {
        setSearch('');
        setThematicFilter('');
        setStatusFilter('');
    };

    // Abre el modal para crear nuevo
    const handleOpenCreate = () => {
        setSelectedArticleToEdit(null);
        setIsCreateOrEditOpen(true);
    };

    // Abre el modal para editar (solo propietario o admin)
    const handleOpenEdit = (article) => {
        setSelectedArticleToEdit(article);
        setIsCreateOrEditOpen(true);
    };

    // Abre el modal de detalle
    const handleOpenDetail = (article) => {
        setSelectedArticleDetail(article);
        setIsDetailOpen(true);
    };

    // Abre el modal de deshabilitar (solo comité o admin)
    const handleOpenDisable = (article) => {
        setSelectedArticleToDisable(article);
        setIsDisableOpen(true);
    };

    // Abre el modal de asignación manual/asistida de jurados (solo comité o admin)
    const handleOpenAssign = (article) => {
        setSelectedArticleToAssign(article);
        setIsAssignOpen(true);
    };

    const isSubmissionOpen =
        !deadlines?.submissions_deadline ||
        new Date() <= new Date(deadlines.submissions_deadline);
    const isCorrectionOpen =
        !deadlines?.corrections_deadline ||
        new Date() <= new Date(deadlines.corrections_deadline);
    const isFinalOpen =
        !deadlines?.final_deadline ||
        new Date() <= new Date(deadlines.final_deadline);

    // Determina si el usuario logueado puede editar este artículo en específico (solo su propio autor antes del plazo)
    const canUserEdit = (article) => {
        return isAuthor && article.author === currentUser?.id && isSubmissionOpen;
    };

    const handleOpenReview = (review) => {
        setSelectedReview(review);
        setIsReviewOpen(true);
    };

    const handleOpenUpload = (article, fixedType = 'CORREGIDA') => {
        setSelectedArticleForUpload(article);
        setUploadFixedType(fixedType);
        setIsUploadOpen(true);
    };
    const showLoading = loading || loadedRole !== activeRole;
    const totalPages = Math.max(1, Math.ceil(articles.length / ARTICLES_PAGE_SIZE));
    const safePage = Math.min(currentPage, totalPages);
    const paginatedArticles = articles.slice(
        (safePage - 1) * ARTICLES_PAGE_SIZE,
        safePage * ARTICLES_PAGE_SIZE
    );

    useEffect(() => {
        setCurrentPage(1);
    }, [debouncedSearch, thematicFilter, statusFilter, activeRole]);

    useEffect(() => {
        if (currentPage > totalPages) {
            setCurrentPage(totalPages);
        }
    }, [currentPage, totalPages]);

    const hasFilters = Boolean(search || thematicFilter || statusFilter !== '');
    const emptyArticlesMessage =
        isCommittee || isAdmin
            ? 'No se encontraron artículos.'
            : hasFilters
            ? 'No se encontraron artículos con los criterios seleccionados.'
            : 'No tienes artículos postulados ni como coautor.';

    return (
        <div className="flex flex-col gap-6">

            {/* Cabecera */}
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <h2 className="text-2xl font-bold text-gray-800">Gestión de Artículos</h2>
                    <p className="text-sm text-gray-500">
                        Consulta, propuesta y evaluación de ponencias científicas postuladas para la conferencia.
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    {canCreateArticle && (
                        <Tooltip
                            text={!isSubmissionOpen ? 'El plazo de postulaciones ha finalizado' : 'Proponer nuevo artículo'}
                            position="bottom"
                            align="center"
                        >
                            <button
                                type="button"
                                onClick={handleOpenCreate}
                                disabled={!isSubmissionOpen}
                                className="h-9 px-3.5 inline-flex items-center justify-center gap-2 rounded-xl border border-blue-600 bg-blue-600 text-xs font-medium leading-none whitespace-nowrap text-white shadow-xs transition-all duration-150 cursor-pointer hover:bg-blue-700 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-blue-600 disabled:active:scale-100"
                            >
                                <FilePlus2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                                <span>Proponer artículo</span>
                            </button>
                        </Tooltip>
                    )}
                    <Tooltip
                        text="Actualizar artículos desde la base de datos"
                        position="bottom"
                        align="right"
                    >
                        <button
                            type="button"
                            onClick={() => fetchArticles(true)}
                            disabled={showLoading}
                            className="h-9 px-3.5 inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-xs font-medium leading-none whitespace-nowrap text-slate-700 shadow-xs transition-all duration-150 cursor-pointer hover:bg-slate-50 hover:text-brand-600 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            <RefreshCw
                                className={`w-4 h-4 shrink-0 ${showLoading ? 'animate-spin text-brand-600' : ''}`}
                                aria-hidden="true"
                            />
                            <span>Actualizar</span>
                        </button>
                    </Tooltip>
                </div>
            </div>

            {/* Barra de Filtros */}
            <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    
                    {/* Búsqueda por texto */}
                    <div>
                        <label className="mb-1 block text-xs font-semibold text-gray-600">Buscar por título</label>
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Buscar título..."
                            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                        />
                    </div>
                    
                    {/* Filtro 1: Línea Temática */}
                    <div>
                        <label className="mb-1 block text-xs font-semibold text-gray-600">Línea temática</label>
                        <select
                            value={thematicFilter}
                            onChange={(e) => setThematicFilter(e.target.value)}
                            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                        >
                            <option value="">Todas las líneas</option>
                            {THEMATIC_LINES.map((line) => (
                                <option key={line} value={line}>
                                    {line}
                                </option>
                            ))}
                        </select>
                    </div>

                    {/* Filtro 2: Estado real del artículo */}
                    <div>
                        <label className="mb-1 block text-xs font-semibold text-gray-600">Estado en conferencia</label>
                        <select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                        >
                            <option value="">Todos los estados</option>
                            {ARTICLE_STATUS_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                </option>
                            ))}
                        </select>
                    </div>

                    {/* Botón de limpiar filtros */}
                    <div className="flex items-end">
                        {(search || thematicFilter || statusFilter !== '') && (
                            <button
                                onClick={handleResetFilters}
                                className="w-full rounded-lg border border-gray-300 bg-gray-50 px-3 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 transition"
                            >
                                Limpiar filtros
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {/* Tabla de Artículos */}
            <div className="rounded-2xl border border-slate-200/90 bg-white shadow-sm">
                <div className="overflow-x-auto overflow-y-visible rounded-2xl">
                    <table className="w-full text-left text-sm text-slate-600">
                        <thead className="border-b border-slate-200 bg-slate-50/90 text-xs font-semibold uppercase tracking-wider text-slate-600">
                            <tr>
                                <th className="px-6 py-3.5">Título</th>
                                <th className="px-6 py-3.5">Línea Temática</th>
                                <th className="px-6 py-3.5">Autor</th>
                                <th className="px-6 py-3.5">Estado</th>
                                <th className="px-6 py-3.5 text-right">Acciones</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/80 transition-opacity duration-200">
                            {showLoading ? (
                                <TableSkeleton rows={5} variant="articles" />
                            ) : articles.length === 0 ? (
                                <tr>
                                    <td colSpan="5" className="py-10 text-center text-slate-500">
                                        {emptyArticlesMessage}
                                    </td>
                                </tr>
                            ) : (
                                paginatedArticles.map((article) => (
                                    <tr key={article.id} className="hover:bg-slate-50/80 transition">
                                        
                                        {/* Título */}
                                        <td className="px-6 py-4">
                                            <Tooltip
                                                text={article.title}
                                                align="left"
                                                position="bottom"
                                                className="relative block w-fit max-w-full"
                                                tooltipClassName="w-max max-w-sm whitespace-normal break-words leading-snug"
                                            >
                                                <p
                                                    onClick={() => handleOpenDetail(article)}
                                                    className="font-semibold text-gray-900 line-clamp-1 cursor-pointer"
                                                >
                                                    {article.title}
                                                </p>
                                            </Tooltip>
                                            <p className="text-xs text-gray-500 line-clamp-1 mt-0.5">
                                                {article.abstract}
                                            </p>
                                        </td>
                                        
                                        {/* Línea Temática */}
                                        <td className="px-6 py-4 whitespace-nowrap">
                                            <span className="inline-block rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 border border-blue-200">
                                                {article.thematic_line}
                                            </span>
                                        </td>
                                        
                                        {/* Autor */}
                                        <td className="px-6 py-4 whitespace-nowrap">
                                            <div className="flex items-center gap-2.5">
                                                <UserAvatar
                                                    src={
                                                        article.author === currentUser?.id
                                                            ? currentUser?.avatar || article.author_avatar
                                                            : article.author_avatar
                                                    }
                                                    name={article.author_name}
                                                    size="sm"
                                                    variant="brand"
                                                />
                                                <div>
                                                    <p className="font-medium text-gray-800">{article.author_name}</p>
                                                    <p className="text-xs text-gray-400">{article.author_email}</p>
                                                </div>
                                            </div>
                                        </td>
                                        
                                        {/* Estado real del ciclo de revisión */}
                                        <td className="px-6 py-4 whitespace-nowrap">
                                            {(() => {
                                                const badge = getStatusBadge(article.status);
                                                return (
                                                    <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${badge.cls}`}>
                                                        {badge.label}
                                                    </span>
                                                );
                                            })()}
                                        </td>
                                        
                                        {/* Acciones */}
                                        <td className="px-6 py-4 text-right whitespace-nowrap">
                                            {(() => {
                                                const assignedReview = article.reviews?.find((r) => r.evaluator === currentUser?.id);
                                                const reviewersCount = article.reviews?.length || 0;
                                                const canUploadCorrection =
                                                    isAuthor &&
                                                    article.author === currentUser?.id &&
                                                    article.status === 'ACEPTADO' &&
                                                    isCorrectionOpen;
                                                const canUploadFinal =
                                                    isAuthor &&
                                                    article.author === currentUser?.id &&
                                                    article.status === 'CON_AVAL_PRESENTACION' &&
                                                    isFinalOpen;
                                                return (
                                                    <div className="inline-flex items-center justify-end gap-2">
                                                        {/* Ver Detalle (todos los roles) */}
                                                        <Tooltip text="Ver información detallada" position="top" align="right">
                                                            <button
                                                                onClick={() => handleOpenDetail(article)}
                                                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100/80 text-slate-700 border border-slate-200/80 hover:bg-slate-200/70 hover:text-slate-900 transition-colors cursor-pointer"
                                                            >
                                                                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                                                <span>Ver</span>
                                                            </button>
                                                        </Tooltip>

                                                        {/* Autor: Editar (oculto cuando vence la fecha límite de postulaciones) */}
                                                        {canUserEdit(article) && (
                                                            <Tooltip text="Modificar artículo" position="top" align="right">
                                                                <button
                                                                    onClick={() => handleOpenEdit(article)}
                                                                    aria-label="Modificar artículo"
                                                                    className="w-8 h-8 inline-flex items-center justify-center rounded-lg border transition-colors bg-blue-50/80 text-blue-600 border-blue-200/70 hover:bg-blue-100 hover:border-blue-300 cursor-pointer"
                                                                >
                                                                    <Pencil className="w-4 h-4" aria-hidden="true" />
                                                                </button>
                                                            </Tooltip>
                                                        )}

                                                        {/* Autor: Subir versión (ACEPTADO -> Corregida, CON_AVAL_PRESENTACION -> Final + Copyright) */}
                                                        {isAuthor && article.author === currentUser?.id && (
                                                            article.status === 'CON_AVAL_PRESENTACION' ? (
                                                                <Tooltip
                                                                    text={
                                                                        !isFinalOpen
                                                                            ? 'El plazo de entrega final ha finalizado'
                                                                            : 'Subir versión final y copyright (PDF)'
                                                                    }
                                                                    position="top"
                                                                    align="right"
                                                                >
                                                                    <button
                                                                        onClick={() => handleOpenUpload(article, 'FINAL')}
                                                                        disabled={!canUploadFinal}
                                                                        className="inline-flex items-center gap-1.5 rounded-lg p-1.5 text-purple-700 hover:bg-purple-50 transition text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40"
                                                                    >
                                                                        <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                                                                        <span>Subir Versión Final y Copyright</span>
                                                                    </button>
                                                                </Tooltip>
                                                            ) : (
                                                                <Tooltip
                                                                    text={
                                                                        article.status !== 'ACEPTADO'
                                                                            ? 'Disponible cuando el artículo sea ACEPTADO'
                                                                            : !isCorrectionOpen
                                                                            ? 'El plazo de entrega de correcciones ha finalizado'
                                                                            : 'Subir versión corregida (PDF)'
                                                                    }
                                                                    position="top"
                                                                    align="right"
                                                                >
                                                                    <button
                                                                        onClick={() => handleOpenUpload(article, 'CORREGIDA')}
                                                                        disabled={!canUploadCorrection}
                                                                        className="inline-flex items-center gap-1.5 rounded-lg p-1.5 text-emerald-600 hover:bg-emerald-50 transition text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40"
                                                                    >
                                                                        <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                                                                        <span>Subir versión</span>
                                                                    </button>
                                                                </Tooltip>
                                                            )
                                                        )}

                                                        {/* Comité: Evaluar (solo si está asignado como jurado) */}
                                                        {isCommittee && assignedReview && (
                                                            <Tooltip text="Evaluar artículo y emitir avales" position="top" align="right">
                                                                <button
                                                                    onClick={() => handleOpenReview(assignedReview)}
                                                                    className="inline-flex items-center gap-1.5 rounded-lg bg-brand-50 border border-brand-200 px-2.5 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-100 transition cursor-pointer"
                                                                >
                                                                    <FilePenLine className="w-4 h-4 shrink-0" aria-hidden="true" />
                                                                    <span>Evaluar</span>
                                                                </button>
                                                            </Tooltip>
                                                        )}

                                                        {/* Comité y Admin: Asignar jurados con conteo */}
                                                        {(isCommittee || isAdmin) && (
                                                            <Tooltip text="Asignar jurados (manual o sugerido por temática)" position="top" align="right">
                                                                <button
                                                                    onClick={() => handleOpenAssign(article)}
                                                                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-indigo-50/80 text-indigo-600 border border-indigo-200/70 hover:bg-indigo-100 hover:border-indigo-300 transition-colors cursor-pointer"
                                                                >
                                                                    <Users className="w-3.5 h-3.5" aria-hidden="true" />
                                                                    <span>Jurados ({reviewersCount}/3)</span>
                                                                </button>
                                                            </Tooltip>
                                                        )}

                                                        {/* Comité: Deshabilitar (exclusivo del Comité Científico) */}
                                                        {isCommittee && (
                                                            <Tooltip text="Deshabilitar artículo de la conferencia" position="top" align="right">
                                                                <button
                                                                    onClick={() => handleOpenDisable(article)}
                                                                    aria-label="Deshabilitar artículo de la conferencia"
                                                                    className="w-8 h-8 inline-flex items-center justify-center rounded-lg border transition-colors bg-red-50/80 text-red-600 border-red-200/70 hover:bg-red-100 hover:border-red-300 cursor-pointer"
                                                                >
                                                                    <Ban className="w-4 h-4" aria-hidden="true" />
                                                                </button>
                                                            </Tooltip>
                                                        )}
                                                    </div>
                                                );
                                            })()}
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
                {!showLoading && (
                    <Pagination
                        currentPage={safePage}
                        totalItems={articles.length}
                        pageSize={ARTICLES_PAGE_SIZE}
                        onPageChange={setCurrentPage}
                        itemLabel="artículos"
                    />
                )}
            </div>
            
            {/* Modales */}
            <ArticleModal
                isOpen={isCreateOrEditOpen}
                onClose={() => setIsCreateOrEditOpen(false)}
                onSaved={fetchArticles}
                articleToEdit={selectedArticleToEdit}
            />
            <ArticleDetailModal
                isOpen={isDetailOpen}
                onClose={() => setIsDetailOpen(false)}
                article={selectedArticleDetail}
            />
            <DisableArticleModal
                isOpen={isDisableOpen}
                onClose={() => setIsDisableOpen(false)}
                onUpdated={fetchArticles}
                article={selectedArticleToDisable}
            />
            <AssignEvaluatorsModal
                isOpen={isAssignOpen}
                onClose={() => setIsAssignOpen(false)}
                onAssigned={(updatedArticle) => {
                    if (updatedArticle?.id) {
                        setArticles((prev) =>
                            prev.map((a) => (a.id === updatedArticle.id ? updatedArticle : a))
                        );
                    } else {
                        fetchArticles();
                    }
                }}
                article={selectedArticleToAssign}
            />
            <ReviewModal
                isOpen={isReviewOpen}
                onClose={() => {
                    setIsReviewOpen(false);
                    setSelectedReview(null);
                }}
                review={selectedReview}
                deadlines={deadlines}
                onSuccess={fetchArticles}
            />
            <UploadVersionModal
                isOpen={isUploadOpen}
                onClose={() => {
                    setIsUploadOpen(false);
                    setSelectedArticleForUpload(null);
                }}
                article={selectedArticleForUpload}
                fixedVersionType={uploadFixedType}
                deadlines={deadlines}
                onSuccess={fetchArticles}
            />
        </div>
    );
}