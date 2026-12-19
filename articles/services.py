import random
import threading
from datetime import datetime, date, time, timedelta
from django.conf import settings
from django.core.mail import EmailMessage, get_connection, send_mail
from django.utils import timezone
from django.contrib.auth import get_user_model
from django.db import transaction, DatabaseError
from django.db.models import Count, Q
from users.permissions import (
    ACTIVE_ROLE_ADMIN,
    ACTIVE_ROLE_COMMITTEE,
    ADMIN_ROLE_ALIASES,
    resolve_active_role,
)
from users.serializers import resolve_user_avatar_url
from .models import (
    Conference, Article, ArticleStatus, ThematicLine, ArticleReview, ConferenceDeadline,
    ConferenceScheduleConfig, Room, AgendaSession, AgendaSlot, AgendaStatus,
    Notification, NotificationTargetRole, NotificationType,
)

User = get_user_model()

COMMITTEE_ROLE_NAMES = ['Miembro Comité Científico', 'Miembro del Comité Científico']


def get_default_conference():
    """Retorna la edición de conferencia activa por defecto (crea SciConf 2026 si no existe)."""
    return Conference.get_default()


def resolve_request_conference(request):
    """
    Resuelve la edición de conferencia activa para la petición a partir de:
    1. Query param `?conference=<id>` o `?conference_id=<id>`
    2. Header `X-Conference-Id`
    3. Edición activa por defecto (`Conference.get_default()`)
    """
    if request is not None:
        query_params = getattr(request, 'query_params', None) or getattr(request, 'GET', {})
        headers = getattr(request, 'headers', {})
        raw_id = (
            query_params.get('conference')
            or query_params.get('conference_id')
            or headers.get('X-Conference-Id')
        )
        if raw_id:
            try:
                conf = Conference.objects.filter(id=int(raw_id)).first()
                if conf:
                    return conf
            except (TypeError, ValueError):
                pass
    return get_default_conference()


def get_conference_deadlines(conference=None):
    """Obtiene la configuración de fechas límite activa para una edición de conferencia."""
    conf = conference or get_default_conference()
    return ConferenceDeadline.objects.filter(conference=conf).first()


def can_submit_or_edit_initial_version(conference=None):
    """Valida si aún está abierto el periodo de postulaciones iniciales."""
    deadline = get_conference_deadlines(conference)
    if not deadline:
        return True  # Si no se han definido fechas, se permite
    return timezone.now() <= deadline.submissions_deadline


def can_submit_evaluation(conference=None):
    """Valida si aún está abierto el periodo de evaluaciones de jurados."""
    deadline = get_conference_deadlines(conference)
    if not deadline or not deadline.reviews_deadline:
        return True
    return timezone.now() <= deadline.reviews_deadline


def can_submit_corrections(conference=None):
    """Valida si aún está abierto el periodo de entrega de correcciones."""
    deadline = get_conference_deadlines(conference)
    if not deadline:
        return True
    return timezone.now() <= deadline.corrections_deadline


def can_submit_final_version(conference=None):
    """Valida si aún está abierto el periodo de entrega final con copyright."""
    deadline = get_conference_deadlines(conference)
    if not deadline:
        return True
    return timezone.now() <= deadline.final_deadline

def _get_article_conflict_emails(article):
    return {
        c.email.strip().lower()
        for c in article.coauthors.all()
        if c.email
    }


def assign_evaluators_to_article(article, evaluator_ids=None):
    """
    Asigna jurados (miembros del comité científico) a un artículo respetando:
    1. Exactamente 3 jurados (o limpiar pendientes).
    2. Máximo 3 artículos asignados por jurado.
    3. Sin conflicto de interés (no autor ni coautor del artículo).
    4. Preservación de jurados que ya enviaron su evaluación en reasignaciones.
    """
    existing_reviews = list(article.reviews.all())
    existing_ids = {r.evaluator_id for r in existing_reviews}
    evaluated_ids = {r.evaluator_id for r in existing_reviews if r.is_approved is not None}
    coauthor_emails = _get_article_conflict_emails(article)
    newly_assigned_users = []

    article_conf = article.conference or get_default_conference()
    active_conf_review_q = Q(
        article_reviews__article__is_active=True,
        article_reviews__article__conference=article_conf,
    )

    if evaluator_ids is None:
        if len(existing_ids) >= 3:
            return False, "El artículo ya tiene 3 evaluadores asignados."
        slots_needed = 3 - len(existing_ids)
        eligible_qs = (
            User.objects.filter(
                roles__name__in=COMMITTEE_ROLE_NAMES,
                is_active=True,
            )
            .exclude(id=article.author_id)
            .exclude(id__in=existing_ids)
            .annotate(
                thematic_reviews_count=Count(
                    'article_reviews',
                    filter=Q(
                        article_reviews__article__is_active=True,
                        article_reviews__article__thematic_line=article.thematic_line,
                    ),
                    distinct=True,
                ),
                total_assigned_count=Count('article_reviews', filter=active_conf_review_q, distinct=True),
            )
            .distinct()
        )
        eligible_members = [
            m for m in eligible_qs
            if (m.email or '').strip().lower() not in coauthor_emails and m.total_assigned_count < 3
        ]
        if len(eligible_members) < slots_needed:
            return (
                False,
                f"No hay suficientes jurados elegibles sin conflicto de interés y con cupo disponible (< 3 asignados). Disponibles: {len(eligible_members)}.",
            )
        # Priorizar experticia temática declarada, luego historial en la temática y finalmente selección aleatoria
        def _has_expertise(member):
            lines = getattr(member, 'expertise_lines', None) or []
            return article.thematic_line in lines

        declared_experts = [m for m in eligible_members if _has_expertise(m)]
        thematic_matches = [
            m for m in eligible_members
            if not _has_expertise(m) and m.thematic_reviews_count > 0
        ]
        other_eligible = [
            m for m in eligible_members
            if not _has_expertise(m) and m.thematic_reviews_count == 0
        ]
        selected_new = []
        for pool in (declared_experts, thematic_matches, other_eligible):
            remaining = slots_needed - len(selected_new)
            if remaining <= 0:
                break
            if len(pool) >= remaining:
                selected_new.extend(random.sample(pool, remaining))
            else:
                selected_new.extend(pool)
        target_ids = list(existing_ids) + [m.id for m in selected_new]
        newly_assigned_users = selected_new
    else:
        try:
            unique_ids = list(dict.fromkeys(int(eid) for eid in evaluator_ids))
        except (TypeError, ValueError):
            return False, "Los identificadores de evaluadores no son válidos."

        if not evaluated_ids.issubset(set(unique_ids)):
            return False, "No puedes quitar jurados que ya enviaron su evaluación."

        is_clearing_pending = set(unique_ids) == evaluated_ids
        if not is_clearing_pending and len(unique_ids) != 3:
            return False, "Debes seleccionar exactamente 3 jurados o limpiar los jurados pendientes."

        if article.author_id in unique_ids:
            return False, "Conflicto de interés: el autor del artículo no puede ser asignado como jurado."

        new_ids_set = {uid for uid in unique_ids if uid not in existing_ids}
        selected_users = list(
            User.objects.filter(
                id__in=unique_ids,
                roles__name__in=COMMITTEE_ROLE_NAMES,
                is_active=True,
            )
            .annotate(total_assigned_count=Count('article_reviews', filter=active_conf_review_q, distinct=True))
            .distinct()
        )
        if len(selected_users) != len(unique_ids):
            return False, "Todos los jurados seleccionados deben ser miembros activos del comité científico."

        for member in selected_users:
            if (member.email or '').strip().lower() in coauthor_emails:
                return False, f"Conflicto de interés: {member.get_full_name() or member.username} es coautor del artículo."
            if member.id in new_ids_set and member.total_assigned_count >= 3:
                return False, f"Cupo lleno: {member.get_full_name() or member.username} ya tiene 3 artículos asignados."

        target_ids = unique_ids
        newly_assigned_users = [m for m in selected_users if m.id in new_ids_set]

    newly_assigned_ids = [uid for uid in target_ids if uid not in existing_ids]
    pending_to_remove_ids = (existing_ids - evaluated_ids) - set(target_ids)

    with transaction.atomic():
        if pending_to_remove_ids:
            ArticleReview.objects.filter(
                article=article,
                is_approved__isnull=True,
                evaluator_id__in=pending_to_remove_ids,
            ).delete()
        if newly_assigned_ids:
            ArticleReview.objects.bulk_create([
                ArticleReview(article=article, evaluator_id=uid)
                for uid in newly_assigned_ids
            ])

        if len(target_ids) == 0:
            if article.status == ArticleStatus.EN_REVISION:
                article.status = ArticleStatus.POSTULADO
                article.save(update_fields=['status'])
        elif article.status == ArticleStatus.POSTULADO:
            article.status = ArticleStatus.EN_REVISION
            article.save(update_fields=['status'])

    if hasattr(article, '_prefetched_objects_cache'):
        article._prefetched_objects_cache.pop('reviews', None)

    if newly_assigned_ids:
        _notify_assigned_evaluators(article, newly_assigned_ids, evaluators=newly_assigned_users)

    if len(target_ids) == len(evaluated_ids) and len(target_ids) < 3:
        return True, f"Se limpiaron los jurados pendientes del artículo '{article.title}'."
    return True, f"Se asignaron {len(target_ids)} jurado(s) exitosamente al artículo '{article.title}'."


