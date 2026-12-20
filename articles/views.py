import json
from django.db import transaction
from django.http import FileResponse
from rest_framework import viewsets, permissions, status
from rest_framework.views import APIView
from rest_framework.response import Response
from django.db.models import Count, Q, prefetch_related_objects
from rest_framework.decorators import action
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from django.utils import timezone

from .models import (
    Conference, Article, ArticleCoAuthor, ArticleVersion, ArticleReview, ConferenceDeadline,
    ArticleStatus, VersionType,
    ConferenceScheduleConfig, Room, AgendaSession, AgendaSlot, AgendaStatus,
    Notification,
)
from .serializers import (
    ConferenceSerializer, ArticleSerializer, ArticleCoAuthorSerializer, ArticleVersionSerializer,
    ArticleReviewSerializer, ConferenceDeadlineSerializer,
    ConferenceScheduleConfigSerializer, RoomSerializer,
    AgendaSessionSerializer, AgendaSlotSerializer, NotificationSerializer,
)

from users.permissions import (
    ACTIVE_ROLE_ADMIN,
    ACTIVE_ROLE_COMMITTEE,
    resolve_request_active_role,
)
from users.serializers import resolve_user_avatar_url
from .permissions import IsArticleAuthorOrReadOnly, IsCommitteeMemberOrAdmin, IsSystemAdmin, ROLE_ADMIN, ROLE_COMMITTEE
from .services import (
    get_default_conference,
    resolve_request_conference,
    get_conference_deadlines,
    can_submit_or_edit_initial_version, can_submit_evaluation, can_submit_corrections, can_submit_final_version,
    assign_evaluators_to_article, assign_evaluators_to_all_submitted,
    suggest_evaluators_for_article,
    check_and_update_review_decision, check_and_update_endorsements,
    ELIGIBLE_AGENDA_STATUSES, get_or_create_schedule_config,
    auto_generate_agenda, publish_conference_agenda,
    notify_slot_authors, notify_removed_slot_authors, _collect_article_recipients,
    build_dashboard_summary,
    group_pending_reviews_by_evaluator, can_send_review_reminders, send_review_reminders,
    notify_admins_article_submitted, notify_evaluators_corrected_version,
    notify_on_evaluation_submitted, notify_on_presentation_endorsement,
    notify_on_publication_endorsement,
)


def _parse_bool_value(value):
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    if isinstance(value, str):
        clean = value.strip().lower()
        if clean in ('true', '1', 'yes', 'on'):
            return True
        if clean in ('false', '0', 'no', 'off', ''):
            return False
    return None


def _is_pdf_file(uploaded_file):
    if not uploaded_file:
        return True
    return str(getattr(uploaded_file, 'name', '')).lower().endswith('.pdf')