def _format_deadline_local(dt):
    if not dt:
        return None
    local_dt = timezone.localtime(dt) if timezone.is_aware(dt) else dt
    return local_dt.strftime('%d/%m/%Y %H:%M')


def create_notifications(recipients, target_role, notif_type, title, message, article=None):
    """Crea notificaciones internas deduplicadas por destinatario."""
    seen_ids = set()
    to_create = []
    for rec in recipients or []:
        if rec is None:
            continue
        rec_id = rec.id if hasattr(rec, 'id') else int(rec)
        if rec_id in seen_ids:
            continue
        seen_ids.add(rec_id)
        to_create.append(
            Notification(
                recipient_id=rec_id,
                target_role=target_role,
                article=article,
                type=notif_type,
                title=title[:160],
                message=message,
            )
        )
    if to_create:
        Notification.objects.bulk_create(to_create)
    return len(to_create)


def _get_admin_users():
    return list(
        User.objects.filter(
            roles__name__in=ADMIN_ROLE_ALIASES,
            is_active=True,
        ).distinct()
    )


def _get_article_author_users(article):
    """Retorna el autor principal y coautores que tengan cuenta activa registrada."""
    users = []
    if article.author_id:
        users.append(article.author)
    coauthor_emails = [
        c.email.strip()
        for c in article.coauthors.all()
        if c.email and c.email.strip()
    ]
    if coauthor_emails:
        email_q = Q()
        for email in coauthor_emails:
            email_q |= Q(email__iexact=email)
        users.extend(User.objects.filter(email_q, is_active=True))
    return users


def notify_admins_article_submitted(article):
    """Notifica a los administradores cuando se postula un nuevo artículo."""
    author_name = article.author.get_full_name() or article.author.username
    create_notifications(
        recipients=_get_admin_users(),
        target_role=NotificationTargetRole.ADMIN,
        notif_type=NotificationType.ARTICLE_SUBMITTED,
        title='Nuevo artículo postulado',
        message=f'{author_name} postuló el artículo "{article.title}" ({article.thematic_line}).',
        article=article,
    )


def notify_evaluators_corrected_version(article):
    """Notifica a los jurados asignados cuando el autor sube la versión corregida."""
    evaluators = [
        r.evaluator
        for r in article.reviews.select_related('evaluator').all()
        if r.evaluator and r.evaluator.is_active
    ]
    if not evaluators:
        return
    create_notifications(
        recipients=evaluators,
        target_role=NotificationTargetRole.COMMITTEE,
        notif_type=NotificationType.VERSION_UPDATED,
        title='Nueva versión corregida disponible',
        message=(
            f'El autor subió la versión corregida de "{article.title}" '
            f'para segunda revisión y aval de presentación.'
        ),
        article=article,
    )


def _send_email_batch(messages):
    """Envía un lote de correos reutilizando una conexión; asíncrono en SMTP y síncrono en tests."""
    if not messages:
        return

    def _send():
        try:
            conn = get_connection(fail_silently=True)
            conn.send_messages(messages)
        except Exception:
            pass

    backend_name = (getattr(settings, 'EMAIL_BACKEND', '') or '').lower()
    if 'smtp' in backend_name:
        threading.Thread(target=_send, daemon=True).start()
    else:
        _send()


def _send_article_decision_emails(article, subject, body):
    """Envía correo de decisión sobre un artículo al autor principal y coautores."""
    recipients = _collect_article_recipients(article)
    if not recipients:
        return 0
    messages = [
        EmailMessage(
            subject=subject,
            body=body,
            from_email=None,
            to=[email],
        )
        for email in recipients
    ]
    _send_email_batch(messages)
    return len(messages)


def notify_on_evaluation_submitted(review, previous_status):
    """
    Crea notificaciones In-App y envía correo en decisiones definitivas al registrar una evaluación:
    - Autor (y coautores): artículo calificado, aceptado (requiere correcciones) o rechazado.
    - Administradores: si todos los jurados asignados ya completaron su evaluación.
    """
    article = review.article
    author_users = _get_article_author_users(article)
    deadline = get_conference_deadlines(getattr(article, 'conference', None))

    if article.status == ArticleStatus.ACEPTADO and previous_status != ArticleStatus.ACEPTADO:
        notif_type = NotificationType.CORRECTIONS_REQUIRED
        title = 'Artículo aceptado · Requiere correcciones'
        message = (
            f'Tu artículo "{article.title}" fue aceptado por el comité y requiere '
            f'subir la versión corregida para optar al aval de presentación.'
        )
        corr_fmt = _format_deadline_local(deadline.corrections_deadline) if deadline else None
        deadline_line = f"  • Fecha límite de correcciones: {corr_fmt}\n" if corr_fmt else ""
        _send_article_decision_emails(
            article,
            subject=f'Decisión SciConf · Artículo ACEPTADO: {article.title}',
            body=(
                f"Estimado(a) autor(a),\n\n"
                f"Nos complace informarte que tu artículo ha sido ACEPTADO para la conferencia SciConf:\n\n"
                f"  • Título: {article.title}\n"
                f"  • Línea temática: {article.thematic_line}\n"
                f"  • Estado actual: ACEPTADO\n"
                f"{deadline_line}\n"
                f"Ingresa al módulo 'Versiones y revisiones' en SciConf para consultar la retroalimentación "
                f"anónima de los evaluadores y subir tu versión corregida para presentación.\n"
            ),
        )
    elif article.status == ArticleStatus.RECHAZADO and previous_status != ArticleStatus.RECHAZADO:
        notif_type = NotificationType.ARTICLE_GRADED
        title = 'Dictamen final registrado'
        message = (
            f'Tu artículo "{article.title}" completó su evaluación con dictamen de No aprobado. '
            f'Consulta la retroalimentación en Versiones y revisiones.'
        )
        _send_article_decision_emails(
            article,
            subject=f'Decisión SciConf · Resultado de evaluación: {article.title}',
            body=(
                f"Estimado(a) autor(a),\n\n"
                f"Te informamos que el proceso de evaluación de tu artículo ha finalizado:\n\n"
                f"  • Título: {article.title}\n"
                f"  • Línea temática: {article.thematic_line}\n"
                f"  • Dictamen: RECHAZADO (No aprobado para esta edición)\n\n"
                f"Puedes consultar los comentarios anónimos de retroalimentación ingresando al módulo "
                f"'Versiones y revisiones' en SciConf.\n"
            ),
        )
    else:
        notif_type = NotificationType.ARTICLE_GRADED
        title = 'Artículo calificado por un jurado'
        message = (
            f'Un jurado registró su evaluación y calificación de rúbrica para "{article.title}".'
        )

    create_notifications(
        recipients=author_users,
        target_role=NotificationTargetRole.AUTHOR,
        notif_type=notif_type,
        title=title,
        message=message,
        article=article,
    )

    if article.reviews.exists() and not article.reviews.filter(is_approved__isnull=True).exists():
        create_notifications(
            recipients=_get_admin_users(),
            target_role=NotificationTargetRole.ADMIN,
            notif_type=NotificationType.REVIEWS_COMPLETED,
            title='Evaluaciones completadas',
            message=f'Todos los jurados asignados completaron su evaluación para "{article.title}".',
            article=article,
        )


def notify_on_presentation_endorsement(review, approved, previous_status):
    """Notifica al autor (y coautores) In-App y por correo sobre el resultado del aval de presentación."""
    article = review.article
    author_users = _get_article_author_users(article)
    deadline = get_conference_deadlines(getattr(article, 'conference', None))

    if not approved:
        notif_type = NotificationType.CORRECTIONS_REQUIRED
        title = 'Correcciones requeridas en tu ponencia'
        message = (
            f'Un jurado indicó que la versión corregida de "{article.title}" '
            f'requiere ajustes adicionales antes del aval de presentación.'
        )
        _send_article_decision_emails(
            article,
            subject=f'Actualización SciConf · Ajustes requeridos en versión corregida: {article.title}',
            body=(
                f"Estimado(a) autor(a),\n\n"
                f"Uno de los evaluadores indicó que la versión corregida de tu artículo '{article.title}' "
                f"aún requiere ajustes para otorgar el aval de presentación.\n\n"
                f"Ingresa al módulo 'Versiones y revisiones' en SciConf para revisar el estado de tu artículo.\n"
            ),
        )
    elif (
        article.status == ArticleStatus.CON_AVAL_PRESENTACION
        and previous_status != ArticleStatus.CON_AVAL_PRESENTACION
    ):
        notif_type = NotificationType.ARTICLE_APPROVED
        title = 'Aval para presentación otorgado'
        message = (
            f'Tu artículo "{article.title}" recibió el aval para presentación en la conferencia.'
        )
        final_fmt = _format_deadline_local(deadline.final_deadline) if deadline else None
        deadline_line = f"  • Fecha límite versión final y copyright: {final_fmt}\n" if final_fmt else ""
        _send_article_decision_emails(
            article,
            subject=f'Decisión SciConf · CON AVAL PARA PRESENTACIÓN: {article.title}',
            body=(
                f"Estimado(a) autor(a),\n\n"
                f"Tu artículo ha recibido el AVAL PARA PRESENTACIÓN en la conferencia SciConf:\n\n"
                f"  • Título: {article.title}\n"
                f"  • Línea temática: {article.thematic_line}\n"
                f"  • Estado actual: CON AVAL PARA PRESENTACIÓN\n"
                f"{deadline_line}\n"
                f"Tu ponencia ya es elegible para ser programada en la agenda oficial. Posteriormente podrás "
                f"subir la versión final junto con el documento firmado de cesión de copyright.\n"
            ),
        )
    else:
        notif_type = NotificationType.ARTICLE_GRADED
        title = 'Aval parcial de presentación'
        message = (
            f'Un jurado registró su voto favorable de aval para presentación en "{article.title}".'
        )

    create_notifications(
        recipients=author_users,
        target_role=NotificationTargetRole.AUTHOR,
        notif_type=notif_type,
        title=title,
        message=message,
        article=article,
    )


def notify_on_publication_endorsement(review):
    """Notifica al autor (y coautores) In-App y por correo cuando el artículo recibe el aval de publicación."""
    article = review.article
    create_notifications(
        recipients=_get_article_author_users(article),
        target_role=NotificationTargetRole.AUTHOR,
        notif_type=NotificationType.ARTICLE_APPROVED,
        title='Aval para publicación otorgado',
        message=f'Tu artículo "{article.title}" recibió el aval final para publicación.',
        article=article,
    )
    _send_article_decision_emails(
        article,
        subject=f'Decisión SciConf · CON AVAL PARA PUBLICACIÓN: {article.title}',
        body=(
            f"Estimado(a) autor(a),\n\n"
            f"¡Felicitaciones! Tu artículo ha recibido el AVAL FINAL PARA PUBLICACIÓN en SciConf:\n\n"
            f"  • Título: {article.title}\n"
            f"  • Línea temática: {article.thematic_line}\n"
            f"  • Estado actual: CON AVAL PARA PUBLICACIÓN\n\n"
            f"Tu versión final y el documento de cesión de copyright han sido validados exitosamente.\n"
        ),
    )


def _notify_assigned_evaluators(article, evaluator_ids, evaluators=None):
    """
    Crea notificaciones In-App y envía un correo de notificación a cada evaluador recién
    asignado reutilizando una única conexión SMTP en segundo plano cuando el backend es SMTP.
    """
    deadline = get_conference_deadlines(getattr(article, 'conference', None))
    deadline_fmt = _format_deadline_local(deadline.reviews_deadline) if deadline else None
    deadline_line = (
        f"Fecha límite de revisión: {deadline_fmt}\n"
        if deadline_fmt
        else ""
    )
    all_members = (
        list(evaluators)
        if evaluators is not None
        else list(User.objects.filter(id__in=evaluator_ids))
    )
    if not all_members:
        return

    in_app_msg = f'Se te asignó la revisión del artículo "{article.title}".'
    if deadline_fmt:
        in_app_msg += f' Fecha límite: {deadline_fmt}.'
    create_notifications(
        recipients=all_members,
        target_role=NotificationTargetRole.COMMITTEE,
        notif_type=NotificationType.REVIEW_ASSIGNED,
        title='Nueva revisión asignada',
        message=in_app_msg,
        article=article,
    )

    members = [m for m in all_members if m.email]
    if not members:
        return

    subject = f'Nueva asignación de evaluación en SciConf: {article.title}'
    messages = [
        EmailMessage(
            subject=subject,
            body=(
                f"Hola {member.first_name or member.username},\n\n"
                f"Has sido asignado como jurado evaluador del siguiente artículo en SciConf:\n\n"
                f"  • Título: {article.title}\n"
                f"  • Línea temática: {article.thematic_line}\n"
                f"{deadline_line}\n"
                f"Ingresa a SciConf en el módulo 'Versiones y revisiones' para revisar el PDF inicial y registrar tu evaluación.\n"
            ),
            from_email=None,
            to=[member.email],
        )
        for member in members
    ]

    def _send_batch():
        try:
            conn = get_connection(fail_silently=True)
            conn.send_messages(messages)
        except Exception:
            pass

    backend_name = (getattr(settings, 'EMAIL_BACKEND', '') or '').lower()
    if 'smtp' in backend_name:
        threading.Thread(target=_send_batch, daemon=True).start()
    else:
        _send_batch()


# ---------------------------------------------------------------------------
# HU-31: Recordatorios a los evaluadores con evaluaciones pendientes
# ---------------------------------------------------------------------------

def get_pending_reviews(conference=None):
    """
    Evaluaciones asignadas que el jurado todavía no ha entregado en la edición indicada.
    Una evaluación está pendiente si aún no tiene decisión (is_approved) ni
    fecha de evaluación (reviewed_at). Se ignoran artículos deshabilitados y
    jurados inactivos o sin correo.
    """
    conf = conference or get_default_conference()
    return (
        ArticleReview.objects
        .filter(
            is_approved__isnull=True,
            reviewed_at__isnull=True,
            article__is_active=True,
            article__conference=conf,
            evaluator__is_active=True,
        )
        .exclude(evaluator__email__isnull=True)
        .exclude(evaluator__email='')
        .select_related('article', 'evaluator')
        .order_by('evaluator__id', 'article__title')
    )


def group_pending_reviews_by_evaluator(conference=None):
    """Agrupa las evaluaciones pendientes por jurado: [{evaluator, articles}]."""
    grouped = {}
    for review in get_pending_reviews(conference=conference):
        entry = grouped.setdefault(review.evaluator_id, {
            'evaluator': review.evaluator,
            'articles': [],
        })
        entry['articles'].append(review.article)
    return list(grouped.values())


def can_send_review_reminders(conference=None):
    """
    Los recordatorios solo tienen sentido ANTES de la fecha límite de revisión.
    Devuelve (permitido, mensaje).
    """
    deadline = get_conference_deadlines(conference)
    if deadline and deadline.reviews_deadline and timezone.now() > deadline.reviews_deadline:
        return False, 'La fecha límite de revisiones ya pasó; no se pueden enviar recordatorios.'
    return True, ''


def send_review_reminders(evaluator_ids=None, conference=None):
    """
    Envía UN correo por jurado con la lista de sus artículos pendientes.
    Si se especifica `evaluator_ids`, notifica únicamente a esos jurados.
    No se envía nada a quienes ya entregaron todas sus evaluaciones.
    Devuelve un resumen: {'sent': n, 'failed': [...], 'evaluators': [...], 'pending_reviews': n}.
    """
    deadline = get_conference_deadlines(conference)
    deadline_fmt = _format_deadline_local(deadline.reviews_deadline) if deadline else None
    deadline_line = (
        f"Fecha límite de revisión: {deadline_fmt}\n\n"
        if deadline_fmt
        else ""
    )

    entries = group_pending_reviews_by_evaluator(conference=conference)
    if evaluator_ids is not None:
        target_ids = set(evaluator_ids)
        entries = [entry for entry in entries if entry['evaluator'].id in target_ids]

    summary = {'sent': 0, 'failed': [], 'evaluators': [], 'pending_reviews': 0}
    for entry in entries:
        member = entry['evaluator']
        articles = entry['articles']
        summary['pending_reviews'] += len(articles)

        if len(articles) == 1:
            notif_msg = f'Tienes pendiente evaluar el artículo "{articles[0].title}".'
        else:
            notif_msg = f'Tienes {len(articles)} evaluaciones pendientes por entregar.'
        if deadline_fmt:
            notif_msg += f' Fecha límite: {deadline_fmt}.'
        create_notifications(
            recipients=[member],
            target_role=NotificationTargetRole.COMMITTEE,
            notif_type=NotificationType.REVIEW_REMINDER,
            title='Recordatorio de evaluación pendiente',
            message=notif_msg,
            article=articles[0] if len(articles) == 1 else None,
        )

        article_lines = "".join(
            f"  • {article.title} ({article.thematic_line})\n" for article in articles
        )
        try:
            sent = send_mail(
                subject=f'Recordatorio SciConf: tienes {len(articles)} evaluación(es) pendiente(s)',
                message=(
                    f"Hola {member.first_name or member.username},\n\n"
                    f"Te recordamos que tienes evaluaciones pendientes en SciConf:\n\n"
                    f"{article_lines}\n"
                    f"{deadline_line}"
                    f"Ingresa a SciConf en el módulo 'Versiones y revisiones' para registrar tu evaluación.\n"
                ),
                from_email=None,
                recipient_list=[member.email],
                fail_silently=False,
            )
        except Exception:
            sent = 0
        name = member.get_full_name() or member.username
        if sent:
            summary['sent'] += 1
            summary['evaluators'].append({
                'id': member.id,
                'name': name,
                'email': member.email,
                'pending': len(articles),
            })
        else:
            summary['failed'].append({'id': member.id, 'name': name, 'email': member.email})
    return summary