class ConferenceViewSet(viewsets.ModelViewSet):
    """Gestión de ediciones de conferencias científicas (soporte multi-edición)."""
    serializer_class = ConferenceSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_permissions(self):
        if self.action in ['create', 'update', 'partial_update', 'activate']:
            return [permissions.IsAuthenticated(), IsCommitteeMemberOrAdmin()]
        if self.action == 'destroy':
            return [permissions.IsAuthenticated(), IsSystemAdmin()]
        return [permissions.IsAuthenticated()]

    def get_queryset(self):
        # Garantiza que siempre exista al menos una edición inicial
        get_default_conference()
        return (
            Conference.objects
            .select_related('schedule_config')
            .annotate(
                active_articles_count=Count('articles', filter=Q(articles__is_active=True), distinct=True)
            )
            .order_by('-is_active', '-year', '-created_at')
        )

    def perform_create(self, serializer):
        with transaction.atomic():
            set_active = serializer.validated_data.get('is_active', False)
            if set_active:
                Conference.objects.filter(is_active=True).update(is_active=False)
            serializer.save()

    def perform_update(self, serializer):
        with transaction.atomic():
            set_active = serializer.validated_data.get('is_active')
            if set_active:
                Conference.objects.exclude(pk=serializer.instance.pk).update(is_active=False)
            elif set_active is False and serializer.instance.is_active:
                if not Conference.objects.exclude(pk=serializer.instance.pk).filter(is_active=True).exists():
                    serializer.validated_data['is_active'] = True
            serializer.save()

    @action(detail=True, methods=['post'], url_path='activate')
    def activate(self, request, pk=None):
        conference = self.get_object()
        with transaction.atomic():
            Conference.objects.exclude(pk=conference.pk).update(is_active=False)
            conference.is_active = True
            conference.save(update_fields=['is_active'])
        return Response(self.get_serializer(conference).data, status=status.HTTP_200_OK)

    def destroy(self, request, *args, **kwargs):
        conference = self.get_object()
        if Conference.objects.count() <= 1:
            return Response(
                {'error': 'No puedes eliminar la única edición de conferencia existente.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if conference.articles.exists():
            return Response(
                {'error': 'No se puede eliminar una edición que ya contiene artículos registrados.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        was_active = conference.is_active
        conference.delete()
        if was_active:
            next_conf = Conference.objects.order_by('-year', '-created_at').first()
            if next_conf:
                next_conf.is_active = True
                next_conf.save(update_fields=['is_active'])
        return Response(status=status.HTTP_204_NO_CONTENT)


class ArticleViewSet(viewsets.ModelViewSet):
    serializer_class = ArticleSerializer
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get_permissions(self):
        if self.action in ['disable_article', 'assign_evaluators', 'assign_all_evaluators', 'suggest_evaluators']:
            permission_classes = [permissions.IsAuthenticated, IsCommitteeMemberOrAdmin]
        else:
            permission_classes = [permissions.IsAuthenticated, IsArticleAuthorOrReadOnly]
        return [permission() for permission in permission_classes]
    
    def get_queryset(self):
        user = self.request.user
        conference = resolve_request_conference(self.request)
        # 'reviews__evaluator' evita una consulta por cada revisión (evaluator_name)
        queryset = (
            Article.objects
            .select_related('author', 'conference')
            .prefetch_related('versions', 'coauthors', 'reviews__evaluator')
            .filter(is_active=True, conference=conference)
        )
        active_role = resolve_request_active_role(self.request)

        # Para acciones de gestión del comité protegidas por IsCommitteeMemberOrAdmin
        if self.action in ['disable_article', 'assign_evaluators', 'assign_all_evaluators', 'suggest_evaluators']:
            pass
        elif active_role in (ACTIVE_ROLE_ADMIN, ACTIVE_ROLE_COMMITTEE):
            pass
        else:
            author_q = Q(author=user)
            user_email = (user.email or '').strip()
            if user_email:
                author_q |= Q(coauthors__email__iexact=user_email)
            queryset = queryset.filter(author_q).distinct()

        thematic_line = self.request.query_params.get('thematic_line')
        if thematic_line:
            queryset = queryset.filter(thematic_line=thematic_line)
        status_param = self.request.query_params.get('status')
        if status_param:
            queryset = queryset.filter(status=status_param)
        search = self.request.query_params.get('search')
        if search:
            queryset = queryset.filter(title__icontains=search)
        return queryset
    
    def _parse_coauthors(self, raw_coauthors):
        if raw_coauthors is None:
            return None, None
        if isinstance(raw_coauthors, str):
            raw_coauthors = raw_coauthors.strip()
            if not raw_coauthors:
                return [], None
            try:
                raw_coauthors = json.loads(raw_coauthors)
            except json.JSONDecodeError:
                return None, {'coauthors': 'El formato de coautores no es válido.'}
        if not isinstance(raw_coauthors, list):
            return None, {'coauthors': 'Los coautores deben enviarse como una lista.'}
        coauthor_serializer = ArticleCoAuthorSerializer(data=raw_coauthors, many=True)
        if not coauthor_serializer.is_valid():
            return None, {'coauthors': coauthor_serializer.errors}
        return coauthor_serializer.validated_data, None

    def create(self, request, *args, **kwargs):
        conference = resolve_request_conference(request)
        if resolve_request_active_role(request) != ACTIVE_ROLE_ADMIN and not can_submit_or_edit_initial_version(conference):
            return Response(
                {'error': 'El plazo de postulación inicial ha finalizado.'},
                status=status.HTTP_400_BAD_REQUEST
            )
        coauthors_data, coauthor_errors = self._parse_coauthors(request.data.get('coauthors'))
        if coauthor_errors:
            return Response(coauthor_errors, status=status.HTTP_400_BAD_REQUEST)

        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        initial_pdf = request.FILES.get('initial_pdf')
        if initial_pdf and not _is_pdf_file(initial_pdf):
            return Response(
                {'initial_pdf': 'El archivo del artículo debe estar en formato PDF (.pdf).'},
                status=status.HTTP_400_BAD_REQUEST
            )

        with transaction.atomic():
            article = serializer.save(author=request.user, conference=conference)
            if coauthors_data:
                ArticleCoAuthor.objects.bulk_create([
                    ArticleCoAuthor(article=article, **coauthor)
                    for coauthor in coauthors_data
                ])
            if initial_pdf:
                ArticleVersion.objects.create(
                    article=article,
                    version_type=VersionType.INICIAL,
                    file=initial_pdf
                )

        notify_admins_article_submitted(article)
        headers = self.get_success_headers(serializer.data)
        return Response(self.get_serializer(article).data, status=status.HTTP_201_CREATED, headers=headers)

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        self.check_object_permissions(request, instance)

        if resolve_request_active_role(request) != ACTIVE_ROLE_ADMIN and not can_submit_or_edit_initial_version(instance.conference):
            return Response(
                {'error': 'No puedes editar el artículo porque el plazo de postulación ha finalizado.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        has_coauthors = 'coauthors' in request.data
        coauthors_data, coauthor_errors = (
            self._parse_coauthors(request.data.get('coauthors')) if has_coauthors else (None, None)
        )
        if coauthor_errors:
            return Response(coauthor_errors, status=status.HTTP_400_BAD_REQUEST)

        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        initial_pdf = request.FILES.get('initial_pdf')
        if initial_pdf and not _is_pdf_file(initial_pdf):
            return Response(
                {'initial_pdf': 'El archivo del artículo debe estar en formato PDF (.pdf).'},
                status=status.HTTP_400_BAD_REQUEST
            )

        with transaction.atomic():
            article = serializer.save()
            if has_coauthors:
                article.coauthors.all().delete()
                if coauthors_data:
                    ArticleCoAuthor.objects.bulk_create([
                        ArticleCoAuthor(article=article, **coauthor)
                        for coauthor in coauthors_data
                    ])
            if initial_pdf:
                # Conservar el historial completo de versiones subidas con su fecha
                ArticleVersion.objects.create(
                    article=article,
                    version_type=VersionType.INICIAL,
                    file=initial_pdf,
                )

        if hasattr(article, '_prefetched_objects_cache'):
            article._prefetched_objects_cache.pop('versions', None)
            article._prefetched_objects_cache.pop('coauthors', None)
        return Response(self.get_serializer(article).data)

    def destroy(self, request, *args, **kwargs):
        return Response(
            {'error': 'Los artículos no pueden eliminarse directamente; el comité científico puede deshabilitarlos de forma irreversible.'},
            status=status.HTTP_405_METHOD_NOT_ALLOWED,
        )

    def _replace_version(self, article, version_type, file, copyright_file=None):
        """Reemplaza la versión existente del mismo tipo (eliminando archivos anteriores)."""
        existing = article.versions.filter(version_type=version_type)
        for old_ver in existing:
            if old_ver.file:
                old_ver.file.delete(save=False)
            if old_ver.copyright_file:
                old_ver.copyright_file.delete(save=False)
        existing.delete()
        return ArticleVersion.objects.create(
            article=article,
            version_type=version_type,
            file=file,
            copyright_file=copyright_file,
        )

    # Subida de versiones PDF
    @action(detail=True, methods=['post'], url_path='upload-version')
    def upload_version(self, request, pk=None):
        article = self.get_object()

        # Solo el autor puede subir versiones de su propio artículo
        if article.author != request.user:
            return Response({'error': 'Solo el autor puede subir versiones de este artículo.'}, status=status.HTTP_403_FORBIDDEN)
        version_type = request.data.get('version_type', VersionType.INICIAL)
        file = request.FILES.get('file')
        copyright_file = request.FILES.get('copyright_file')
        if not file:
            return Response({'error': 'Debes adjuntar el archivo PDF del artículo.'}, status=status.HTTP_400_BAD_REQUEST)
        if not _is_pdf_file(file):
            return Response({'error': 'El archivo del artículo debe estar en formato PDF (.pdf).'}, status=status.HTTP_400_BAD_REQUEST)
        if copyright_file and not _is_pdf_file(copyright_file):
            return Response({'error': 'El documento de cesión de copyright debe estar en formato PDF (.pdf).'}, status=status.HTTP_400_BAD_REQUEST)
        
        # Validaciones según el tipo de versión y fechas límite
        if version_type == VersionType.INICIAL:
            if not can_submit_or_edit_initial_version(article.conference):
                return Response({'error': 'La fecha límite para postular o modificar la propuesta inicial ha vencido.'}, status=status.HTTP_400_BAD_REQUEST)
            
            # Si se actualiza la versión inicial, se mantiene POSTULADO
            article.status = ArticleStatus.POSTULADO
        elif version_type == VersionType.CORREGIDA:
            if article.status not in [ArticleStatus.ACEPTADO, ArticleStatus.CORRECCION_ENTREGADA]:
                return Response({'error': 'Solo se pueden entregar correcciones si el artículo fue ACEPTADO.'}, status=status.HTTP_400_BAD_REQUEST)
            if not can_submit_corrections(article.conference):
                return Response({'error': 'La fecha límite para entrega de correcciones ha vencido.'}, status=status.HTTP_400_BAD_REQUEST)
            article.status = ArticleStatus.CORRECCION_ENTREGADA
        elif version_type == VersionType.FINAL:
            if article.status not in [ArticleStatus.CON_AVAL_PRESENTACION, ArticleStatus.FINAL_ENTREGADO]:
                return Response({'error': 'Solo se puede entregar la versión final si cuenta con aval para presentación.'}, status=status.HTTP_400_BAD_REQUEST)
            if not copyright_file and not article.versions.filter(version_type=VersionType.FINAL).exists():
                return Response({'error': 'Para la versión final es obligatorio adjuntar el documento PDF de cesión de copyright.'}, status=status.HTTP_400_BAD_REQUEST)
            if not can_submit_final_version(article.conference):
                return Response({'error': 'La fecha límite para entrega final ha vencido.'}, status=status.HTTP_400_BAD_REQUEST)
            article.status = ArticleStatus.FINAL_ENTREGADO
        else:
            return Response({'error': 'Tipo de versión no válido.'}, status=status.HTTP_400_BAD_REQUEST)
        
        # Conservar el historial completo de todas las versiones (INICIAL, CORREGIDA y FINAL)
        version = ArticleVersion.objects.create(
            article=article,
            version_type=version_type,
            file=file,
            copyright_file=copyright_file
        )

        # Si se sube una nueva versión CORREGIDA, permitir que jurados que no avalaron vuelvan a revisar
        if version_type == VersionType.CORREGIDA:
            article.reviews.filter(presentation_decision=False).update(
                presentation_decision=None,
                presentation_endorsed_at=None,
            )

        article.save(update_fields=['status'])
        if version_type == VersionType.CORREGIDA:
            notify_evaluators_corrected_version(article)
        return Response({
            'message': f'Versión {version.get_version_type_display()} subida correctamente.',
            'version': ArticleVersionSerializer(version).data,
            'article_status': article.status
        }, status=status.HTTP_201_CREATED)
    
    # Sugerir evaluadores agrupados por línea temática
    @action(detail=True, methods=['get'], url_path='suggest-evaluators')
    def suggest_evaluators(self, request, pk=None):
        article = self.get_object()
        data = suggest_evaluators_for_article(article, current_user=request.user, request=request)
        return Response(data, status=status.HTTP_200_OK)

    # Asignar evaluadores (manual/asistida o aleatoria) a un artículo
    @action(detail=True, methods=['post'], url_path='assign-evaluators')
    def assign_evaluators(self, request, pk=None):
        article = self.get_object()
        evaluator_ids = request.data.get('evaluator_ids')
        success, message = assign_evaluators_to_article(article, evaluator_ids=evaluator_ids)
        if not success:
            return Response({'error': message}, status=status.HTTP_400_BAD_REQUEST)
        prefetch_related_objects([article], 'reviews__evaluator')
        return Response({'message': message, 'article': ArticleSerializer(article, context={'request': request}).data})
    
    # Asignar 3 evaluadores a todos los artículos postulados
    @action(detail=False, methods=['post'], url_path='assign-all-evaluators')
    def assign_all_evaluators(self, request):
        conference = resolve_request_conference(request)
        results = assign_evaluators_to_all_submitted(conference=conference)
        return Response({
            'message': f"Asignación masiva completada: {results['assigned']} de {results['total']} artículos asignados.",
            'details': results
        })
    
    # Deshabilitar artículo (acción irreversible)
    @action(detail=True, methods=['patch', 'post'], url_path='disable')
    def disable_article(self, request, pk=None):
        article = self.get_object()
        parsed_active = _parse_bool_value(request.data.get('is_active', False))
        if parsed_active is True:
            return Response(
                {'error': 'Un artículo deshabilitado no puede volver a habilitarse.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        reason = (request.data.get('deactivation_reason') or article.deactivation_reason or '').strip()
        removed_from_agenda = False
        removed_slot_details = None
        recipients = []
        config = ConferenceScheduleConfig.objects.filter(conference=article.conference).first()
        is_published = bool(config and config.agenda_status == AgendaStatus.PUBLICADA)

        with transaction.atomic():
            article.is_active = False
            article.deactivation_reason = reason
            article.save(update_fields=['is_active', 'deactivation_reason'])

            # Si el artículo se deshabilita y estaba programado en la agenda, eliminar su AgendaSlot
            existing_slot = (
                AgendaSlot.objects
                .select_related('session__room')
                .filter(article=article)
                .first()
            )
            if existing_slot:
                if is_published:
                    recipients = _collect_article_recipients(article)
                    removed_slot_details = (
                        f"{existing_slot.session.room.name} el {existing_slot.session.date.strftime('%d/%m/%Y')} "
                        f"({existing_slot.start_time.strftime('%H:%M')} - {existing_slot.end_time.strftime('%H:%M')})"
                    )
                existing_slot.delete()
                removed_from_agenda = True

        if is_published and removed_from_agenda and removed_slot_details:
            notify_removed_slot_authors(
                article.title,
                article.thematic_line,
                recipients,
                removed_slot_details,
                article=article,
            )

        msg = 'Artículo deshabilitado permanentemente para la conferencia.'
        if removed_from_agenda:
            msg = 'Artículo deshabilitado y retirado automáticamente de la agenda de la conferencia.'

        return Response({
            'message': msg,
            'removed_from_agenda': removed_from_agenda,
            'article': ArticleSerializer(article, context={'request': request}).data
        })
    
class ArticleReviewViewSet(viewsets.ModelViewSet):
    """Gestión de evaluaciones y avales por los jurados del comité científico."""
    serializer_class = ArticleReviewSerializer
    permission_classes = [permissions.IsAuthenticated]
    def get_queryset(self):
        user = self.request.user
        conference = resolve_request_conference(self.request)
        base_qs = (
            ArticleReview.objects
            .select_related('article', 'evaluator')
            .prefetch_related('article__versions', 'article__reviews__evaluator')
            .filter(article__is_active=True, article__conference=conference)
        )
        active_role = resolve_request_active_role(self.request)

        if active_role == ACTIVE_ROLE_ADMIN:
            # Para acciones sobre un objeto o supervisión explícita (?all=true), el Admin ve todas
            if self.action != 'list' or self.request.query_params.get('all', '').lower() in ['true', '1']:
                return base_qs.all()
            return base_qs.filter(evaluator=user)

        if active_role == ACTIVE_ROLE_COMMITTEE:
            return base_qs.filter(evaluator=user)

        # En rol Autor no se retornan revisiones de jurado
        return base_qs.none()
    
    # HU-31: Vista previa de jurados con evaluaciones pendientes (solo Administrador)
    @action(detail=False, methods=['get'], url_path='pending-reminders',
            permission_classes=[permissions.IsAuthenticated, IsSystemAdmin])
    def pending_reminders(self, request):
        conference = resolve_request_conference(request)
        allowed, message = can_send_review_reminders(conference)
        deadline = get_conference_deadlines(conference)
        pending = [
            {
                'id': entry['evaluator'].id,
                'name': entry['evaluator'].get_full_name() or entry['evaluator'].username,
                'email': entry['evaluator'].email,
                'avatar': resolve_user_avatar_url(
                    getattr(entry['evaluator'], 'avatar', None),
                    request=request,
                ),
                'articles': [{'id': a.id, 'title': a.title} for a in entry['articles']],
            }
            for entry in group_pending_reviews_by_evaluator(conference=conference)
        ]
        return Response({
            'can_send': allowed,
            'message': message,
            'reviews_deadline': (
                deadline.reviews_deadline.isoformat()
                if deadline and deadline.reviews_deadline
                else None
            ),
            'evaluators': pending,
            'total_evaluators': len(pending),
            'total_pending_reviews': sum(len(e['articles']) for e in pending),
        })

    # HU-31: Enviar recordatorios a los jurados con evaluaciones pendientes (solo Administrador)
    @action(detail=False, methods=['post'], url_path='send-reminders',
            permission_classes=[permissions.IsAuthenticated, IsSystemAdmin])
    def send_reminders(self, request):
        conference = resolve_request_conference(request)
        allowed, message = can_send_review_reminders(conference)
        if not allowed:
            return Response({'error': message}, status=status.HTTP_400_BAD_REQUEST)

        evaluator_ids = request.data.get('evaluator_ids')
        if evaluator_ids is not None:
            if not isinstance(evaluator_ids, list):
                return Response(
                    {'error': 'El formato de evaluadores seleccionados no es válido.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            try:
                evaluator_ids = [int(eid) for eid in evaluator_ids]
            except (TypeError, ValueError):
                return Response(
                    {'error': 'Los identificadores de evaluadores no son válidos.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if len(evaluator_ids) == 0:
                return Response(
                    {'error': 'Debes seleccionar al menos un jurado para enviar recordatorios.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        summary = send_review_reminders(evaluator_ids=evaluator_ids, conference=conference)
        if summary['sent'] == 0 and not summary['failed']:
            summary['message'] = 'No hay evaluaciones pendientes: no se envió ningún recordatorio.'
        else:
            summary['message'] = f"Se enviaron {summary['sent']} recordatorio(s)."
            if summary['failed']:
                summary['message'] += f" Fallaron {len(summary['failed'])} envío(s)."
        return Response(summary, status=status.HTTP_200_OK)

    # Evaluación inicial (Aprobado / Rechazado con comentarios)
    @action(detail=True, methods=['post', 'patch'], url_path='submit-evaluation')
    
    def submit_evaluation(self, request, pk=None):
        review = self.get_object()
        active_role = resolve_request_active_role(request)

        if review.evaluator != request.user and active_role != ACTIVE_ROLE_ADMIN:
            return Response({'error': 'No tienes permiso para calificar esta revisión.'}, status=status.HTTP_403_FORBIDDEN)
        if review.is_approved is not None:
            return Response({'error': 'Ya enviaste tu evaluación inicial. El voto es definitivo.'}, status=status.HTTP_400_BAD_REQUEST)
        if active_role != ACTIVE_ROLE_ADMIN and not can_submit_evaluation(review.article.conference):
            return Response(
                {'error': 'La fecha límite para entregar evaluaciones ha vencido.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        comments = (request.data.get('comments') or '').strip()
        parsed_approved = _parse_bool_value(request.data.get('is_approved'))

        if not comments or parsed_approved is None:
            return Response({'error': 'Debes enviar los comentarios y la decisión de aprobación.'}, status=status.HTTP_400_BAD_REQUEST)

        scores = {}
        for field in ('originality_score', 'relevance_score', 'technical_quality_score'):
            raw_val = request.data.get(field)
            if raw_val is None or raw_val == '':
                return Response({'error': 'Debes calificar todos los criterios de la rúbrica (1 a 5).'}, status=status.HTTP_400_BAD_REQUEST)
            try:
                val = int(raw_val)
            except (TypeError, ValueError):
                return Response({'error': 'Las calificaciones de la rúbrica deben ser números enteros entre 1 y 5.'}, status=status.HTTP_400_BAD_REQUEST)
            if not (1 <= val <= 5):
                return Response({'error': 'Cada criterio de la rúbrica debe estar entre 1 y 5.'}, status=status.HTTP_400_BAD_REQUEST)
            scores[field] = val

        previous_status = review.article.status
        review.originality_score = scores['originality_score']
        review.relevance_score = scores['relevance_score']
        review.technical_quality_score = scores['technical_quality_score']
        review.comments = comments
        review.is_approved = parsed_approved
        review.reviewed_at = timezone.now()
        review.save()

        # Comprobar regla de la mayoría (2 o más votos)
        _, decision_msg = check_and_update_review_decision(review.article)
        notify_on_evaluation_submitted(review, previous_status)
        review = self.get_object()
        return Response({
            'message': 'Evaluación registrada correctamente.',
            'decision_status': decision_msg,
            'review': ArticleReviewSerializer(review, context={'request': request}).data
        })
    
    # Aval para presentación
    @action(detail=True, methods=['post'], url_path='endorse-presentation')
    def endorse_presentation(self, request, pk=None):
        review = self.get_object()
        
        if review.evaluator != request.user and resolve_request_active_role(request) != ACTIVE_ROLE_ADMIN:
            return Response({'error': 'No tienes permiso para emitir este aval.'}, status=status.HTTP_403_FORBIDDEN)

        has_corrected_version = review.article.versions.filter(version_type=VersionType.CORREGIDA).exists()
        allowed_statuses = [
            ArticleStatus.ACEPTADO,
            ArticleStatus.CORRECCION_ENTREGADA,
            ArticleStatus.CON_AVAL_PRESENTACION,
        ]
        if review.article.status not in allowed_statuses or not has_corrected_version:
            return Response(
                {'error': 'Disponible cuando el artículo sea ACEPTADO y el autor suba su versión corregida.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        if review.presentation_decision is not None:
            return Response(
                {'error': 'Ya registraste tu decisión de aval para presentación.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        previous_status = review.article.status
        parsed_approved = _parse_bool_value(request.data.get('approved', True))
        if parsed_approved is None:
            return Response({'error': 'El valor de aprobación no es válido.'}, status=status.HTTP_400_BAD_REQUEST)
        review.presentation_decision = parsed_approved
        review.presentation_endorsement = parsed_approved
        review.presentation_endorsed_at = timezone.now()
        review.save()
        check_and_update_endorsements(review.article)
        notify_on_presentation_endorsement(review, parsed_approved, previous_status)
        review = self.get_object()
        
        return Response({
            'message': 'Aval para presentación emitido correctamente.' if parsed_approved else 'Decisión registrada: corrección no avalada.',
            'article_status': review.article.status,
            'review': ArticleReviewSerializer(review, context={'request': request}).data,
        })
    
    # Aval para publicación (1 solo miembro del Comité Científico)
    @action(detail=True, methods=['post'], url_path='endorse-publication')
    def endorse_publication(self, request, pk=None):
        review = self.get_object()
        
        if review.evaluator != request.user and resolve_request_active_role(request) != ACTIVE_ROLE_ADMIN:
            return Response({'error': 'No tienes permiso para emitir este aval.'}, status=status.HTTP_403_FORBIDDEN)

        if review.article.status == ArticleStatus.CON_AVAL_PUBLICACION:
            return Response(
                {'error': 'El artículo ya cuenta con aval para publicación.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        has_final_with_copyright = (
            review.article.versions
            .filter(version_type=VersionType.FINAL, copyright_file__isnull=False)
            .exclude(copyright_file='')
            .exists()
        )
        if review.article.status != ArticleStatus.FINAL_ENTREGADO or not has_final_with_copyright:
            return Response(
                {'error': 'El aval de publicación solo está disponible cuando el artículo está en estado FINAL_ENTREGADO con su PDF final y copyright firmado.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        review.publication_endorsement = True
        review.publication_endorsed_at = timezone.now()
        review.save()
        check_and_update_endorsements(review.article)
        notify_on_publication_endorsement(review)
        review = self.get_object()

        return Response({
            'message': 'Aval para publicación emitido correctamente.',
            'article_status': review.article.status,
            'review': ArticleReviewSerializer(review, context={'request': request}).data,
        })
    
class ConferenceDeadlineViewSet(viewsets.ModelViewSet):
    """Consulta y configuración de fechas límite y plantilla de copyright por edición."""
    queryset = ConferenceDeadline.objects.all()
    serializer_class = ConferenceDeadlineSerializer
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get_permissions(self):
        if self.action in ['create', 'update', 'partial_update', 'destroy']:
            return [permissions.IsAuthenticated(), IsCommitteeMemberOrAdmin()]
        return [permissions.IsAuthenticated()]

    def get_queryset(self):
        conference = resolve_request_conference(self.request)
        return ConferenceDeadline.objects.filter(conference=conference)

    def list(self, request, *args, **kwargs):
        conference = resolve_request_conference(request)
        deadline = ConferenceDeadline.objects.filter(conference=conference).first()
        if not deadline:
            return Response({'detail': 'No se han configurado fechas límite.'}, status=status.HTTP_200_OK)
        return Response(ConferenceDeadlineSerializer(deadline, context={'request': request}).data)

    def create(self, request, *args, **kwargs):
        conference = resolve_request_conference(request)
        existing = ConferenceDeadline.objects.filter(conference=conference).first()
        if existing:
            serializer = self.get_serializer(existing, data=request.data, partial=True)
            serializer.is_valid(raise_exception=True)
            serializer.save()
            return Response(serializer.data, status=status.HTTP_200_OK)
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save(conference=conference)
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=['get'], url_path='copyright-template')
    def copyright_template(self, request):
        conference = resolve_request_conference(request)
        deadline = ConferenceDeadline.objects.filter(conference=conference).first()
        if not deadline or not deadline.copyright_template:
            return Response(
                {'error': 'No hay plantilla oficial de copyright cargada.'},
                status=status.HTTP_404_NOT_FOUND
            )
        return FileResponse(
            deadline.copyright_template.open('rb'),
            as_attachment=True,
            filename='plantilla_copyright.pdf',
            content_type='application/pdf',
        )


class ConferenceScheduleConfigViewSet(viewsets.ModelViewSet):
    """Configuración de fechas, horarios, almuerzo, duración de ponencias y estado de la agenda por edición."""
    queryset = ConferenceScheduleConfig.objects.all()
    serializer_class = ConferenceScheduleConfigSerializer

    def get_permissions(self):
        if self.action in ['create', 'update', 'partial_update', 'destroy']:
            return [permissions.IsAuthenticated(), IsCommitteeMemberOrAdmin()]
        return [permissions.IsAuthenticated()]

    def get_queryset(self):
        conference = resolve_request_conference(self.request)
        return ConferenceScheduleConfig.objects.filter(conference=conference)

    def list(self, request, *args, **kwargs):
        conference = resolve_request_conference(request)
        config = get_or_create_schedule_config(conference=conference)
        return Response(self.get_serializer(config).data)

    def create(self, request, *args, **kwargs):
        conference = resolve_request_conference(request)
        existing = ConferenceScheduleConfig.objects.filter(conference=conference).first()
        if existing:
            serializer = self.get_serializer(existing, data=request.data, partial=True)
            serializer.is_valid(raise_exception=True)
            serializer.save()
            return Response(serializer.data, status=status.HTTP_200_OK)
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save(conference=conference)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class RoomViewSet(viewsets.ModelViewSet):
    """Gestión de salas para sesiones en paralelo por edición."""
    queryset = Room.objects.all().order_by('name')
    serializer_class = RoomSerializer

    def get_permissions(self):
        if self.action in ['create', 'update', 'partial_update', 'destroy']:
            return [permissions.IsAuthenticated(), IsCommitteeMemberOrAdmin()]
        return [permissions.IsAuthenticated()]

    def get_queryset(self):
        conference = resolve_request_conference(self.request)
        qs = Room.objects.filter(conference=conference).order_by('name')
        is_active = self.request.query_params.get('is_active')
        if is_active in ('true', '1', 'True'):
            qs = qs.filter(is_active=True)
        elif is_active in ('false', '0', 'False'):
            qs = qs.filter(is_active=False)
        return qs

    def perform_create(self, serializer):
        conference = resolve_request_conference(self.request)
        serializer.save(conference=conference)


class AgendaSessionViewSet(viewsets.ModelViewSet):
    """Gestión de sesiones temáticas de la agenda por edición."""
    serializer_class = AgendaSessionSerializer

    def get_permissions(self):
        if self.action in ['create', 'update', 'partial_update', 'destroy']:
            return [permissions.IsAuthenticated(), IsCommitteeMemberOrAdmin()]
        return [permissions.IsAuthenticated()]

    def get_queryset(self):
        conference = resolve_request_conference(self.request)
        qs = (
            AgendaSession.objects
            .select_related('room')
            .prefetch_related('slots__article__author', 'slots__article__coauthors')
            .filter(conference=conference)
            .order_by('date', 'start_time', 'room__name')
        )
        # Si el rol activo no es Admin ni Comité y la agenda está en BORRADOR, no devuelve sesiones
        if resolve_request_active_role(self.request) not in (ACTIVE_ROLE_ADMIN, ACTIVE_ROLE_COMMITTEE):
            config = get_or_create_schedule_config(conference=conference)
            if config.agenda_status != AgendaStatus.PUBLICADA:
                return qs.none()

        date_param = self.request.query_params.get('date')
        if date_param:
            qs = qs.filter(date=date_param)
        room_param = self.request.query_params.get('room')
        if room_param:
            qs = qs.filter(room_id=room_param)
        thematic_param = self.request.query_params.get('thematic_line')
        if thematic_param:
            qs = qs.filter(thematic_line=thematic_param)
        return qs

    def perform_create(self, serializer):
        conference = resolve_request_conference(self.request)
        serializer.save(conference=conference)

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        session = serializer.save()

        # Si la agenda ya está PUBLICADA y cambia la sala o fecha de la sesión, notificar a los autores de sus slots
        config = ConferenceScheduleConfig.objects.filter(conference=session.conference).first()
        notified_count = 0
        if config and config.agenda_status == AgendaStatus.PUBLICADA:
            for slot in session.slots.select_related('article__author', 'session__room').prefetch_related('article__coauthors').all():
                notified_count += notify_slot_authors(slot, is_update=True)

        data = self.get_serializer(session).data
        data['notifications_sent'] = notified_count
        return Response(data)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        config = ConferenceScheduleConfig.objects.filter(conference=instance.conference).first()
        is_published = bool(config and config.agenda_status == AgendaStatus.PUBLICADA)
        pending_notifications = []
        if is_published:
            for slot in instance.slots.select_related('article__author', 'session__room').prefetch_related('article__coauthors').all():
                pending_notifications.append((
                    slot.article.title,
                    slot.article.thematic_line,
                    _collect_article_recipients(slot.article),
                    (
                        f"{instance.room.name} el {instance.date.strftime('%d/%m/%Y')} "
                        f"({slot.start_time.strftime('%H:%M')} - {slot.end_time.strftime('%H:%M')})"
                    ),
                    slot.article,
                ))
        instance.delete()
        for title, thematic_line, recipients, old_details, article_obj in pending_notifications:
            notify_removed_slot_authors(
                title, thematic_line, recipients, old_details, article=article_obj
            )
        return Response(status=status.HTTP_204_NO_CONTENT)


class AgendaSlotViewSet(viewsets.ModelViewSet):
    """Asignación, edición y eliminación de ponencias en sesiones de la agenda por edición."""
    serializer_class = AgendaSlotSerializer

    def get_permissions(self):
        if self.action in ['create', 'update', 'partial_update', 'destroy']:
            return [permissions.IsAuthenticated(), IsCommitteeMemberOrAdmin()]
        return [permissions.IsAuthenticated()]

    def get_queryset(self):
        conference = resolve_request_conference(self.request)
        qs = (
            AgendaSlot.objects
            .select_related('session__room', 'article__author')
            .prefetch_related('article__coauthors')
            .filter(session__conference=conference)
            .order_by('session__date', 'start_time', 'order')
        )
        if resolve_request_active_role(self.request) not in (ACTIVE_ROLE_ADMIN, ACTIVE_ROLE_COMMITTEE):
            config = get_or_create_schedule_config(conference=conference)
            if config.agenda_status != AgendaStatus.PUBLICADA:
                return qs.none()

        session_param = self.request.query_params.get('session')
        if session_param:
            qs = qs.filter(session_id=session_param)
        date_param = self.request.query_params.get('date')
        if date_param:
            qs = qs.filter(session__date=date_param)
        return qs

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        slot = serializer.save()

        config = ConferenceScheduleConfig.objects.filter(conference=slot.session.conference).first()
        notified_count = 0
        if config and config.agenda_status == AgendaStatus.PUBLICADA:
            notified_count = notify_slot_authors(slot, is_update=True)

        data = self.get_serializer(slot).data
        data['notifications_sent'] = notified_count
        return Response(data, status=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        slot = serializer.save()

        config = ConferenceScheduleConfig.objects.filter(conference=slot.session.conference).first()
        notified_count = 0
        if config and config.agenda_status == AgendaStatus.PUBLICADA:
            notified_count = notify_slot_authors(slot, is_update=True)

        data = self.get_serializer(slot).data
        data['notifications_sent'] = notified_count
        return Response(data, status=status.HTTP_200_OK)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        config = ConferenceScheduleConfig.objects.filter(conference=instance.session.conference).first()
        is_published = bool(config and config.agenda_status == AgendaStatus.PUBLICADA)
        article_title = instance.article.title
        thematic_line = instance.article.thematic_line
        recipients = _collect_article_recipients(instance.article) if is_published else []
        old_details = (
            f"{instance.session.room.name} el {instance.session.date.strftime('%d/%m/%Y')} "
            f"({instance.start_time.strftime('%H:%M')} - {instance.end_time.strftime('%H:%M')})"
        )
        article_obj = instance.article
        instance.delete()
        if is_published:
            notify_removed_slot_authors(
                article_title, thematic_line, recipients, old_details, article=article_obj
            )
        return Response(status=status.HTTP_204_NO_CONTENT)


class AgendaManagementViewSet(viewsets.ViewSet):
    """
    Endpoints de alto nivel del Módulo de Agenda:
    - GET  /api/v1/agenda/overview/          -> Estado consolidado (config, rooms, sessions, eligible_articles)
    - GET  /api/v1/agenda/eligible-articles/ -> Artículos elegibles pendientes de programar
    - POST /api/v1/agenda/auto-generate/     -> Propuesta automática en estado BORRADOR
    - POST /api/v1/agenda/publish/           -> Publicar agenda oficial y notificar autores
    """
    permission_classes = [permissions.IsAuthenticated]

    def get_permissions(self):
        if self.action in ['auto_generate', 'publish', 'eligible_articles']:
            return [permissions.IsAuthenticated(), IsCommitteeMemberOrAdmin()]
        return [permissions.IsAuthenticated()]

    @action(detail=False, methods=['get'], url_path='overview')
    def overview(self, request):
        conference = resolve_request_conference(request)
        config = get_or_create_schedule_config(conference=conference)
        is_committee_or_admin = resolve_request_active_role(request) in (
            ACTIVE_ROLE_ADMIN, ACTIVE_ROLE_COMMITTEE
        )
        rooms = Room.objects.filter(conference=conference).order_by('name')

        if not is_committee_or_admin and config.agenda_status != AgendaStatus.PUBLICADA:
            return Response({
                'config': ConferenceScheduleConfigSerializer(config).data,
                'rooms': RoomSerializer(rooms.filter(is_active=True), many=True).data,
                'sessions': [],
                'eligible_articles': [],
                'total_eligible_count': 0,
            })

        sessions = (
            AgendaSession.objects
            .select_related('room')
            .prefetch_related('slots__article__author', 'slots__article__coauthors')
            .filter(conference=conference)
            .order_by('date', 'start_time', 'room__name')
        )

        eligible_data = []
        total_eligible_count = 0
        if is_committee_or_admin:
            base_eligible_qs = Article.objects.filter(
                conference=conference,
                is_active=True,
                status__in=ELIGIBLE_AGENDA_STATUSES,
            )
            total_eligible_count = base_eligible_qs.count()
            eligible_qs = (
                base_eligible_qs
                .select_related('author')
                .prefetch_related('coauthors', 'versions', 'reviews__evaluator')
                .filter(agenda_slot__isnull=True)
                .order_by('thematic_line', '-created_at')
            )
            eligible_data = ArticleSerializer(
                eligible_qs, many=True, context={'request': request}
            ).data

        return Response({
            'config': ConferenceScheduleConfigSerializer(config).data,
            'rooms': RoomSerializer(rooms, many=True).data,
            'sessions': AgendaSessionSerializer(sessions, many=True, context={'request': request}).data,
            'eligible_articles': eligible_data,
            'total_eligible_count': total_eligible_count,
        })

    @action(detail=False, methods=['get'], url_path='eligible-articles')
    def eligible_articles(self, request):
        conference = resolve_request_conference(request)
        qs = (
            Article.objects
            .select_related('author')
            .prefetch_related('coauthors', 'versions', 'reviews__evaluator')
            .filter(
                conference=conference,
                is_active=True,
                status__in=ELIGIBLE_AGENDA_STATUSES,
                agenda_slot__isnull=True,
            )
            .order_by('thematic_line', '-created_at')
        )
        return Response(ArticleSerializer(qs, many=True, context={'request': request}).data)

    @action(detail=False, methods=['post'], url_path='auto-generate')
    def auto_generate(self, request):
        conference = resolve_request_conference(request)
        success, message, details = auto_generate_agenda(conference=conference)
        if not success:
            return Response({'error': message}, status=status.HTTP_400_BAD_REQUEST)
        return Response({
            'message': message,
            'details': details,
        }, status=status.HTTP_200_OK)

    @action(detail=False, methods=['post'], url_path='publish')
    def publish(self, request):
        conference = resolve_request_conference(request)
        success, message, details = publish_conference_agenda(conference=conference)
        if not success:
            return Response({'error': message}, status=status.HTTP_400_BAD_REQUEST)
        return Response({
            'message': message,
            'details': details,
        }, status=status.HTTP_200_OK)


class DashboardSummaryView(APIView):
    """
    GET /api/v1/dashboard/summary/
    Retorna indicadores (KPIs), datos de gráficos y fechas límite filtrados
    en el servidor según el rol activo y la edición de conferencia seleccionada.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        requested_role = (
            request.query_params.get('role')
            or request.query_params.get('active_role')
            or request.headers.get('X-Active-Role')
        )
        conference = resolve_request_conference(request)
        summary = build_dashboard_summary(
            request.user,
            requested_role=requested_role,
            conference=conference,
        )
        return Response(summary, status=status.HTTP_200_OK)


class NotificationViewSet(viewsets.GenericViewSet):
    """Notificaciones internas (In-App) filtradas por usuario destinatario y rol activo."""
    serializer_class = NotificationSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return (
            Notification.objects
            .select_related('article')
            .filter(recipient=self.request.user)
            .order_by('-created_at')
        )

    def list(self, request):
        active_role = resolve_request_active_role(request)
        base_qs = self.get_queryset().filter(target_role=active_role)
        unread_count = base_qs.filter(is_read=False).count()
        recent_items = base_qs[:20]
        serializer = self.get_serializer(recent_items, many=True)
        return Response({
            'results': serializer.data,
            'unread_count': unread_count,
            'active_role': active_role,
        })

    @action(detail=True, methods=['patch'], url_path='read')
    def mark_read(self, request, pk=None):
        notification = self.get_object()
        if not notification.is_read:
            notification.is_read = True
            notification.save(update_fields=['is_read'])
        active_role = resolve_request_active_role(request)
        unread_count = (
            Notification.objects
            .filter(recipient=request.user, target_role=active_role, is_read=False)
            .count()
        )
        data = self.get_serializer(notification).data
        data['unread_count'] = unread_count
        return Response(data, status=status.HTTP_200_OK)

    @action(detail=False, methods=['post'], url_path='mark-all-read')
    def mark_all_read(self, request):
        active_role = resolve_request_active_role(request)
        updated = (
            Notification.objects
            .filter(recipient=request.user, target_role=active_role, is_read=False)
            .update(is_read=True)
        )
        return Response({
            'marked_read': updated,
            'unread_count': 0,
            'active_role': active_role,
        }, status=status.HTTP_200_OK)

    def destroy(self, request, pk=None):
        notification = self.get_object()
        notification.delete()
        active_role = resolve_request_active_role(request)
        unread_count = (
            Notification.objects
            .filter(recipient=request.user, target_role=active_role, is_read=False)
            .count()
        )
        return Response({
            'deleted': True,
            'unread_count': unread_count,
            'active_role': active_role,
        }, status=status.HTTP_200_OK)

    @action(detail=False, methods=['delete'], url_path='clear')
    def clear_all(self, request):
        active_role = resolve_request_active_role(request)
        deleted_count, _ = (
            Notification.objects
            .filter(recipient=request.user, target_role=active_role)
            .delete()
        )
        return Response({
            'deleted_count': deleted_count,
            'unread_count': 0,
            'active_role': active_role,
        }, status=status.HTTP_200_OK)