def suggest_evaluators_for_article(article, current_user=None, request=None):
    """
    Retorna los miembros activos del comité científico con su carga actual (X / 3),
    afinidad temática, conflicto de interés (autor/coautor) y estado de evaluación.
    """
    coauthor_emails = _get_article_conflict_emails(article)
    assigned_ids = list(article.reviews.values_list('evaluator_id', flat=True))
    evaluated_ids = list(
        article.reviews.filter(is_approved__isnull=False).values_list('evaluator_id', flat=True)
    )

    article_conf = article.conference or get_default_conference()
    candidates_qs = (
        User.objects.filter(
            roles__name__in=COMMITTEE_ROLE_NAMES,
            is_active=True,
        )
        .annotate(
            thematic_reviews_count=Count(
                'article_reviews',
                filter=Q(
                    article_reviews__article__is_active=True,
                    article_reviews__article__thematic_line=article.thematic_line,
                ),
                distinct=True,
            ),
            total_assigned_count=Count(
                'article_reviews',
                filter=Q(
                    article_reviews__article__is_active=True,
                    article_reviews__article__conference=article_conf,
                ),
                distinct=True,
            ),
        )
        .distinct()
    )

    candidates = []
    for member in candidates_qs:
        is_assigned = member.id in assigned_ids
        has_conflict = (member.id == article.author_id) or (
            (member.email or '').strip().lower() in coauthor_emails
        )
        is_full = (member.total_assigned_count >= 3) and not is_assigned
        member_expertise = getattr(member, 'expertise_lines', None) or []
        has_thematic_expertise = article.thematic_line in member_expertise
        candidates.append({
            'id': member.id,
            'username': member.username,
            'full_name': member.get_full_name() or member.username,
            'email': member.email,
            'avatar': resolve_user_avatar_url(getattr(member, 'avatar', None), request=request),
            'expertise_lines': member_expertise,
            'has_thematic_expertise': has_thematic_expertise,
            'thematic_reviews_count': member.thematic_reviews_count,
            'total_assigned_count': member.total_assigned_count,
            'is_current_user': bool(current_user and member.id == current_user.id),
            'has_conflict': has_conflict,
            'is_full': is_full,
            'has_evaluated': member.id in evaluated_ids,
        })

    # Priorizar elegibles (sin conflicto ni cupo lleno), luego experticia declarada, historial temático y menor carga
    candidates.sort(
        key=lambda c: (
            c['has_conflict'] or c['is_full'],
            not c['has_thematic_expertise'],
            -c['thematic_reviews_count'],
            c['total_assigned_count'],
            c['full_name'].lower(),
        )
    )

    eligible_new_ids = [
        c['id'] for c in candidates
        if not c['has_conflict'] and not c['is_full'] and c['id'] not in evaluated_ids
    ]
    slots_needed = max(0, 3 - len(evaluated_ids))
    suggested_ids = evaluated_ids + eligible_new_ids[:slots_needed]
    if len(suggested_ids) < 3:
        suggested_ids = []

    return {
        'thematic_line': article.thematic_line,
        'suggested_ids': suggested_ids,
        'assigned_ids': assigned_ids,
        'evaluated_ids': evaluated_ids,
        'candidates': candidates,
    }

def assign_evaluators_to_all_submitted(conference=None):
    """
    Asigna 3 jurados a todos los artículos en estado POSTULADO y activos de la edición.
    Útil para ejecutar al cierre de la fecha límite de postulaciones.
    """
    conf = conference or get_default_conference()
    articles = Article.objects.filter(
        conference=conf,
        status=ArticleStatus.POSTULADO,
        is_active=True
    )
    results = {
        'total': articles.count(),
        'assigned': 0,
        'errors': []
    }
    for art in articles:
        success, msg = assign_evaluators_to_article(art)
        if success:
            results['assigned'] += 1
        else:
            results['errors'].append({'article_id': art.id, 'title': art.title, 'error': msg})
    return results

def check_and_update_review_decision(article):
    """
    Evalúa las revisiones de los jurados:
    - Según elicitación, se requieren las 3 evaluaciones completas antes de emitir el dictamen final.
    - Una vez recibidas las 3 evaluaciones:
      * Si 2 o más evaluadores aprueban (is_approved=True) -> ACEPTADO.
      * Si 2 o más evaluadores rechazan (is_approved=False) -> RECHAZADO.
    """
    total_assigned = article.reviews.count()
    reviews = article.reviews.filter(is_approved__isnull=False)
    completed_count = reviews.count()

    if total_assigned >= 3 and completed_count < total_assigned:
        return (
            False,
            f"Evaluación registrada ({completed_count} de {total_assigned}). "
            f"Se requieren las {total_assigned} evaluaciones completas para emitir la decisión final."
        )

    approved_count = reviews.filter(is_approved=True).count()
    rejected_count = reviews.filter(is_approved=False).count()
    if approved_count >= 2:
        article.status = ArticleStatus.ACEPTADO
        article.save(update_fields=['status'])
        return True, "Artículo ACEPTADO por mayoría de votos."
    elif rejected_count >= 2:
        article.status = ArticleStatus.RECHAZADO
        article.save(update_fields=['status'])
        return True, "Artículo RECHAZADO por mayoría de votos."
    return False, f"Aún no hay decisión definitiva ({approved_count} votos a favor, {rejected_count} en contra)."

def check_and_update_endorsements(article):
    """
    Verifica los avales de los jurados asignados para presentación o publicación:
    - Si todos (o la mayoría) otorgan aval de corrección -> CON_AVAL_PRESENTACION.
    - Si todos (o la mayoría) otorgan aval final -> CON_AVAL_PUBLICACION.
    """
    reviews = article.reviews.all()
    if not reviews.exists():
        return False, "No hay evaluadores asignados."
    total_reviews = reviews.count()

    # Verificar aval para presentación
    if article.status == ArticleStatus.CORRECCION_ENTREGADA:
        pres_endorsements = reviews.filter(presentation_endorsement=True).count()

        # Requiere al menos mayoría (2 de 3)
        if pres_endorsements >= 2:
            article.status = ArticleStatus.CON_AVAL_PRESENTACION
            article.save(update_fields=['status'])
            return True, "Artículo cuenta con aval para presentación."
        
    # Verificar aval para publicación (basta 1 miembro del Comité Científico)
    elif article.status == ArticleStatus.FINAL_ENTREGADO:
        pub_endorsements = reviews.filter(publication_endorsement=True).count()
        if pub_endorsements >= 1:
            article.status = ArticleStatus.CON_AVAL_PUBLICACION
            article.save(update_fields=['status'])
            return True, "Artículo cuenta con aval para publicación."
    return False, "Aún no se alcanzan los avales necesarios."


# =====================================================================
# MÓDULO DE AGENDA DE LA CONFERENCIA
# =====================================================================

ELIGIBLE_AGENDA_STATUSES = [
    ArticleStatus.CON_AVAL_PRESENTACION,
    ArticleStatus.FINAL_ENTREGADO,
    ArticleStatus.CON_AVAL_PUBLICACION,
]


def get_or_create_schedule_config(conference=None):
    """Obtiene o inicializa una configuración por defecto (lunes a viernes próximos) para la edición."""
    conf = conference or get_default_conference()
    config = ConferenceScheduleConfig.objects.filter(conference=conf).first()
    if config:
        return config
    today = timezone.localdate()
    days_until_monday = (7 - today.weekday()) % 7 or 7
    next_monday = today + timedelta(days=days_until_monday)
    next_friday = next_monday + timedelta(days=4)
    return ConferenceScheduleConfig.objects.create(
        conference=conf,
        start_date=next_monday,
        end_date=next_friday,
        daily_start_time=time(8, 0),
        daily_end_time=time(18, 0),
        lunch_start_time=time(12, 0),
        lunch_end_time=time(14, 0),
        presentation_duration_minutes=45,
        agenda_status=AgendaStatus.BORRADOR,
    )


def times_overlap(start_a, end_a, start_b, end_b):
    """Determina si dos intervalos [start_a, end_a) y [start_b, end_b) se cruzan."""
    return start_a < end_b and end_a > start_b


def get_article_participant_tokens(article, presenter_name=''):
    """
    Construye el conjunto de identificadores normalizados (correos y nombres)
    del autor principal, coautores y ponente de un artículo para detectar cruces entre salas.
    """
    tokens = set()
    if article.author_id:
        tokens.add(f"user_id:{article.author_id}")
        author_email = (article.author.email or '').strip().lower()
        if author_email:
            tokens.add(f"email:{author_email}")
        author_full = (article.author.get_full_name() or article.author.username or '').strip().lower()
        if author_full:
            tokens.add(f"name:{author_full}")

    for co in article.coauthors.all():
        co_email = (co.email or '').strip().lower()
        if co_email:
            tokens.add(f"email:{co_email}")
        co_full = f"{co.first_name} {co.last_name}".strip().lower()
        if co_full:
            tokens.add(f"name:{co_full}")

    pres_clean = (presenter_name or '').strip().lower()
    if pres_clean:
        tokens.add(f"name:{pres_clean}")

    return tokens


def validate_session_rules(room, session_date, start_time, end_time, thematic_line=None, instance=None):
    """
    Valida una sesión temática frente a la configuración de la conferencia,
    horario diario, bloque de almuerzo, cruces de sala y coherencia con sus ponencias.
    Retorna (is_valid, error_message).
    """
    if start_time >= end_time:
        return False, "La hora de inicio de la sesión debe ser anterior a la hora de finalización."

    if room and not room.is_active:
        return False, f"La sala '{room.name}' se encuentra inactiva."

    conf = (
        getattr(room, 'conference', None)
        or (getattr(instance, 'conference', None) if instance else None)
        or get_default_conference()
    )
    config = ConferenceScheduleConfig.objects.filter(conference=conf).first()
    if config:
        if session_date < config.start_date or session_date > config.end_date:
            return (
                False,
                f"La fecha de la sesión ({session_date}) está fuera del rango de la conferencia "
                f"({config.start_date} a {config.end_date})."
            )
        if start_time < config.daily_start_time or end_time > config.daily_end_time:
            return (
                False,
                f"El horario de la sesión ({start_time.strftime('%H:%M')} - {end_time.strftime('%H:%M')}) "
                f"está fuera de la jornada diaria permitida "
                f"({config.daily_start_time.strftime('%H:%M')} - {config.daily_end_time.strftime('%H:%M')})."
            )
        if times_overlap(start_time, end_time, config.lunch_start_time, config.lunch_end_time):
            return (
                False,
                f"La sesión no puede cruzarse con el horario de almuerzo "
                f"({config.lunch_start_time.strftime('%H:%M')} - {config.lunch_end_time.strftime('%H:%M')})."
            )

    # Validar que no exista cruce de horario en la misma sala y fecha
    overlapping_sessions = AgendaSession.objects.filter(room=room, date=session_date)
    if instance and instance.pk:
        overlapping_sessions = overlapping_sessions.exclude(pk=instance.pk)
    for other in overlapping_sessions:
        if times_overlap(start_time, end_time, other.start_time, other.end_time):
            return (
                False,
                f"Cruce de horario en la sala '{room.name}': ya existe la sesión '{other.title}' "
                f"de {other.start_time.strftime('%H:%M')} a {other.end_time.strftime('%H:%M')}."
            )

    # Si se edita una sesión que ya tiene ponencias asignadas:
    if instance and instance.pk:
        existing_slots = list(instance.slots.select_related('article').all())
        for slot in existing_slots:
            if thematic_line and slot.article.thematic_line != thematic_line:
                return (
                    False,
                    f"No se puede cambiar la línea temática a '{thematic_line}' porque la sesión "
                    f"ya contiene el artículo '{slot.article.title}' de '{slot.article.thematic_line}'."
                )
            if slot.start_time < start_time or slot.end_time > end_time:
                return (
                    False,
                    f"El nuevo rango de la sesión dejaría por fuera la ponencia '{slot.article.title}' "
                    f"({slot.start_time.strftime('%H:%M')} - {slot.end_time.strftime('%H:%M')})."
                )
            # Si cambia de fecha, validar que los ponentes/autores no tengan cruce en la nueva fecha
            if session_date != instance.date:
                ok, err = validate_slot_rules(
                    session=instance,
                    article=slot.article,
                    start_time=slot.start_time,
                    end_time=slot.end_time,
                    presenter=slot.presenter,
                    instance=slot,
                    override_date=session_date,
                )
                if not ok:
                    return False, err

    return True, None


def validate_slot_rules(session, article, start_time, end_time, presenter='', instance=None, override_date=None):
    """
    Valida la asignación de una ponencia (AgendaSlot):
    - Estado elegible del artículo y artículo habilitado (is_active=True)
    - Coincidencia de línea temática con la sesión
    - Horario dentro de la sesión, dentro de la jornada diaria y fuera del almuerzo
    - Sin cruce de horario en la misma sala/sesión
    - Sin cruce de horario para el ponente, autor o coautores en otra sala a la misma hora
    """
    if start_time >= end_time:
        return False, "La hora de inicio de la ponencia debe ser anterior a la hora de finalización."

    if not article.is_active:
        return False, "No se puede programar un artículo que ha sido deshabilitado."

    if article.status not in ELIGIBLE_AGENDA_STATUSES:
        return (
            False,
            f"El artículo '{article.title}' no cuenta con un estado elegible para la agenda "
            f"(requiere Con aval para presentación, Versión final entregada o Con aval para publicación)."
        )

    if article.thematic_line != session.thematic_line:
        return (
            False,
            f"La línea temática del artículo ('{article.thematic_line}') no coincide con la de la sesión "
            f"('{session.thematic_line}'). Cada sesión debe agrupar ponencias de una sola línea temática."
        )

    # Validar que el artículo no esté programado en otro slot distinto
    existing_for_article = AgendaSlot.objects.filter(article=article)
    if instance and instance.pk:
        existing_for_article = existing_for_article.exclude(pk=instance.pk)
    if existing_for_article.exists():
        return False, f"El artículo '{article.title}' ya se encuentra programado en la agenda."

    if start_time < session.start_time or end_time > session.end_time:
        return (
            False,
            f"El horario de la ponencia ({start_time.strftime('%H:%M')} - {end_time.strftime('%H:%M')}) "
            f"debe estar dentro del horario de la sesión "
            f"({session.start_time.strftime('%H:%M')} - {session.end_time.strftime('%H:%M')})."
        )

    target_date = override_date or session.date
    conf = getattr(session, 'conference', None) or getattr(article, 'conference', None) or get_default_conference()
    config = ConferenceScheduleConfig.objects.filter(conference=conf).first()
    if config:
        if target_date < config.start_date or target_date > config.end_date:
            return (
                False,
                f"La fecha ({target_date}) está fuera del rango configurado para la conferencia."
            )
        if start_time < config.daily_start_time or end_time > config.daily_end_time:
            return (
                False,
                f"La ponencia ({start_time.strftime('%H:%M')} - {end_time.strftime('%H:%M')}) "
                f"está fuera de la jornada diaria "
                f"({config.daily_start_time.strftime('%H:%M')} - {config.daily_end_time.strftime('%H:%M')})."
            )
        if times_overlap(start_time, end_time, config.lunch_start_time, config.lunch_end_time):
            return (
                False,
                f"No se pueden programar bloques durante el horario de almuerzo "
                f"({config.lunch_start_time.strftime('%H:%M')} - {config.lunch_end_time.strftime('%H:%M')})."
            )

    # Validar cruces de horario en la misma sala en la misma fecha
    same_room_slots = AgendaSlot.objects.select_related('session', 'article').filter(
        session__room=session.room,
        session__date=target_date,
    )
    if instance and instance.pk:
        same_room_slots = same_room_slots.exclude(pk=instance.pk)
    for other_slot in same_room_slots:
        if times_overlap(start_time, end_time, other_slot.start_time, other_slot.end_time):
            return (
                False,
                f"Cruce de horario en la sala '{session.room.name}': se solapa con la ponencia "
                f"'{other_slot.article.title}' ({other_slot.start_time.strftime('%H:%M')} - {other_slot.end_time.strftime('%H:%M')})."
            )

    # Validar que ningún ponente, autor o coautor esté programado en otra sala a la misma hora
    target_tokens = get_article_participant_tokens(article, presenter_name=presenter)
    same_day_slots = (
        AgendaSlot.objects
        .select_related('session__room', 'article__author')
        .prefetch_related('article__coauthors')
        .filter(session__date=target_date, session__conference=conf)
    )
    if instance and instance.pk:
        same_day_slots = same_day_slots.exclude(pk=instance.pk)

    for other_slot in same_day_slots:
        if times_overlap(start_time, end_time, other_slot.start_time, other_slot.end_time):
            other_tokens = get_article_participant_tokens(
                other_slot.article,
                presenter_name=other_slot.presenter
            )
            conflict = target_tokens.intersection(other_tokens)
            if conflict:
                return (
                    False,
                    f"Cruce de ponente/autor: un autor o ponente de '{article.title}' ya está programado "
                    f"a la misma hora en la sala '{other_slot.session.room.name}' con el artículo "
                    f"'{other_slot.article.title}' ({other_slot.start_time.strftime('%H:%M')} - {other_slot.end_time.strftime('%H:%M')})."
                )

    return True, None


def _add_minutes(base_time, minutes):
    dt = datetime.combine(date(2000, 1, 1), base_time) + timedelta(minutes=minutes)
    return dt.time()


def _build_daily_blocks(config):
    """
    Construye los bloques (start_time, end_time) disponibles en un día según la duración
    de presentación, respetando la jornada diaria y saltando el horario de almuerzo.
    Retorna dos listas de bloques: (morning_blocks, afternoon_blocks).
    """
    duration = max(10, int(config.presentation_duration_minutes or 45))
    morning_blocks = []
    afternoon_blocks = []

    # Tramo antes del almuerzo
    cursor = config.daily_start_time
    morning_limit = min(config.lunch_start_time, config.daily_end_time)
    while True:
        next_time = _add_minutes(cursor, duration)
        if next_time > morning_limit or next_time <= cursor:
            break
        if not times_overlap(cursor, next_time, config.lunch_start_time, config.lunch_end_time):
            morning_blocks.append((cursor, next_time))
        cursor = next_time

    # Tramo después del almuerzo
    cursor = max(config.lunch_end_time, config.daily_start_time)
    while True:
        next_time = _add_minutes(cursor, duration)
        if next_time > config.daily_end_time or next_time <= cursor:
            break
        if not times_overlap(cursor, next_time, config.lunch_start_time, config.lunch_end_time):
            afternoon_blocks.append((cursor, next_time))
        cursor = next_time

    return morning_blocks, afternoon_blocks


def auto_generate_agenda(conference=None):
    """
    Genera automáticamente una propuesta inicial de agenda en estado BORRADOR para la edición:
    - Agrupa los artículos activos y elegibles por línea temática.
    - Los distribuye en los días de la conferencia, salas activas y franjas disponibles
      (mañana y tarde, sin cruzar el almuerzo), asegurando que cada sesión tenga una sola
      línea temática y que ningún autor/ponente tenga cruces en salas paralelas.
    """
    conf = conference or get_default_conference()
    config = get_or_create_schedule_config(conference=conf)
    if config.start_date > config.end_date:
        return False, "La fecha de inicio de la conferencia no puede ser posterior a la fecha de fin.", {}

    active_rooms = list(Room.objects.filter(conference=conf, is_active=True).order_by('name'))
    if not active_rooms:
        # Si no hay salas creadas aún en esta edición, crear 2 salas por defecto
        active_rooms = [
            Room.objects.create(conference=conf, name='Auditorio Principal', capacity=120, is_active=True),
            Room.objects.create(conference=conf, name='Sala Paralela B', capacity=60, is_active=True),
        ]

    morning_blocks, afternoon_blocks = _build_daily_blocks(config)
    if not morning_blocks and not afternoon_blocks:
        return (
            False,
            "Con la duración configurada y los horarios actuales no caben bloques de ponencia en la jornada.",
            {}
        )

    eligible_articles = list(
        Article.objects
        .select_related('author')
        .prefetch_related('coauthors')
        .filter(conference=conf, is_active=True, status__in=ELIGIBLE_AGENDA_STATUSES)
        .order_by('thematic_line', 'created_at')
    )

    if not eligible_articles:
        return (
            False,
            "No hay artículos habilitados con aval de presentación o versión final para programar en la agenda.",
            {}
        )

    # Agrupar artículos por línea temática
    by_theme = {}
    for art in eligible_articles:
        by_theme.setdefault(art.thematic_line, []).append(art)

    # Construir lista de días de la conferencia
    days = []
    curr_date = config.start_date
    while curr_date <= config.end_date:
        days.append(curr_date)
        curr_date += timedelta(days=1)

    # Construir segmentos candidatos: cada segmento es (date, period_label, room, blocks_list)
    candidate_segments = []
    for d in days:
        for period_label, blocks in [('Mañana', morning_blocks), ('Tarde', afternoon_blocks)]:
            if not blocks:
                continue
            for r in active_rooms:
                candidate_segments.append({
                    'date': d,
                    'period': period_label,
                    'room': r,
                    'blocks': blocks,
                })

    scheduled_count = 0
    sessions_created = 0

    with transaction.atomic():
        # Limpiar propuesta previa de ESTA edición y pasar a BORRADOR
        AgendaSlot.objects.filter(session__conference=conf).delete()
        AgendaSession.objects.filter(conference=conf).delete()
        config.agenda_status = AgendaStatus.BORRADOR
        config.published_at = None
        config.save(update_fields=['agenda_status', 'published_at'])

        # Control de tokens de participantes ocupados por (date, start_time, end_time)
        busy_participants = {}
        theme_session_counter = {}

        # Cola de líneas temáticas ordenadas por mayor cantidad de artículos
        theme_queues = sorted(by_theme.items(), key=lambda item: -len(item[1]))
        pending_by_theme = {theme: list(arts) for theme, arts in theme_queues}

        for seg in candidate_segments:
            # Elegir una línea temática que aún tenga artículos pendientes que puedan ubicarse en este segmento
            remaining_themes = [t for t, arts in pending_by_theme.items() if arts]
            if not remaining_themes:
                break

            # Priorizar la línea temática con más artículos pendientes
            remaining_themes.sort(key=lambda t: -len(pending_by_theme[t]))

            chosen_theme = None
            assigned_in_segment = []

            for theme in remaining_themes:
                candidate_arts = pending_by_theme[theme]
                temp_assigned = []
                used_art_ids = set()

                for blk_start, blk_end in seg['blocks']:
                    time_key = (seg['date'], blk_start, blk_end)
                    occupied_tokens = busy_participants.get(time_key, set())

                    # Buscar el primer artículo de esta temática cuyo autor/coautores no estén ocupados a esta hora
                    picked_art = None
                    for art in candidate_arts:
                        if art.id in used_art_ids:
                            continue
                        art_tokens = get_article_participant_tokens(
                            art,
                            presenter_name=art.author.get_full_name() or art.author.username
                        )
                        if not art_tokens.intersection(occupied_tokens):
                            picked_art = art
                            break

                    if picked_art:
                        temp_assigned.append((blk_start, blk_end, picked_art))
                        used_art_ids.add(picked_art.id)

                if temp_assigned:
                    chosen_theme = theme
                    assigned_in_segment = temp_assigned
                    break

            if not chosen_theme or not assigned_in_segment:
                continue

            theme_session_counter[chosen_theme] = theme_session_counter.get(chosen_theme, 0) + 1
            seq_num = theme_session_counter[chosen_theme]
            sess_start = assigned_in_segment[0][0]
            sess_end = assigned_in_segment[-1][1]

            session = AgendaSession.objects.create(
                conference=conf,
                title=f"Sesión {chosen_theme} #{seq_num}",
                thematic_line=chosen_theme,
                room=seg['room'],
                date=seg['date'],
                start_time=sess_start,
                end_time=sess_end,
            )
            sessions_created += 1

            for idx, (blk_start, blk_end, art) in enumerate(assigned_in_segment, start=1):
                presenter_name = art.author.get_full_name() or art.author.username
                AgendaSlot.objects.create(
                    session=session,
                    article=art,
                    presenter=presenter_name,
                    start_time=blk_start,
                    end_time=blk_end,
                    order=idx,
                )
                scheduled_count += 1
                pending_by_theme[chosen_theme].remove(art)

                time_key = (seg['date'], blk_start, blk_end)
                art_tokens = get_article_participant_tokens(art, presenter_name=presenter_name)
                busy_participants.setdefault(time_key, set()).update(art_tokens)

        unscheduled_count = sum(len(arts) for arts in pending_by_theme.values())

    msg = (
        f"Propuesta de agenda generada en BORRADOR: {scheduled_count} de {len(eligible_articles)} "
        f"ponencias programadas en {sessions_created} sesión(es)."
    )
    if unscheduled_count > 0:
        msg += f" ({unscheduled_count} artículo(s) quedaron pendientes por capacidad horaria o cruces de autor)."

    return True, msg, {
        'scheduled_count': scheduled_count,
        'unscheduled_count': unscheduled_count,
        'total_eligible': len(eligible_articles),
        'sessions_created': sessions_created,
    }


def _collect_article_recipients(article):
    """Retorna la lista de correos únicos del autor principal y coautores de un artículo."""
    emails = set()
    if article.author and article.author.email:
        emails.add(article.author.email.strip())
    for co in article.coauthors.all():
        if co.email:
            emails.add(co.email.strip())
    return sorted(e for e in emails if e)


def notify_slot_authors(slot, is_update=False):
    """
    Envía notificación por correo electrónico y registra notificación In-App al autor y coautores
    cuando la agenda se publica o cuando su horario/sala se modifica estando PUBLICADA.
    Retorna la cantidad de correos enviados.
    """
    article = slot.article
    session = slot.session
    recipients = _collect_article_recipients(article)

    notif_type = NotificationType.AGENDA_UPDATED if is_update else NotificationType.AGENDA_PUBLISHED
    in_app_title = (
        'Horario de ponencia actualizado'
        if is_update
        else 'Agenda oficial publicada'
    )
    in_app_message = (
        f'Tu ponencia "{article.title}" fue {"reprogramada" if is_update else "programada"} '
        f'en {session.room.name} el {session.date.strftime("%d/%m/%Y")} '
        f'({slot.start_time.strftime("%H:%M")} - {slot.end_time.strftime("%H:%M")}).'
    )
    create_notifications(
        recipients=_get_article_author_users(article),
        target_role=NotificationTargetRole.AUTHOR,
        notif_type=notif_type,
        title=in_app_title,
        message=in_app_message,
        article=article,
    )

    if not recipients:
        return 0

    subject = (
        f"Actualización de horario en Agenda SciConf: {article.title}"
        if is_update
        else f"Agenda Oficial Publicada - Programación de su ponencia en SciConf: {article.title}"
    )
    intro = (
        "Se ha registrado una actualización en la programación de tu ponencia en la agenda oficial de SciConf:"
        if is_update
        else "La agenda oficial de la conferencia SciConf ha sido publicada. A continuación encontrarás los detalles de programación de tu ponencia:"
    )

    message = (
        f"Estimado(a) autor(a),\n\n"
        f"{intro}\n\n"
        f"  • Artículo: {article.title}\n"
        f"  • Línea temática: {article.thematic_line}\n"
        f"  • Sesión: {session.title}\n"
        f"  • Sala: {session.room.name}\n"
        f"  • Fecha: {session.date.strftime('%d/%m/%Y')}\n"
        f"  • Horario: {slot.start_time.strftime('%H:%M')} - {slot.end_time.strftime('%H:%M')}\n"
        f"  • Ponente registrado: {slot.presenter or (article.author.get_full_name() or article.author.username)}\n\n"
        f"Puedes consultar la agenda completa ingresando al módulo 'Agenda' en la plataforma SciConf.\n"
    )

    email_messages = [
        EmailMessage(subject=subject, body=message, from_email=None, to=[email])
        for email in recipients
    ]
    _send_email_batch(email_messages)
    return len(email_messages)


def notify_removed_slot_authors(article_title, thematic_line, recipients, old_details, article=None):
    """Notifica por correo e In-App a los autores cuando su ponencia es retirada de una agenda publicada."""
    if article is not None:
        create_notifications(
            recipients=_get_article_author_users(article),
            target_role=NotificationTargetRole.AUTHOR,
            notif_type=NotificationType.AGENDA_UPDATED,
            title='Cambio en la programación de tu ponencia',
            message=(
                f'Tu ponencia "{article_title}" ({old_details}) fue retirada o reprogramada '
                f'en la agenda oficial. Consulta el módulo Agenda.'
            ),
            article=article,
        )
    if not recipients:
        return 0
    subject = f"Cambio en la programación de Agenda SciConf: {article_title}"
    message = (
        f"Estimado(a) autor(a),\n\n"
        f"Te informamos que la asignación de horario de tu ponencia '{article_title}' "
        f"({thematic_line}) que estaba programada en {old_details} ha sido retirada o reprogramada "
        f"por el Comité Científico.\n\n"
        f"Por favor consulta el módulo 'Agenda' en SciConf para verificar el estado actualizado.\n"
    )
    email_messages = [
        EmailMessage(subject=subject, body=message, from_email=None, to=[email])
        for email in recipients
    ]
    _send_email_batch(email_messages)
    return len(email_messages)


def publish_conference_agenda(conference=None):
    """
    Cambia el estado de la agenda a PUBLICADA para la edición, registra la fecha de publicación
    y envía notificaciones por correo e In-App a todos los autores y coautores programados.
    """
    conf = conference or get_default_conference()
    config = get_or_create_schedule_config(conference=conf)
    slots = list(
        AgendaSlot.objects
        .select_related('session__room', 'article__author')
        .prefetch_related('article__coauthors')
        .filter(session__conference=conf)
    )
    if not slots:
        return False, "No puedes publicar una agenda vacía. Programa al menos una ponencia antes de publicar.", {}

    config.agenda_status = AgendaStatus.PUBLICADA
    config.published_at = timezone.now()
    config.save(update_fields=['agenda_status', 'published_at'])

    notified_emails = 0
    for slot in slots:
        notified_emails += notify_slot_authors(slot, is_update=False)

    return True, f"Agenda oficial publicada exitosamente. Se enviaron {notified_emails} notificación(es) a los autores programados.", {
        'published_at': config.published_at,
        'slots_count': len(slots),
        'notifications_sent': notified_emails,
    }


# =====================================================================
# MÓDULO DE ANALÍTICA Y DASHBOARD POR ROL
# =====================================================================

DASHBOARD_STATUS_ORDER = [
    (ArticleStatus.POSTULADO, 'Postulado'),
    (ArticleStatus.EN_REVISION, 'En revisión'),
    (ArticleStatus.ACEPTADO, 'Aceptado'),
    (ArticleStatus.RECHAZADO, 'Rechazado'),
    (ArticleStatus.CON_AVAL_PRESENTACION, 'Con aval para presentación'),
    (ArticleStatus.FINAL_ENTREGADO, 'Versión final entregada'),
    (ArticleStatus.CON_AVAL_PUBLICACION, 'Con aval para publicación'),
]

ACCEPTED_OUTCOME_STATUSES = (
    ArticleStatus.ACEPTADO,
    ArticleStatus.CORRECCION_ENTREGADA,
    ArticleStatus.CON_AVAL_PRESENTACION,
    ArticleStatus.FINAL_ENTREGADO,
    ArticleStatus.CON_AVAL_PUBLICACION,
)


def resolve_active_dashboard_role(user, requested_role=None):
    """
    Determina el rol activo efectivo del usuario autenticado para el Dashboard,
    validando siempre contra los roles reales asignados en base de datos para
    impedir escalamiento de privilegios.
    Retorna 'ADMINISTRADOR', 'COMITE_CIENTIFICO' o 'AUTOR'.
    """
    resolved = resolve_active_role(user, requested_role=requested_role)
    if resolved == ACTIVE_ROLE_ADMIN:
        return 'ADMINISTRADOR'
    if resolved == ACTIVE_ROLE_COMMITTEE:
        return 'COMITE_CIENTIFICO'
    return 'AUTOR'


def _build_status_distribution(status_counts):
    """Construye la serie ordenada de conteo de artículos por estado."""
    items = []
    for code, label in DASHBOARD_STATUS_ORDER:
        items.append({
            'status': code,
            'label': label,
            'count': status_counts.get(code, 0),
        })
        if code == ArticleStatus.ACEPTADO and status_counts.get(ArticleStatus.CORRECCION_ENTREGADA, 0) > 0:
            items.append({
                'status': ArticleStatus.CORRECCION_ENTREGADA,
                'label': 'Corrección entregada',
                'count': status_counts[ArticleStatus.CORRECCION_ENTREGADA],
            })
    return items


def build_dashboard_summary(user, requested_role=None, conference=None):
    """
    Construye el resumen analítico del Dashboard filtrado en el servidor
    según el rol activo del usuario autenticado y la edición de conferencia.
    """
    conf = conference or get_default_conference()
    conf_meta = {
        'id': conf.id,
        'name': conf.name,
        'year': conf.year,
        'is_active': conf.is_active,
    }
    effective_role = resolve_active_dashboard_role(user, requested_role=requested_role)

    if effective_role in ('ADMINISTRADOR', 'COMITE_CIENTIFICO'):
        # 1. Conteo de artículos activos por estado en esta edición
        status_rows = (
            Article.objects.filter(conference=conf, is_active=True)
            .values('status')
            .annotate(count=Count('id'))
        )
        status_counts = {row['status']: row['count'] for row in status_rows}
        total_articles = sum(status_counts.values())

        accepted_articles = sum(status_counts.get(s, 0) for s in ACCEPTED_OUTCOME_STATUSES)
        rejected_articles = status_counts.get(ArticleStatus.RECHAZADO, 0)
        evaluated_articles = accepted_articles + rejected_articles
        acceptance_rate = (
            round((accepted_articles / evaluated_articles) * 100, 1)
            if evaluated_articles > 0
            else 0.0
        )

        presentation_endorsed = status_counts.get(ArticleStatus.CON_AVAL_PRESENTACION, 0)
        publication_endorsed = status_counts.get(ArticleStatus.CON_AVAL_PUBLICACION, 0)
        endorsed_articles = presentation_endorsed + publication_endorsed

        articles_by_status = _build_status_distribution(status_counts)

        # 2. Conteo de artículos activos por línea temática
        theme_rows = (
            Article.objects.filter(conference=conf, is_active=True)
            .values('thematic_line')
            .annotate(count=Count('id'))
        )
        theme_counts = {row['thematic_line']: row['count'] for row in theme_rows}
        articles_by_thematic_line = []
        known_themes = set()
        for code, label in ThematicLine.choices:
            known_themes.add(code)
            articles_by_thematic_line.append({
                'thematic_line': code,
                'label': label,
                'count': theme_counts.get(code, 0),
            })
        for extra_theme, extra_count in theme_counts.items():
            if extra_theme not in known_themes:
                articles_by_thematic_line.append({
                    'thematic_line': extra_theme,
                    'label': extra_theme,
                    'count': extra_count,
                })

        # 3. Avance global de revisiones y carga por miembro activo del comité (máx 3) en esta edición
        review_agg = ArticleReview.objects.filter(
            article__conference=conf,
            article__is_active=True,
        ).aggregate(
            assigned=Count('id'),
            completed=Count('id', filter=Q(is_approved__isnull=False)),
        )
        assigned_reviews = review_agg['assigned'] or 0
        completed_reviews = review_agg['completed'] or 0
        pending_reviews = max(0, assigned_reviews - completed_reviews)
        reviews_completion_rate = (
            round((completed_reviews / assigned_reviews) * 100, 1)
            if assigned_reviews > 0
            else 0.0
        )

        committee_qs = (
            User.objects.filter(
                roles__name__in=COMMITTEE_ROLE_NAMES,
                is_active=True,
            )
            .annotate(
                assigned_count=Count(
                    'article_reviews',
                    filter=Q(
                        article_reviews__article__conference=conf,
                        article_reviews__article__is_active=True,
                    ),
                    distinct=True,
                ),
                completed_count=Count(
                    'article_reviews',
                    filter=Q(
                        article_reviews__article__conference=conf,
                        article_reviews__article__is_active=True,
                        article_reviews__is_approved__isnull=False,
                    ),
                    distinct=True,
                ),
            )
            .distinct()
            .order_by('first_name', 'last_name', 'username')
        )
        committee_members = list(committee_qs)
        active_committee_members = len(committee_members)

        # Detectar nombres completos duplicados entre jurados para diferenciarlos con (@username)
        name_counts = {}
        for member in committee_members:
            base_name = (member.get_full_name() or member.username).strip()
            key = base_name.lower()
            name_counts[key] = name_counts.get(key, 0) + 1

        committee_workload = []
        for member in committee_members:
            base_name = (member.get_full_name() or member.username).strip()
            is_duplicate = name_counts.get(base_name.lower(), 0) > 1
            display_name = f"{base_name} (@{member.username})" if is_duplicate else base_name
            committee_workload.append({
                'id': member.id,
                'name': display_name,
                'full_name': base_name,
                'username': member.username,
                'assigned': member.assigned_count,
                'completed': member.completed_count,
                'evaluated': member.completed_count,
                'pending': max(0, member.assigned_count - member.completed_count),
                'max_limit': 3,
            })

        # 4. Ponencias programadas en la agenda agrupadas por sala y por día
        agenda_status = AgendaStatus.BORRADOR
        active_rooms = []
        slot_rows = []
        schedule_config = None
        deadline = None
        try:
            deadline = ConferenceDeadline.objects.filter(conference=conf).first()
        except DatabaseError:
            deadline = None
        try:
            schedule_config = ConferenceScheduleConfig.objects.filter(conference=conf).first()
            if schedule_config:
                agenda_status = schedule_config.agenda_status
            active_rooms = list(Room.objects.filter(conference=conf, is_active=True).order_by('name'))
            slot_rows = list(
                AgendaSlot.objects.filter(session__conference=conf, article__is_active=True)
                .values('session__room__name', 'session__date')
                .annotate(count=Count('id'))
                .order_by('session__date', 'session__room__name')
            )
        except DatabaseError:
            schedule_config = None
            active_rooms = []
            slot_rows = []

        room_totals = {r.name: 0 for r in active_rooms}
        day_totals = {}
        room_day_matrix = {r.name: {} for r in active_rooms}

        # Si hay configuración de fechas de conferencia, pre-inicializar los días del evento (máx 14 días)
        if schedule_config and schedule_config.start_date and schedule_config.end_date:
            if schedule_config.start_date <= schedule_config.end_date:
                curr_d = schedule_config.start_date
                steps = 0
                while curr_d <= schedule_config.end_date and steps < 14:
                    d_iso = curr_d.isoformat()
                    day_totals[d_iso] = 0
                    curr_d += timedelta(days=1)
                    steps += 1

        total_scheduled = 0
        for row in slot_rows:
            r_name = row['session__room__name'] or 'Sin sala'
            d_obj = row['session__date']
            d_iso = d_obj.isoformat() if d_obj else 'Sin fecha'
            c = row['count'] or 0
            total_scheduled += c
            room_totals[r_name] = room_totals.get(r_name, 0) + c
            day_totals[d_iso] = day_totals.get(d_iso, 0) + c
            room_day_matrix.setdefault(r_name, {})[d_iso] = c

        by_room = [
            {'room': r_name, 'label': r_name, 'count': count}
            for r_name, count in room_totals.items()
        ]
        sorted_days = sorted(day_totals.keys())
        by_day = [
            {'date': d_iso, 'label': d_iso, 'count': day_totals[d_iso]}
            for d_iso in sorted_days
        ]
        by_room_and_day = [
            {
                'room': r_name,
                'days': [
                    {'date': d_iso, 'count': room_day_matrix.get(r_name, {}).get(d_iso, 0)}
                    for d_iso in sorted_days
                ],
            }
            for r_name in room_totals.keys()
        ]

        return {
            'conference': conf_meta,
            'role_view': 'ADMIN_COMMITTEE',
            'active_role': effective_role,
            'kpis': {
                'total_articles': total_articles,
                'acceptance_rate': acceptance_rate,
                'accepted_articles': accepted_articles,
                'rejected_articles': rejected_articles,
                'evaluated_articles': evaluated_articles,
                'completed_reviews': completed_reviews,
                'assigned_reviews': assigned_reviews,
                'pending_reviews': pending_reviews,
                'reviews_completion_rate': reviews_completion_rate,
                'endorsed_articles': endorsed_articles,
                'presentation_endorsed_articles': presentation_endorsed,
                'publication_endorsed_articles': publication_endorsed,
                'active_committee_members': active_committee_members,
            },
            'charts': {
                'articles_by_status': articles_by_status,
                'articles_by_thematic_line': articles_by_thematic_line,
                'committee_workload': committee_workload,
                'agenda_presentations': {
                    'agenda_status': agenda_status,
                    'total_scheduled': total_scheduled,
                    'by_room': by_room,
                    'by_day': by_day,
                    'by_room_and_day': by_room_and_day,
                },
                'presentations_by_room': by_room,
                'presentations_by_day': by_day,
            },
            'deadlines': {
                'has_deadlines': bool(deadline or schedule_config),
                'submissions_deadline': (
                    deadline.submissions_deadline.isoformat()
                    if deadline and deadline.submissions_deadline
                    else None
                ),
                'corrections_deadline': (
                    deadline.corrections_deadline.isoformat()
                    if deadline and deadline.corrections_deadline
                    else None
                ),
                'final_deadline': (
                    deadline.final_deadline.isoformat()
                    if deadline and deadline.final_deadline
                    else None
                ),
                'conference_start_date': (
                    schedule_config.start_date.isoformat()
                    if schedule_config and schedule_config.start_date
                    else None
                ),
                'conference_end_date': (
                    schedule_config.end_date.isoformat()
                    if schedule_config and schedule_config.end_date
                    else None
                ),
                'agenda_status': agenda_status,
            },
        }

    # =====================================================================
    # VISTA ROL AUTOR (filtrado estricto por autor o coautor, sin jurados)
    # =====================================================================
    author_q = Q(author=user)
    user_email = (user.email or '').strip()
    if user_email:
        author_q |= Q(coauthors__email__iexact=user_email)

    own_article_ids = list(
        Article.objects.filter(conference=conf, is_active=True)
        .filter(author_q)
        .distinct()
        .values_list('id', flat=True)
    )

    status_rows = (
        Article.objects.filter(id__in=own_article_ids)
        .values('status')
        .annotate(count=Count('id'))
    )
    status_counts = {row['status']: row['count'] for row in status_rows}
    total_articles = len(own_article_ids)

    in_review_articles = status_counts.get(ArticleStatus.EN_REVISION, 0)
    accepted_articles = sum(status_counts.get(s, 0) for s in ACCEPTED_OUTCOME_STATUSES)
    in_review_or_accepted_articles = in_review_articles + accepted_articles

    presentation_endorsed = status_counts.get(ArticleStatus.CON_AVAL_PRESENTACION, 0)
    publication_endorsed = status_counts.get(ArticleStatus.CON_AVAL_PUBLICACION, 0)
    endorsed_articles = presentation_endorsed + publication_endorsed

    # Conteo anónimo de evaluaciones recibidas (sin consultar ni exponer identidad de jurados)
    review_agg = ArticleReview.objects.filter(article_id__in=own_article_ids).aggregate(
        assigned=Count('id'),
        received=Count('id', filter=Q(is_approved__isnull=False)),
    )
    reviews_received = review_agg['received'] or 0
    assigned_reviews = review_agg['assigned'] or 0

    articles_by_status = _build_status_distribution(status_counts)

    try:
        deadline = ConferenceDeadline.objects.filter(conference=conf).first()
    except DatabaseError:
        deadline = None
    try:
        schedule_config = ConferenceScheduleConfig.objects.filter(conference=conf).first()
    except DatabaseError:
        schedule_config = None

    return {
        'conference': conf_meta,
        'role_view': 'AUTOR',
        'active_role': 'AUTOR',
        'kpis': {
            'total_articles': total_articles,
            'in_review_or_accepted_articles': in_review_or_accepted_articles,
            'in_review_articles': in_review_articles,
            'accepted_articles': accepted_articles,
            'endorsed_articles': endorsed_articles,
            'presentation_endorsed_articles': presentation_endorsed,
            'publication_endorsed_articles': publication_endorsed,
            'reviews_received': reviews_received,
            'assigned_reviews': assigned_reviews,
        },
        'charts': {
            'articles_by_status': articles_by_status,
        },
        'deadlines': {
            'has_deadlines': bool(deadline or schedule_config),
            'submissions_deadline': (
                deadline.submissions_deadline.isoformat()
                if deadline and deadline.submissions_deadline
                else None
            ),
            'corrections_deadline': (
                deadline.corrections_deadline.isoformat()
                if deadline and deadline.corrections_deadline
                else None
            ),
            'final_deadline': (
                deadline.final_deadline.isoformat()
                if deadline and deadline.final_deadline
                else None
            ),
            'conference_start_date': (
                schedule_config.start_date.isoformat()
                if schedule_config and schedule_config.start_date
                else None
            ),
            'conference_end_date': (
                schedule_config.end_date.isoformat()
                if schedule_config and schedule_config.end_date
                else None
            ),
            'agenda_status': (
                schedule_config.agenda_status
                if schedule_config
                else AgendaStatus.BORRADOR
            ),
        },
    }
